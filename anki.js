import { validDay } from './health.js';
import { sealSecret, openSecret, timingSafeEqualStr, ownersFor } from './server/crypto.js';
import { reply } from './server/http.js';
async function ankiDigest(text){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('');
}
export function validAnki(data){
  const num=n=>Number.isSafeInteger(n)&&n>=0;
  return data && Object.keys(data).every(k=>['collected','decks','leeches'].includes(k)) &&
    (!Object.hasOwn(data,'leeches')||(Array.isArray(data.leeches)&&data.leeches.length<=100&&data.leeches.every(x=>
      x&&Object.keys(x).length===5&&typeof x.deckPath==='string'&&x.deckPath.length<=1024&&typeof x.title==='string'&&Array.from(x.title).length<=80&&
      num(x.lapses)&&x.lapses>=6&&num(x.reps)&&Number.isSafeInteger(x.ivl)))) && num(data.collected) && data.collected<=Date.now()+600000 &&
    Array.isArray(data.decks) && data.decks.length>0 && data.decks.length<=10000 &&
    data.decks.every(d=>d && Object.keys(d).length>=3 &&
      Object.keys(d).every(k=>['path','counts','days','history','kind','deckId','historyReason'].includes(k)) &&
      (!Object.hasOwn(d,'history')||typeof d.history==='boolean') &&
      (!Object.hasOwn(d,'kind')||['normal','history'].includes(d.kind)) &&
      (!Object.hasOwn(d,'deckId')||(Number.isSafeInteger(d.deckId)&&d.deckId>0)) &&
      Array.isArray(d.path)&&d.path.length&&d.path.length<=64&&d.path.every(s=>typeof s==='string'&&s.length<=500) &&
      Array.isArray(d.counts)&&d.counts.length===6&&d.counts.every(num) &&
      Array.isArray(d.days)&&d.days.every(r=>Array.isArray(r)&&r.length===7&&validDay(r[0])&&r.slice(1).every(num)));
}
export async function anki(req,env,user){
  const db=env.DB, key=req.headers.get('X-Anki-Key');
  if(!key && user && req.method==='GET'){
    const row=await db.prepare('SELECT payload FROM anki_stats WHERE account=?').bind(user).first();
    const response=reply(row?JSON.parse(row.payload):null);
    response.headers.set('X-Anki-Repo',ankiRepo(env));
    return response;
  }
  if(!key||!env.ANKI_WRITER_HASH||!await timingSafeEqualStr(await ankiDigest(key),env.ANKI_WRITER_HASH))return reply({error:'denied'},403);
  const owners=await ownersFor(env);
  if(owners.results.length!==1)return reply({error:'account'},409);
  const owner=owners.results[0].account;
  if(req.method==='POST'&&req.headers.get('Content-Type')?.startsWith('application/json')){
    const raw=await req.text();
    if(new TextEncoder().encode(raw).length>1800000)return reply({error:'size'},413);
    let data;
    try{data=JSON.parse(raw)}catch{return reply({error:'format'},400)}
    if(!validAnki(data))return reply({error:'format'},400);
    const res=await db.prepare('INSERT INTO anki_stats(account,collected,payload) VALUES(?,?,?) ON CONFLICT(account) DO UPDATE SET collected=excluded.collected,payload=excluded.payload WHERE excluded.collected>=anki_stats.collected').bind(owner,data.collected,raw).run();
    if(!res.meta.changes)return reply({error:'stale'},409);
  }else if(req.method!=='GET')return reply({error:'request'},400);
  const row=await db.prepare('SELECT payload FROM anki_stats WHERE account=?').bind(owner).first();
  return reply({digest:row?await ankiDigest(row.payload):null});
}
function ankiRepo(env){
  return /^[\w.-]+\/[\w.-]+$/.test(env.ANKI_REPO)?env.ANKI_REPO:'OWNER/anki-cloud-sync';
}
export async function collectAnki(req,env,user){
  if(!user)return reply({error:'signin'},401);
  if(req.method!=='POST'||req.headers.get('X-Anki-Request')!=='1'||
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
    await db.prepare("UPDATE anki_dispatch SET sealed='',run_id='',started=started+1 WHERE account=?").bind(user).run();
    return reply({removed:true});
  }
  if(!['start','status'].includes(action))return reply({error:'action'},400);
  if(token!==undefined&&(typeof token!=='string'||!/^github_pat_[a-zA-Z0-9_]{40,250}$/.test(token)))
    return reply({error:'token'},400);
  const row=await db.prepare('SELECT * FROM anki_dispatch WHERE account=?').bind(user).first();
  if(!token&&!row?.sealed)return reply({error:'setup'},409);
  const key=env.ANKI_CONFIG_KEY||env.GARMIN_CONFIG_KEY;
  if(!key)return reply({error:'config'},503);
  let pat,sealed;
  try{
    pat=token||await openSecret(key,user,row.sealed);
    sealed=token?await sealSecret(key,user,pat):row.sealed;
  }catch{return reply({error:'config'},503);}
  const dispatch=action==='start',now=Date.now();
  if(dispatch){
    const lock=await db.prepare(`INSERT INTO anki_dispatch(account,started) VALUES(?,?)
      ON CONFLICT(account) DO UPDATE SET started=excluded.started,run_id=''
      WHERE anki_dispatch.started<=? AND anki_dispatch.sealed=?`).bind(user,now,now-60000,row?.sealed||'').run();
    if(!lock.meta.changes)return reply({error:'busy'},429);
  }else if(!row.run_id||row.started<now-900000)return reply({state:'unknown'});
  const path=dispatch?'workflows/anki.yml/dispatches':'runs/'+row.run_id;
  const res=await fetch('https://api.github.com/repos/'+ankiRepo(env)+'/actions/'+path,{
    method:dispatch?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(15000),
    headers:{Authorization:'Bearer '+pat,Accept:'application/vnd.github+json','User-Agent':'StudyTracker',
      'X-GitHub-Api-Version':'2026-03-10','Content-Type':'application/json'},
    body:dispatch?JSON.stringify({ref:'main'}):undefined
  });
  if(!res.ok){
    if(dispatch&&[401,403,404].includes(res.status)){
      await db.prepare('UPDATE anki_dispatch SET started=0 WHERE account=? AND started=?').bind(user,now).run();
      return reply({error:'token'},403);
    }
    return reply({error:'github'},502);
  }
  const result=res.status===204?{}:await res.json();
  if(!dispatch)return reply({state:result.status==='completed'?(result.conclusion==='success'?'success':'failed'):'pending'});

  const run=Number.isSafeInteger(result.workflow_run_id)?String(result.workflow_run_id):'';
  await db.prepare('UPDATE anki_dispatch SET sealed=?,run_id=? WHERE account=? AND started=?')
    .bind(sealed,run,user,now).run();
  return reply({state:run?'pending':'unknown'},202);
}

