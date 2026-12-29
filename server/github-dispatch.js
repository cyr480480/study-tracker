import { sealSecret, openSecret, ownersFor } from './crypto.js';
import { reply } from './http.js';

export function createGithubDispatch({table,workflow,requestHeader,defaultRepo,repoEnvKey,keyEnvKeys,allowLegacyPrefix=false}){
  if(!['anki_dispatch','health_dispatch'].includes(table))throw Error('Invalid dispatch table');
  const repo=env=>/^[\w.-]+\/[\w.-]+$/.test(env[repoEnvKey])?env[repoEnvKey]:defaultRepo;
  async function collect(req,env,user){
    if(!user)return reply({error:'signin'},401);
    if(req.method!=='POST'||req.headers.get(requestHeader)!=='1'||
      req.headers.get('Origin')!==new URL(req.url).origin||
      req.headers.get('Sec-Fetch-Site')==='cross-site')return reply({error:'origin'},403);
    const db=env.DB;
    const owners=await ownersFor(env);
    if(owners.results.length!==1||owners.results[0].account!==user)return reply({error:'account'},403);
    if(+req.headers.get('Content-Length')>1024)return reply({error:'size'},413);
    const raw=await req.text();
    if(new TextEncoder().encode(raw).length>1024)return reply({error:'size'},413);
    let body;
    try{body=JSON.parse(raw);}catch{return reply({error:'format'},400);}
    const {action,token}=body||{};
    if(token!==undefined&&action!=='start')return reply({error:'token'},400);
    if(action==='remove'){
      // 使仍在飞行中的请求无法写回已移除的令牌，同时保留冷却时间。
      await db.prepare(`UPDATE ${table} SET sealed='',run_id='',started=started+1 WHERE account=?`).bind(user).run();
      return reply({removed:true});
    }
    if(!['start','status'].includes(action))return reply({error:'action'},400);
    if(token!==undefined&&(typeof token!=='string'||!/^github_pat_[a-zA-Z0-9_]{40,250}$/.test(token)))
      return reply({error:'token'},400);
    const row=await db.prepare(`SELECT * FROM ${table} WHERE account=?`).bind(user).first();
    if(!token&&!row?.sealed)return reply({error:'setup'},409);
    const key=keyEnvKeys.map(k=>env[k]).find(Boolean);
    if(!key)return reply({error:'config'},503);
    let pat,sealed;
    try{
      pat=token||await openSecret(key,user,allowLegacyPrefix&&!row.sealed.startsWith("v1:")?"v1:"+row.sealed:row.sealed);
      sealed=token?await sealSecret(key,user,pat):row.sealed;
    }catch{return reply({error:'config'},503);}
    const dispatch=action==='start',now=Date.now();
    if(dispatch){
      const lock=await db.prepare(`INSERT INTO ${table}(account,started) VALUES(?,?)
        ON CONFLICT(account) DO UPDATE SET started=excluded.started,run_id=''
        WHERE ${table}.started<=? AND ${table}.sealed=?`).bind(user,now,now-60000,row?.sealed||'').run();
      if(!lock.meta.changes)return reply({error:'busy'},429);
    }else if(!row.run_id||row.started<now-900000)return reply({state:'unknown'});
    const path=dispatch?'workflows/'+workflow+'/dispatches':'runs/'+row.run_id;
    const res=await fetch('https://api.github.com/repos/'+repo(env)+'/actions/'+path,{
      method:dispatch?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(15000),
      headers:{Authorization:'Bearer '+pat,Accept:'application/vnd.github+json','User-Agent':'StudyTracker',
        'X-GitHub-Api-Version':'2026-03-10','Content-Type':'application/json'},
      body:dispatch?JSON.stringify({ref:'main'}):undefined
    });
    if(!res.ok){
      if(dispatch&&[401,403,404].includes(res.status)){
        await db.prepare(`UPDATE ${table} SET started=0 WHERE account=? AND started=?`).bind(user,now).run();
        return reply({error:'token'},403);
      }
      return reply({error:'github'},502);
    }
    const result=res.status===204?{}:await res.json();
    if(!dispatch)return reply({state:result.status==='completed'?(result.conclusion==='success'?'success':'failed'):'pending'});

    const run=Number.isSafeInteger(result.workflow_run_id)?String(result.workflow_run_id):'';
    await db.prepare(`UPDATE ${table} SET sealed=?,run_id=? WHERE account=? AND started=?`)
      .bind(sealed,run,user,now).run();
    return reply({state:run?'pending':'unknown'},202);
  }

  return {repo,collect};
}
