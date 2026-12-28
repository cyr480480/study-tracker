import {reply} from './http.js';
import {sealSecret,openSecret} from './crypto.js';
import {md5} from '../web/js/core/md5.js';

const chunk=4194304;
const oauth='https://openapi.baidu.com/oauth/2.0/';
const pan='https://pan.baidu.com/rest/2.0/xpan/';
const backupName=/^study-backup-\d{8}-\d{6}\.zip(?:\.enc)?$/;
function check(ok,status=400,error='invalid_baidu_request'){
  if(!ok)throw reply({error},status);
}
function validId(id){return typeof id==='string'&&/^\d{1,24}$/.test(id);}
function pathOf(path,root){
  check(typeof path==='string'&&path.length<=4096&&path.startsWith('/')&&!path.includes('..')&&!/\/\/|[\\\x00-\x1f]|%(?:25|2e|2f|5c)/i.test(path));
  check(root==='/'||path===root||path.startsWith(root+'/'),403);
  return path;
}
async function upstream(url,fields={},body){
  const endpoint=new URL(url);
  endpoint.search=new URLSearchParams(fields);
  const res=await fetch(endpoint.href,{method:body?'POST':'GET',body,redirect:'error'});
  check(res.ok,502,'baidu_unavailable');
  const data=JSON.parse((await res.text()).replace(/("(?:fs_id|uk)"\s*:\s*)(\d+)(?=\s*[,}])/g,'$1"$2"'));
  check(!data.error&&!Number(data.error_code)&&!Number(data.errno),502,'baidu_request_failed');
  return data;
}
function item(f,root){
  check(validId(f.fs_id));
  const path=pathOf(f.path,root),duration=Math.floor(Number(f.duration||f.media_info?.duration));
  return {fsId:f.fs_id,path,name:path.split('/').pop(),isDir:!!Number(f.isdir),size:f.size,mtime:f.server_mtime,category:f.category,
    ...(duration>0&&Number.isSafeInteger(duration)?{durationSec:duration}:{})};
}
async function stream(link,accessToken,file){
  let url=new URL(link);
  url.searchParams.set('access_token',accessToken);
  for(let hop=0;hop<6;hop++){
    check(url.protocol==='https:'&&!url.port&&!url.username&&!url.password&&/\.(?:baidu|baidupcs)\.com$/i.test(url.hostname),403);
    const res=await fetch(url.href,{redirect:'manual',headers:{'User-Agent':'pan.baidu.com'}});
    if([301,302,303,307,308].includes(res.status)){
      check(res.headers.has('Location'),403);
      url=new URL(res.headers.get('Location'),url);continue;
    }
    check(res.ok,502);
    return new Response(res.body,{headers:{'Content-Type':'application/octet-stream','Cache-Control':'private,no-store',
      'Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(file.name),'X-Content-Type-Options':'nosniff'}});
  }
  throw reply({error:'redirect_limit'},403);
}
export async function baidu(req,env,user,url){
  const route=url.pathname.slice('/api/baidu/'.length),q=url.searchParams,db=env.DB;
  const post=req.method==='POST',now=Date.now();
  const sql=(s,...args)=>db.prepare(s).bind(...args);
  const key=env.BAIDU_CONFIG_KEY||env.WEREAD_CONFIG_KEY||env.GARMIN_CONFIG_KEY;
  const seal=(type,x)=>sealSecret(key,'baidu:'+type+':'+user,JSON.stringify(x));
  const open=async(type,x)=>JSON.parse(await openSecret(key,'baidu:'+type+':'+user,x));
  const row=()=>sql('SELECT * FROM baidu_accounts WHERE account=?',user).first();
  if(route!=='callback'){
    check(req.headers.get('X-Study-Account')===encodeURIComponent(user)&&(!req.headers.has('Origin')||req.headers.get('Origin')===url.origin)&&req.headers.get('Sec-Fetch-Site')!=='cross-site',403);
  }
  check(post||req.method==='GET',405);
  if(route==='disconnect'&&post){
    await db.batch(['baidu_accounts','baidu_oauth_states'].map(table=>sql('DELETE FROM '+table+' WHERE account=?',user)));
    return reply({ok:true});
  }
  let account=await row();
  const managed=!!(env.BAIDU_CLIENT_ID&&env.BAIDU_CLIENT_SECRET);
  if(route==='status'&&(!account||q.get('quota')!=='1'))return reply({connected:!!account,managed,configured:!!key,name:account?.netdisk_name,root:account?.app_root,mode:account?.scope_mode});
  check(key,503,'baidu_key_missing');
  const body=post&&route!=='backup/part'?await req.json():{};
  const client=managed?{clientId:env.BAIDU_CLIENT_ID,clientSecret:env.BAIDU_CLIENT_SECRET}:null;
  const redirect=url.origin+'/api/baidu/callback';
  if(route==='auth-url'){
    const creds=client||(body.clientId&&body.clientSecret?body:account?.sealed_client?await open('client',account.sealed_client):{});
    check([creds.clientId,creds.clientSecret].every(s=>typeof s==='string'&&s.length&&s.length<512));
    const app=managed?env.BAIDU_APP_NAME||'学习打卡':body.appName||account?.app_root.slice(6);
    check(typeof app==='string'&&app.length>0&&app.length<100&&!app.includes('/'));
    const root=pathOf('/apps/'+app,'/'),state=crypto.randomUUID(),oob=q.get('mode')==='oob';
    const pending=await seal('state:'+state,{oob,credentials:managed?null:{clientId:creds.clientId,clientSecret:creds.clientSecret}});
    await db.batch([sql('DELETE FROM baidu_oauth_states WHERE expires_at<=?',now),
      sql('INSERT INTO baidu_oauth_states VALUES(?,?,?,?,?,?)',state,user,pending,root,now,now+600000)]);
    return reply({state,url:oauth+'authorize?'+new URLSearchParams({response_type:'code',client_id:creds.clientId,redirect_uri:oob?'oob':redirect,scope:'basic,netdisk',state})});
  }
  async function grant(c,fields){
    const data=await upstream(oauth+'token',{},new URLSearchParams({...fields,client_id:c.clientId,client_secret:c.clientSecret}));
    check(data.access_token&&data.refresh_token&&Number(data.expires_in)>0,401,'baidu_auth_expired');
    return {accessToken:data.access_token,refreshToken:data.refresh_token,expiresAt:Date.now()+Number(data.expires_in)*1000};
  }
  if((route==='callback'&&!post)||(route==='exchange'&&post)){
    const state=post?body.state:q.get('state'),code=post?body.code:q.get('code');
    check(typeof state==='string'&&typeof code==='string'&&code.length>0);
    const pending=await sql('DELETE FROM baidu_oauth_states WHERE state=? AND account=? AND expires_at>? RETURNING *',state,user,now).first();
    check(pending,403,'baidu_state');
    const {oob,credentials}=await open('state:'+state,pending.code_verifier);
    check(oob===post,403);
    const tokens=await grant(credentials||client,{grant_type:'authorization_code',code,redirect_uri:oob?'oob':redirect});
    const access_token=tokens.accessToken;
    const info=await upstream(pan+'nas',{method:'uinfo',access_token});
    const probe=dir=>upstream(pan+'file',{method:'list',dir,limit:1,access_token});
    const full=await probe('/').then(r=>Array.isArray(r.list),()=>false);
    const appOk=await probe(pending.app_root).then(r=>Array.isArray(r.list),()=>false);
    check(full||appOk,403,'baidu_scope');
    await sql('INSERT OR REPLACE INTO baidu_accounts(account,conn_id,uk,netdisk_name,app_root,scope_mode,sealed_tokens,sealed_client,updated_at) VALUES(?,?,?,?,?,?,?,?,?)',
      user,crypto.randomUUID(),String(info.uk||''),info.netdisk_name||info.baidu_name||'',pending.app_root,full?'full':'sandbox',await seal('tokens',tokens),credentials?await seal('client',credentials):'',now).run();
    return post?reply({ok:true}):new Response(null,{status:303,headers:{Location:url.origin+'/#/settings','Cache-Control':'no-store'}});
  }
  check(account,401,'baidu_auth_expired');
  let tokens=await open('tokens',account.sealed_tokens);
  for(let i=0;tokens.expiresAt-Date.now()<600000;i++){
    check(i<50,503,'baidu_busy');
    const t=Date.now(),lock=t+30000;
    const won=await sql('UPDATE baidu_accounts SET refresh_lock_until=? WHERE account=? AND conn_id=? AND refresh_lock_until<? AND sealed_tokens=?',lock,user,account.conn_id,t,account.sealed_tokens).run();
    if(won.meta.changes){
      try{
        tokens=await grant(account.sealed_client?await open('client',account.sealed_client):client,{grant_type:'refresh_token',refresh_token:tokens.refreshToken});
        const saved=await sql('UPDATE baidu_accounts SET sealed_tokens=?,updated_at=?,refresh_lock_until=0 WHERE account=? AND conn_id=? AND refresh_lock_until=?',await seal('tokens',tokens),Date.now(),user,account.conn_id,lock).run();
        check(saved.meta.changes,401);
        break;
      }catch{
        await sql('UPDATE baidu_accounts SET refresh_lock_until=0 WHERE account=? AND refresh_lock_until=?',user,lock).run();
        return reply({error:'baidu_auth_expired'},401);
      }
    }
    await new Promise(resolve=>setTimeout(resolve,100));
    const next=await row();check(next?.conn_id===account.conn_id,401,'baidu_auth_expired');
    account=next;tokens=await open('tokens',next.sealed_tokens);
  }
  const access_token=tokens.accessToken,root=account.scope_mode==='full'?'/':account.app_root;
  if(route==='status'){
    const quota=await upstream('https://pan.baidu.com/api/quota',{access_token,checkfree:1,checkexpire:1}).catch(()=>null);
    return reply({connected:true,managed,configured:true,name:account.netdisk_name,root:account.app_root,mode:account.scope_mode,
      ...(Number.isSafeInteger(quota?.total)&&Number.isSafeInteger(quota?.used)?{total:quota.total,used:quota.used}:{})});
  }
  const folder=account.app_root+'/学习打卡备份';
  const fileApi=(method,params={},data)=>upstream(pan+'file',{access_token,method,...params},data&&new URLSearchParams(data));
  const isBackup=f=>f.path===folder+'/'+f.name&&backupName.test(f.name);
  if((route==='list'||route==='backup/list')&&!post){
    const backups=route==='backup/list',dir=backups?folder:pathOf(q.get('dir'),root);
    const start=Number(q.get('start')||0),limit=Number(q.get('limit')||200);
    check(Number.isSafeInteger(start)&&start>=0&&Number.isInteger(limit)&&limit>=1&&limit<=1000);
    const data=q.get('recursive')==='1'&&!backups?await upstream(pan+'multimedia',{access_token,method:'listall',path:dir,recursion:1,start,limit}):await fileApi('list',{dir,start,limit,order:'time',desc:1});
    const items=data.list.map(f=>item(f,dir));
    return reply(backups?items.filter(isBackup).map(f=>({...f,encrypted:f.name.endsWith('.enc')})):items);
  }
  if((route==='metas'&&post)||route==='download'||(route==='backup/delete'&&post)){
    const ids=route==='download'?[q.get('fsId')]:body.fsIds;
    check(Array.isArray(ids)&&ids.length>0&&ids.length<=100&&ids.every(validId));
    const data=await upstream(pan+'multimedia',{access_token,method:'filemetas',fsids:'['+ids.join(',')+']',dlink:route==='download'?1:0,extra:1});
    const items=data.list.map(f=>item(f,root));check(items.every(f=>ids.includes(f.fsId)),403);
    if(route==='metas')return reply(items);
    if(route==='backup/delete'){
      check(items.length===ids.length&&items.every(isBackup),403);
      await fileApi('filemanager',{opera:'delete'},{async:0,filelist:JSON.stringify(items.map(f=>f.path))});
      return reply({ok:true});
    }
    const f=items[0];check(f&&!f.isDir&&f.size>=0&&(isBackup(f)?f.size<=81000000:f.size<=20*1024*1024&&/\.(pdf|md|png|webp|jpe?g|txt)$/i.test(f.name)),403);
    return stream(data.list[0].dlink,access_token,f);
  }
  if(post&&['backup/init','backup/commit','backup/part'].includes(route)){
    const part=route==='backup/part',path=pathOf(part?q.get('path'):body.path,folder);
    check(backupName.test(path.slice(folder.length+1)));
    const uploadid=part?q.get('uploadId'):body.uploadId;
    if(route!=='backup/init')check(typeof uploadid==='string'&&uploadid.length>0&&uploadid.length<1024);
    if(part){
      const partseq=q.get('partseq'),size=Number(req.headers.get('Content-Length'));
      check(/^\d{1,2}$/.test(partseq)&&size<=chunk);
      check(req.body);
      const reader=req.body.getReader(),buffer=new Uint8Array(chunk);
      let used=0;
      for(;;){
        const {done,value}=await reader.read();
        if(done)break;
        if(used+value.length>chunk){await reader.cancel();throw reply({error:'size'},413);}
        buffer.set(value,used);used+=value.length;
      }
      check(used>0);
      const bytes=buffer.subarray(0,used);
      const form=new FormData();form.append('file',new Blob([bytes]),'part');
      const r=await upstream('https://d.pcs.baidu.com/rest/2.0/pcs/superfile2',{access_token,method:'upload',type:'tmpfile',path,uploadid,partseq},form);
      check(r.md5===md5(bytes),502,'md5_mismatch');return reply({md5:r.md5});
    }
    const {size,blockList}=body;
    check(Number.isInteger(size)&&size>0&&size<=81000000&&Array.isArray(blockList)&&blockList.length===Math.ceil(size/chunk)&&blockList.every(x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x)));
    const fields={path,size,isdir:0,rtype:1,block_list:JSON.stringify(blockList)};
    if(route==='backup/init'){
      try{await fileApi('list',{dir:folder,limit:1});}
      catch{await fileApi('create',{},{path:folder,isdir:1,size:0,rtype:0,block_list:'[]'});}
      const r=await fileApi('precreate',{},{...fields,autoinit:1});
      if(r.return_type===2)return reply({complete:true});
      check(r.uploadid,502);
      return reply({uploadId:r.uploadid,parts:r.block_list});
    }
    return reply(item(await fileApi('create',{},{...fields,uploadid}),folder));
  }
  return reply({error:'unknown'},404);
}
