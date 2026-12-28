import {mergeRecords} from '../web/js/features/sync-merge.js';
import {validateData} from '../web/js/core/validate.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fixture} from './db.mjs';
import {baseState,client} from './v182-helpers.mjs';
import {md5} from '../web/js/core/md5.js';
import {appendFiles,naturalSort} from '../web/js/core/natural-sort.js';
import {protect,uploadBlocks} from '../web/js/core/baidu-backup.js';
import {renderMarkdown} from '../web/js/core/markdown.js';
import {burndown} from '../web/js/core/plan.js';
import {rangeStats} from '../web/js/core/study-time.js';
import {balancedCard} from '../web/js/core/review/load-balance.js';
import {replayHistory,validWeights} from '../web/js/core/review/fsrs.js';
import {buildBackupFiles} from '../web/js/core/backup/full.js';
import {splitShare} from '../web/js/core/baidu-share.js';

test('V22 RFC 1321',()=>{
  const alpha='abcdefghijklmnopqrstuvwxyz';
  const vectors=['','a','abc','message digest',alpha,alpha.toUpperCase()+alpha+'0123456789','1234567890'.repeat(8)];
  assert.deepEqual(vectors.map(md5),['d41d8cd98f00b204e9800998ecf8427e','0cc175b9c0f1b6a831c399e269772661','900150983cd24fb0d6963f7d28e17f72','f96b697d7cb7938d525a2f31aaf161d0','c3fcd3d76192e4007dfb496cca67e13b','d174ab98d277d9f5a5611c2c9f419d9f','57edf4a22be3c955ac49da2e2107b67a']);
});
test('V22 自然排序、增量保留、分享链接分离',()=>{
  for(const order of [['第1讲','第2讲','第10讲'],['第一讲','第二讲','第十讲'],['Unit 1.2','Unit 1.10','Unit 12']])assert.deepEqual([...order].reverse().sort(naturalSort),order);
  const e={id:'1',title:'旧',done:true,mastery:'good',note:'笔记',baiduFsId:'1'},c={baiduDir:'/a',episodes:[structuredClone(e)]};
  let n=1;
  const files=['1','2','3'].map(fsId=>({fsId,path:'/a/课程/'+fsId+'.mp4',size:21}));
  assert.equal(appendFiles(c,files,()=>String(++n)),2);
  assert.equal(appendFiles(c,files,()=>String(++n)),0);
  assert.deepEqual(c.episodes[0],e);assert.equal(c.episodes[1].title,'课程 · 2');
  assert.deepEqual(splitShare('链接 https://pan.baidu.com/s/test 提取码：b01A'),{url:'https://pan.baidu.com/s/test',shareCode:'b01A'});
});
test('V22 挖空、公式、代码保护与精确空降',()=>{
  const fence=String.fromCharCode(96).repeat(3);
  assert.doesNotMatch(renderMarkdown(fence+'\n{{c1::x}}\n'+fence),/class="cloze"/);
  const out=renderMarkdown('填空 {{c1::<script>$x^2$::提示}} ==回忆== 1:02:05','https://www.bilibili.com/video/BV1234567890?p=2');
  assert.match(out,/&lt;script&gt;/);assert.doesNotMatch(out,/<script>/);
  assert.match(out,/data-tex="x\^2"/);assert.match(out,/amp;t=3725/);assert.equal(out.match(/class="cloze"/g).length,2);
});
test('V22 FSRS 休息日、20 张卡负荷、参数及幂等回放',()=>{
  const card={due:'2026-01-04T00:00:00.000Z',scheduled_days:30},counts={};
  for(let i=0;i<20;i++){
    const c=balancedCard(card,{easyDays:true,loadBalance:true},counts,[0]);
    const d=c.due.slice(0,10);assert.notEqual(d,'2026-01-04');counts[d]=(counts[d]||0)+1;
  }
  assert.equal(Object.keys(counts).length,6);assert.equal(Math.max(...Object.values(counts)),4);
  assert.equal(validWeights(Array(18).fill(1)),false);
  const history=[{date:'2026-01-01',result:'独立完成'},{date:'2026-01-03',result:'未通过'}];
  const state=baseState({mistakes:[{id:'m',history:structuredClone(history)}]});
  const [r]=replayHistory(state);assert.equal(r.fsrs.history.length,2);
  r.item.fsrs=r.fsrs;assert.deepEqual(replayHistory(state),[]);assert.deepEqual(r.item.history,history);
});
test('V22 去重、分科汇总、燃尽率和无样本',()=>{
  const state=baseState({courses:[{episodes:[{durationSec:1200}]}]}),date='2026-01-14';
  assert.equal(burndown(state,date).finish,null);
  state.days[date]={minutes:140,focusSessions:[{id:'a',minutes:100,courseId:'c',subject:'math'}]};
  const t=rangeStats(state,date,date);
  assert.equal(t.focusBySubject.math,100);assert.equal(t.focusByCourse.c,100);assert.equal(t.manualMinutes,40);
  assert.equal(burndown(state,date).finish,'2026-01-16');
});
test('V22 附件隔离、魔数、大小、去重、备份',async()=>{
  const env=fixture(),c=client(env),path='/api/attachments',img=readFileSync('web/icon-192.png');
  const send=(bytes,mime='image/png')=>c.raw('a',path,'POST',bytes,{'X-Study-Account':'a','Content-Type':mime});
  assert.equal((await send('<svg onload="x"/>')).status,400);
  assert.equal((await send(new Uint8Array(307201))).status,413);
  const {id}=await (await send(img)).json();assert.match(id,/^att_/);
  assert.equal((await (await send(img)).json()).id,id);
  assert.equal((await c.call('b',path+'/'+id,'GET',undefined,{'X-Study-Account':'b'})).status,404);
  const res=await c.call('a',path+'/'+id,'GET',undefined,{'X-Study-Account':'a'});
  assert.deepEqual(Buffer.from(await res.arrayBuffer()),img);
  assert.equal((await c.exportBackup('a')).body.modules.attachments.length,1);
});
test('V22 绑定防劫持、续期锁、目录边界、SSRF、加密与备份隔离',async t=>{
  const env=fixture(),c=client(env),root='/apps/Test',id='12345678901234567890';
  let refresh=0;
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    const u=new URL(url),method=u.searchParams.get('method');
    if(u.pathname.endsWith('/token')){
      const updating=opts.body.get('grant_type')==='refresh_token';
      if(updating){refresh++;await new Promise(resolve=>setTimeout(resolve,30));}
      return Response.json({access_token:'private-access',refresh_token:'private-refresh',expires_in:updating?3600:1});
    }
    if(method==='uinfo')return Response.json({uk:'3',netdisk_name:'test'});
    if(method==='list'&&u.searchParams.get('dir')==='/')return Response.json({errno:-9});
    if(u.hostname==='d.baidu.com'){assert.equal(opts.redirect,'manual');return Response.redirect('https://baidu.com.example.net/');}
    assert.ok(['filemetas','list'].includes(method));
    return new Response(JSON.stringify({list:[{fs_id:id,path:root+'/a.pdf',size:10,dlink:'https://d.baidu.com/d'}]}).replace('"'+id+'"',id));
  });
  const call=(route,body,user='a')=>c.call(user,'/api/baidu/'+route,body?'POST':'GET',body,{'X-Study-Account':user});
  const {state}=await (await call('auth-url?mode=oob',{clientId:'foo',clientSecret:'private-client',appName:'Test'})).json();
  assert.ok(state);
  const auth={state,code:'one'};
  assert.equal((await call('exchange',auth,'b')).status,403);
  assert.equal((await call('exchange',auth)).status,200);
  assert.equal((await call('exchange',auth)).status,403);
  const lists=await Promise.all([1,2,3].map(async()=> (await call('list?dir='+root)).json()));
  assert.equal(refresh,1);for(const list of lists)assert.equal(list[0].fsId,id);
  assert.equal((await call('list?dir=/apps/Test2')).status,403);
  assert.equal((await call('list?dir=/apps/Test/../')).status,400);
  assert.equal((await call('metas',{fsIds:[123]})).status,400);
  assert.equal((await call('download?fsId='+id)).status,403);
  const db=env.sql.prepare('SELECT * FROM baidu_accounts').get();
  assert.doesNotMatch(JSON.stringify(db),/private-/);assert.match(db.sealed_client,/^v1:/);
  const cloud=(await c.exportBackup('a')).body;
  assert.equal(cloud.baidu.mode,'sandbox');
  assert.doesNotMatch(JSON.stringify([cloud,buildBackupFiles(baseState(),cloud)]),/private-|sealed_tokens|sealed_client|baidu_accounts/);
  assert.equal((await call('disconnect',{})).status,200);
  assert.equal(env.sql.prepare('SELECT count(*) AS n FROM baidu_accounts').get().n,0);
});
test('V22 STBK1、4MB 分片重试、秒传和取消',async()=>{
  const raw=new Uint8Array(4194321),data=await protect(raw,'本地口令');
  assert.deepEqual(await protect(data,'本地口令',true),raw);
  await assert.rejects(protect(data,'错误',true));
  let n=0;
  const ctrl=new AbortController();
  const call=(route,body)=>{
    if(route==='backup/init'){assert.equal(body.blockList.length,2);return {uploadId:'x'};}
    if(route.startsWith('backup/part')){if(++n===1)throw Error('retry');return {md5:md5(body)};}
    return {done:true};
  };
  assert.ok((await uploadBlocks(data,'/a',call,()=>{},ctrl.signal)).done);assert.equal(n,3);
  assert.ok((await uploadBlocks(raw,'/a',()=>({complete:true}),()=>{},ctrl.signal)).complete);
  ctrl.abort();await assert.rejects(uploadBlocks(raw,'/a',call,()=>{},ctrl.signal));
});

test('V22 Web 回调、过期 state、上传代理及服务端片校验',async t=>{
  const env={...fixture(),BAIDU_CLIENT_ID:'test-id',BAIDU_CLIENT_SECRET:'secret',BAIDU_APP_NAME:'Test'};
  const c=client(env),headers={'X-Study-Account':'a'},path='/apps/Test/学习打卡备份/study-backup-20261226-230000.zip';
  const call=(route,body)=>c.call('a','/api/baidu/'+route,body?'POST':'GET',body,headers);
  const bytes=new Uint8Array(4194304),blockList=[md5(bytes)],fields={path,size:bytes.length,blockList};
  let rapid=false,corrupt=false;
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    const u=new URL(url),method=u.searchParams.get('method');
    if(u.pathname.endsWith('/token'))return Response.json({access_token:'x',refresh_token:'y',expires_in:3600});
    if(method==='uinfo')return Response.json({uk:2});
    if(method==='list')return Response.json({list:[]});
    if(method==='precreate')return Response.json(rapid?{return_type:2}:{return_type:1,uploadid:'id',block_list:[0]});
    if(method==='upload'){
      assert.equal(opts.body.get('file').size,4194304);
      return Response.json({md5:corrupt?'wrong':blockList[0]});
    }
    if(method==='create')return Response.json({fs_id:123,path,size:bytes.length});
    throw Error('unexpected');
  });
  const login=async()=> (await (await call('auth-url')).json()).state;
  const callback=state=>c.call('a','/api/baidu/callback?code=code&state='+state);
  const expired=await login();env.sql.prepare('UPDATE baidu_oauth_states SET expires_at=1').run();
  assert.equal((await callback(expired)).status,403);
  assert.equal((await callback(await login())).status,303);
  assert.equal((await (await call('backup/init',fields)).json()).uploadId,'id');
  const part=()=>c.raw('a','/api/baidu/backup/part?uploadId=id&partseq=0&path='+encodeURIComponent(path),'POST',bytes,headers);
  assert.equal((await part()).status,200);corrupt=true;assert.equal((await part()).status,502);
  assert.equal((await (await call('backup/commit',{...fields,uploadId:'id'})).json()).fsId,'123');
  rapid=true;assert.equal((await (await call('backup/init',fields)).json()).complete,true);
});

test('V22 同步、Worker 校验、D1 与 ZIP 保留业务引用及归属',async()=>{
  const state=baseState({courses:[{id:'c',title:'课程',baiduDir:'/apps/a',baiduRootFsId:'9223372036854775807',
    episodes:[{id:'e',title:'第一课',baiduFsId:'9223372036854775806',baiduPath:'/apps/a/1.mp4',fileSize:1024}]}],
    mistakes:[{id:'m',title:'题目',links:[],externalRef:{type:'weread',bookId:'b',noteId:'n'}}],
    resources:[{id:'r',cat:'baidu',baiduFsId:'231',baiduPath:'/apps/a/1.pdf',baiduIsDir:false}],
    days:{'2026-01-01':{minutes:5,focusSessions:[{id:'s',subject:'math',courseId:'c',episodeId:'e',label:'课程',minutes:5}],interruptions:[]}}});
  const a=structuredClone(state),b=structuredClone(state);
  for(const [s,type] of [[a,'episode'],[b,'problem']]){
    s.mistakes[0].links.push({id:'e',type});
    s.days['2026-01-01'].interruptions.push({id:type,at:123,reason:'走神疲劳'});
  }
  const merged=mergeRecords(state,a,b);
  assert.equal(merged.conflicts.length,0);
  assert.equal(merged.state.mistakes[0].links.length,2);
  assert.equal(merged.state.days['2026-01-01'].interruptions.length,2);
  const c=client(fixture());await c.putStudy('a',merged.state);
  const cloud=(await c.exportBackup('a')).body;
  const files=buildBackupFiles(merged.state,cloud);
  assert.deepEqual(JSON.parse(files['study/records.json']).local,merged.state);
  assert.deepEqual(JSON.parse(files['study/cloud.json']).state,merged.state);
  for(const bad of [{baiduFsId:123},{baiduDir:'/../'},{links:Array(21).fill({id:'e',type:'course'})}]){
    const changed=structuredClone(state);Object.assign(changed.courses[0],bad);
    assert.throws(()=>validateData(changed));
  }
});
