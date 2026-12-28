import {reply} from './http.js';
export const quota=30*1024*1024;
const max=300*1024;
export function imageType(b){
  const sig=(pos,...a)=>a.every((x,i)=>b[pos+i]===x);
  if(b.length<12)return '';
  if(sig(0,137,80,78,71,13,10,26,10))return 'image/png';
  if(sig(0,255,216,255))return 'image/jpeg';
  if(sig(0,82,73,70,70)&&sig(8,87,69,66,80))return 'image/webp';
  return '';
}
async function digest(b){
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
}
export function base64(bytes){
  let s='';
  for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));
  return btoa(s);
}
export async function verifyImage(item){
  if(!item||typeof item.data!=='string'||item.data.length>max*2)return null;
  const b=Uint8Array.from(atob(item.data),c=>c.charCodeAt(0));
  const hash=await digest(b);
  return item.size===b.length&&b.length<=max&&item.mime&&imageType(b)===item.mime&&item.sha256===hash&&
    item.id==='att_'+hash&&Number.isSafeInteger(item.created_at)?b:null;
}
async function references(db,user){
  const ids=new Set();
  const record=await db.prepare('SELECT revision,payload FROM study_records WHERE account=?').bind(user).first();
  for(const row of [record,...(await db.prepare('SELECT payload FROM study_archives WHERE account=?').bind(user).all()).results]){
    if(!row)continue;
    const json=await new Response(new Response(new Uint8Array(row.payload)).body.pipeThrough(new DecompressionStream('gzip'))).text();
    for(const match of json.matchAll(/att:\/\/(att_[a-f0-9]{64})/g))ids.add(match[1]);
  }
  return {ids,revision:record?.revision||0};
}
export async function attachments(req,db,user,url){
  if(req.headers.get('X-Study-Account')!==encodeURIComponent(user)||(req.headers.has('Origin')&&req.headers.get('Origin')!==url.origin)||
    req.headers.get('Sec-Fetch-Site')==='cross-site')return reply({error:'origin'},403);
  const id=url.pathname.split('/')[3];
  if(id&&!/^att_[a-f0-9]{64}$/.test(id))return reply({error:'id'},400);
  if(req.method==='GET'){
    if(!id){
      const row=await db.prepare('SELECT COALESCE(SUM(size),0) used,COUNT(*) count FROM study_attachments WHERE account=?').bind(user).first();
      return reply({...row,quota});
    }
    const r=await db.prepare('SELECT mime,bytes FROM study_attachments WHERE account=? AND id=?').bind(user,id).first();
    if(!r)return reply({error:'missing'},404);
    return new Response(new Uint8Array(r.bytes),{headers:{'Content-Type':r.mime,'Content-Security-Policy':"default-src 'none'",
      'Cache-Control':'private, max-age=31536000, immutable','Vary':'X-Study-Account'}});
  }
  if(req.method==='DELETE'&&(id||url.searchParams.has('orphans'))){
    const {ids,revision}=await references(db,user);
    if(ids.has(id))return reply({error:'referenced'},409);
    const rows=id?[{id}]:(await db.prepare('SELECT id FROM study_attachments WHERE account=? AND created_at<?').bind(user,Date.now()-86400000).all()).results;
    let removed=0;
    for(const r of rows)if(!ids.has(r.id)){
      const res=await db.prepare('DELETE FROM study_attachments WHERE account=? AND id=? AND COALESCE((SELECT revision FROM study_records WHERE account=?),0)=?').bind(user,r.id,user,revision).run();
      removed+=res.meta.changes;
    }
    return reply({removed});
  }
  if(req.method!=='POST'||id)return reply({error:'method'},405);
  if(!req.body||Number(req.headers.get('Content-Length'))>max)return reply({error:'size'},413);
  const reader=req.body.getReader(),b=new Uint8Array(max);
  let size=0;
  for(;;){
    const {value,done}=await reader.read();
    if(done)break;
    if(size+value.length>max){reader.cancel().catch(()=>{});return reply({error:'size'},413);}
    b.set(value,size);size+=value.length;
  }
  const bytes=b.slice(0,size),mime=imageType(bytes);
  if(!mime||req.headers.get('Content-Type')!==mime)return reply({error:'image'},400);
  const hash=await digest(bytes),key='att_'+hash;
  await db.prepare('INSERT OR IGNORE INTO study_attachments(account,id,mime,size,sha256,bytes,created_at) SELECT ?,?,?,?,?,?,? WHERE (SELECT COALESCE(SUM(size),0) FROM study_attachments WHERE account=?)<=?')
    .bind(user,key,mime,size,hash,bytes.buffer,Date.now(),user,quota-size).run();
  const row=await db.prepare('SELECT id,mime,size,sha256 FROM study_attachments WHERE account=? AND id=?').bind(user,key).first();
  return row?reply(row):reply({error:'quota'},413);
}
