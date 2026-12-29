import { reply } from '../http.js';
import { bsOriginOk, bsNormalizeBody, bsAccountOk, bsCoreHash, BS_PREVIEW_TTL, BS_JOB_TTL } from './policy.js';
import { bsReadInput, bsParts } from './transport.js';
import { bsPrepareRestore } from './prepare.js';
import { bsRestoreErrorReply } from './state-machine.js';
import { backupRestore } from './restore.js';
import { backupExport, backupSummary } from './export.js';

async function backupPreview(req,db,user,url,env){
  if(req.method!=='POST')return reply({error:'method'},405);
  if(!bsOriginOk(req,url))return reply({error:'origin'},403);
  if(req.headers.get('Content-Type')?.split(';')[0]!=='application/json')return reply({error:'type'},415);
  const raw=await bsReadInput(req,db,user,url);
  if(raw===null)return reply({error:url.searchParams.has('upload')?'upload_incomplete':'size'},413);
  const norm=bsNormalizeBody(raw);
  if(norm.error)return reply({error:norm.error},norm.status||400);
  const body=norm.body;
  if(!bsAccountOk(req,body,user))return reply({error:'account'},403);
  const mode=body.mode==='overwrite'?'overwrite':'merge';
  const prepared=await bsPrepareRestore(db,user,body,mode,'preview',env);
  if(prepared.error)return bsRestoreErrorReply(prepared);
  const now=Date.now();
  let previewId='';
  try{
    previewId=typeof crypto.randomUUID==='function'?crypto.randomUUID():('pv-'+now.toString(36)+'-'+Math.random().toString(36).slice(2,10));
    const coreHash=await bsCoreHash(body);
    try{await db.prepare('DELETE FROM backup_restore_previews WHERE expires_at<?').bind(now).run();}catch{/* 忽略 */}
    await db.prepare('INSERT INTO backup_restore_previews(preview_id,account,created_at,expires_at,body_hash,current_revision,modules) VALUES(?,?,?,?,?,?,?)')
      .bind(previewId,user,now,now+BS_PREVIEW_TTL,coreHash,prepared.currentRevision,body.modules.join(',')).run();
  }catch{
    return reply({error:'preview_store_failed'},500);
  }
  return reply({...prepared,previewId,previewExpiresAt:now+BS_PREVIEW_TTL,account:user,boundRevision:prepared.currentRevision});
}

async function backupRequest(req,env,user,url){
  if(!user)return reply({error:'signin'},401);
  const path=url.pathname;
  if(path==='/api/backup/status'||path==='/api/backup/parts'){
    if(req.headers.get('X-Study-Account')!==encodeURIComponent(user)||!bsOriginOk(req,url))return reply({error:'account'},403);
    if(path.endsWith('/parts'))return bsParts(req,env.DB,user,url);
    if(req.method!=='GET')return reply({error:'method'},405);
    const job=await env.DB.prepare('SELECT request_id,status,updated_at,modules,finished_at FROM backup_restore_jobs WHERE account=? AND request_id=?').bind(user,url.searchParams.get('id')||'').first();
    if(!job)return reply({error:'missing'},404);
    if(job.status==='running'&&Date.now()-job.updated_at>BS_JOB_TTL)job.status='expired';
    return reply(job);
  }
  if(path==='/api/backup/restore'&&req.method!=='POST')return reply({error:'method'},405);
  if(path==='/api/backup/restore')return backupRestore(req,env.DB,user,url,env);
  if(path==='/api/backup/preview'){
    if(req.method!=='POST')return reply({error:'method'},405);
    return backupPreview(req,env.DB,user,url,env);
  }
  if(path==='/api/backup'){
    const hdr=req.headers.get('X-Study-Account');
    if(hdr!==null&&hdr!==''&&hdr!==user&&hdr!==encodeURIComponent(user))return reply({error:'account'},403);
    if(req.method==='GET'&&url.searchParams.get('summary')==='1')return backupSummary(env.DB,user);
    if(req.method==='GET')return backupExport(env.DB,user,env);
    if(req.method==='POST')return backupRestore(req,env.DB,user,url,env);
  }
  return reply({error:'method'},405);
}

export { backupRequest };
