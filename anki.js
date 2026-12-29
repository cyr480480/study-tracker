import { createGithubDispatch } from './server/github-dispatch.js';
import { validDay } from './health.js';
import { timingSafeEqualStr, ownersFor } from './server/crypto.js';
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
    response.headers.set('X-Anki-Repo',dispatch.repo(env));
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

const dispatch=createGithubDispatch({
  table:'anki_dispatch',workflow:'anki.yml',requestHeader:'X-Anki-Request',
  defaultRepo:'OWNER/anki-cloud-sync',repoEnvKey:'ANKI_REPO',
  keyEnvKeys:['ANKI_CONFIG_KEY','GARMIN_CONFIG_KEY'],allowLegacyPrefix:false
});
export const collectAnki=dispatch.collect;
