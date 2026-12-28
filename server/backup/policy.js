import { bsSha256 } from './codec.js';

/* ========== 模块状态与完整性校验 ========== */
const BS_MODULES=new Set(['study','attachments','archives','history','health','anki','weread','courses','examPlan','focus','algo','mistakes','review','planner','settings']);
const BS_STATUSES=new Set(['complete','empty','partial','failed','missing','corrupted','unsupported','legacy','unknown']);
const BS_FORBIDDEN_STATUSES=['failed','missing','corrupted','unsupported','unknown'];
const BS_PREVIEW_TTL=10*60*1000;
const BS_JOB_TTL=2*60*1000;
function validBackupDay(row){
  return row&&typeof row==='object'&&typeof row.day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(row.day)&&
    Number.isFinite(Date.parse(row.day))&&new Date(row.day).toISOString().slice(0,10)===row.day&&
    Number.isSafeInteger(row.collected)&&row.collected>=0&&row.metrics&&typeof row.metrics==='object'&&
    !Array.isArray(row.metrics)&&Object.keys(row.metrics).length<=40;
}
function bsStatusFor(module,backupStatus,legacyDefault){
  if(!backupStatus||typeof backupStatus!=='object')return {status:legacyDefault?'legacy':'unknown'};
  const raw=backupStatus[module];
  if(raw===undefined||raw===null)return {status:'missing'};
  const status=typeof raw==='string'?raw:(raw.status||'unknown');
  return {status:BS_STATUSES.has(status)?status:'unknown',meta:typeof raw==='object'?raw:null};
}
function bsGate(module,st,mode,body){
  if(BS_FORBIDDEN_STATUSES.includes(st.status))return {error:'module_incomplete',module,moduleStatus:st.status,status:409,message:'备份模块不完整或状态未知，禁止恢复：'+module+'（'+st.status+'）'};
  if(st.status==='partial'&&mode==='overwrite')return {error:'partial_overwrite_forbidden',module,moduleStatus:st.status,status:409,message:'部分备份不能覆盖恢复，仅允许安全合并补充'};
  if(st.status==='empty'&&body.confirmEmpty!==true)return {error:'empty_requires_confirmation',module,moduleStatus:st.status,status:409};
  if(st.status==='legacy'&&mode==='overwrite'&&body.confirmLegacy!==true)return {error:'legacy_overwrite_forbidden',module,moduleStatus:st.status,status:409,message:'旧版无清单备份默认禁止覆盖，仅允许安全合并补充'};
  return null;
}
async function bsCheckIntegrity(module,st,actualCount,hashTarget){
  const meta=st.meta;
  if(!meta||typeof meta!=='object')return null;
  if(st.status==='complete'&&meta.source==='local+cloud'&&(!Number.isSafeInteger(meta.count)||meta.count<0||!meta.sha256))
    return {error:'module_integrity',module,status:409,reason:'missing_digest'};
  if((meta.checksum!=null||meta.sha256!=null)&&(!/^[0-9a-f]{64}$/i.test(meta.sha256||meta.checksum)||(meta.checksum&&meta.sha256&&meta.checksum!==meta.sha256)))return {error:'module_integrity',module,status:409,reason:'invalid_digest'};
  if(meta.count!==undefined&&meta.count!==null&&meta.count!==''&&Number.isFinite(Number(meta.count))){
    if(Number(meta.count)!==actualCount)return {error:'module_integrity',module,reason:'count_mismatch',expected:Number(meta.count),actual:actualCount,status:409};
  }
  const digest=meta.sha256||meta.checksum;
  if(typeof digest==='string'&&/^[0-9a-f]{64}$/i.test(digest)){
    const got=await bsSha256(JSON.stringify(hashTarget===undefined?null:hashTarget));
    if(got!==digest.toLowerCase())return {error:'module_integrity',module,reason:'sha256_mismatch',status:409};
  }
  return null;
}
function bsAccountOk(req,body,user){
  // 页面 data-account 由 Worker 写入 encodeURIComponent(user)，两种等价表示都接受；其他值一律拒绝。
  const accepted=new Set([user,encodeURIComponent(user)]);
  const hdr=req.headers.get('X-Study-Account');
  if(!hdr&&!body?.account)return false;
  if(hdr!==null&&hdr!==''&&!accepted.has(hdr))return false;
  if(body&&body.account!==undefined&&body.account!==null&&body.account!==''&&!accepted.has(body.account))return false;
  return true;
}
function bsOriginOk(req,url){
  const origin=req.headers.get('Origin');
  return !(origin&&origin!==url.origin)&&req.headers.get('Sec-Fetch-Site')!=='cross-site';
}
function bsNormalizeBody(raw){
  let body;try{body=JSON.parse(raw);}catch{return {error:'format'};}
  if(!body||typeof body!=='object'||!Array.isArray(body.modules)||!body.modules.length||!body.data||typeof body.data!=='object')return {error:'format'};
  if(!body.modules.every(m=>BS_MODULES.has(m)))return {error:'module'};
  if(new Set(body.modules).size!==body.modules.length)return {error:'module'};
  return {body};
}
function bsCoreFields(body){
  return {modules:body.modules,mode:body.mode==='overwrite'?'overwrite':'merge',data:body.data,backupStatus:body.backupStatus===undefined?null:body.backupStatus,baselineState:body.baselineState===undefined?null:body.baselineState};
}
async function bsCoreHash(body){return bsSha256(JSON.stringify(bsCoreFields(body)));}
async function bsRestoreHash(body){
  const core=bsCoreFields(body);
  return bsSha256(JSON.stringify({core,expectedRevision:body.expectedRevision,conflictChoices:body.conflictChoices||{},allowAdditions:!!body.allowAdditions,confirm:!!body.confirm,confirmEmpty:!!body.confirmEmpty,confirmDowngrade:!!body.confirmDowngrade,confirmLegacy:!!body.confirmLegacy,ankiChoice:body.ankiChoice||null}));
}

export { bsStatusFor, bsGate, bsCheckIntegrity, validBackupDay, bsOriginOk, bsNormalizeBody, bsAccountOk, bsRestoreHash, BS_JOB_TTL, bsCoreHash, BS_PREVIEW_TTL };
