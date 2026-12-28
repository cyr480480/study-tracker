import { reply } from '../http.js';

// 按请求摘要隔离暂存区。各分块先独立校验，提交时再按原顺序校验整包。
const BS_PART=524288,BS_MAX=48*1024*1024;
const bsDigestOk=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
async function bsParts(req,db,user,url){
  const id=url.searchParams.get('id');
  if(!bsDigestOk(id))return reply({error:'digest'},400);
  const now=Date.now();
  if(req.method==='GET'){
    await db.prepare('DELETE FROM restore_parts WHERE expires<=?').bind(now).run();
    const rows=await db.prepare('SELECT part FROM restore_parts WHERE account=? AND digest=? AND expires>?').bind(user,id,now).all();
    return reply({parts:rows.results.map(x=>x.part)});
  }
  if(req.method==='DELETE'){
    await db.prepare('DELETE FROM restore_parts WHERE account=? AND digest=?').bind(user,id).run();
    return reply({ok:true});
  }
  if(req.method!=='PUT')return reply({error:'method'},405);
  const i=Number(url.searchParams.get('part'));
  if(!Number.isSafeInteger(i)||i<0||i>=BS_MAX/BS_PART||Number(req.headers.get('Content-Length'))>BS_PART)return reply({error:'size'},413);
  const data=await req.arrayBuffer();
  if(!data.byteLength||data.byteLength>BS_PART)return reply({error:'size'},413);
  if(await bsBinaryDigest(data)!==req.headers.get('X-Part-SHA256'))return reply({error:'checksum'},400);
  const written=await db.prepare('INSERT OR REPLACE INTO restore_parts(account,digest,part,data,expires) SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM restore_parts WHERE account=? AND expires>?)<288').bind(user,id,i,data,now+3600000,user,now).run();
  return written.meta.changes?reply({ok:true}):reply({error:'quota'},413);
}
async function bsBinaryDigest(data){
  const digest=await crypto.subtle.digest('SHA-256',data);
  return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
}
async function bsReadInput(req,db,user,url){
  const id=url.searchParams.get('upload');
  if(!id){
    const raw=await req.text();
    return new TextEncoder().encode(raw).length>32000000?null:raw;
  }
  const size=Number(url.searchParams.get('bytes'));
  if(!bsDigestOk(id)||!Number.isSafeInteger(size)||size<1||size>BS_MAX||req.headers.get('X-Study-Account')!==encodeURIComponent(user))return null;
  const bytes=new Uint8Array(size);
  for(let i=0;i<Math.ceil(size/BS_PART);i++){
    const r=await db.prepare('SELECT data FROM restore_parts WHERE account=? AND digest=? AND part=? AND expires>?').bind(user,id,i,Date.now()).first();
    if(!r)return null;
    const block=new Uint8Array(r.data);
    if(block.length!==Math.min(BS_PART,size-i*BS_PART))return null;
    bytes.set(block,i*BS_PART);
  }
  if(await bsBinaryDigest(bytes)!==id)return null;
  try{
    const raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    const context=req.headers.get('X-Restore-Context');
    if(!context)return raw;
    if(context.length>4096)return null;
    const {requestId,previewId,safetySnapshot}=JSON.parse(decodeURIComponent(context));
    if(!requestId||!previewId)return null;
    return JSON.stringify({...JSON.parse(raw),requestId,previewId,safetySnapshot});
  }catch{return null;}
}

export { bsReadInput, bsParts };
