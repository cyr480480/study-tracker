import { BS_SLICE_MODULES } from './slices.js';
import { backupInflate, bsSha256 } from './codec.js';
import { reply } from '../http.js';

/* ========== 恢复执行 ========== */
// 批内已置 committing：数据与标记同批原子提交，重试/断线后从这里收尾而不重复写入。
async function bsFinalizeCommitted(db,user,row,body){
  const missing=[];
  const modules=Array.isArray(body.modules)?body.modules:[];
  const mode=row.mode||body.mode||'merge';
  const nextRev=Number(row.expected_revision||0)+1;
  const token=row.request_id;
  let plan=null;
  try{plan=row.report?JSON.parse(row.report):null;}catch{plan=null;}
  const studyTouched=modules.includes('study')||modules.some(m=>BS_SLICE_MODULES.has(m));
  let after=null;
  if(studyTouched){
    after=await db.prepare('SELECT revision,payload,restore_token FROM study_records WHERE account=?').bind(user).first();
    if(!after||Number(after.revision)!==nextRev||after.restore_token!==token)missing.push('study_committed_state');
    else{
      try{const st=await backupInflate(after.payload);if(!st||typeof st!=='object')missing.push('study_payload');}catch{missing.push('study_payload');}
    }
  }
  const planData=plan&&plan.plan?plan.plan:{};
  const ex=planData.extra||{};
  if(after&&ex.stateHash&&!missing.includes('study_payload')){
    try{const st=await backupInflate(after.payload);if(await bsSha256(JSON.stringify(st))!==ex.stateHash)missing.push('study_state_hash');}catch{missing.push('study_payload');}
  }
  if(ex.anki&&!missing.length){
    const cur=await db.prepare('SELECT collected,payload FROM anki_stats WHERE account=?').bind(user).first();
    let ok=false;
    try{ok=!!cur&&Number(cur.collected)===Number(ex.anki.collected)&&await bsSha256(cur.payload)===ex.anki.payloadHash;}catch{ok=false;}
    if(!ok)missing.push('anki_committed_state');
  }
  if(ex.weread&&ex.weread.shelfApply&&!missing.length){
    const cur=await db.prepare('SELECT payload FROM weread_accounts WHERE account=?').bind(user).first();
    let ok=false;
    try{ok=!!cur&&await bsSha256(JSON.stringify(JSON.parse(cur.payload)))===ex.weread.shelfHash;}catch{ok=false;}
    if(!ok)missing.push('weread_committed_state');
  }
  if(Array.isArray(ex.historyRevisions)&&!missing.length){
    for(const rev of ex.historyRevisions){
      const cur=await db.prepare('SELECT 1 AS ok FROM study_history WHERE account=? AND revision=?').bind(user,rev).first();
      if(!cur)missing.push('history_committed_state');
    }
  }
  if(missing.length)return {ok:false,missing};
  const counts=planData.counts||{};
  const revision=studyTouched?nextRev:Number(row.expected_revision||0);
  const report={
    ok:true,mode,restored:modules.slice(),requestId:body.requestId,restoredAt:planData.startedAt||Number(row.finished_at)||Date.now(),
    verified:true,account:user,counts,revision,skipped:planData.skipped||{},
    studyTouched,anki:planData.anki||null,finalizedFromCommit:true
  };
  return {ok:true,report};
}

async function bsMarkFailed(db,user,rid){
  try{await db.prepare("UPDATE backup_restore_jobs SET status='failed',finished_at=?,updated_at=? WHERE account=? AND request_id=?").bind(Date.now(),Date.now(),user,rid).run();}catch{/* 忽略 */}
}
async function bsDeletePreview(db,user,previewId){
  if(typeof previewId!=='string'||!previewId)return;
  try{await db.prepare('DELETE FROM backup_restore_previews WHERE preview_id=? AND account=?').bind(previewId,user).run();}catch{/* 忽略 */}
}
function bsRestoreErrorReply(prep){
  const extra={};
  if(prep.conflicts)extra.conflicts=prep.conflicts;if(prep.totalConflicts!==undefined)extra.totalConflicts=prep.totalConflicts;
  if(prep.addedRecords!==undefined){extra.addedRecords=prep.addedRecords;extra.added=prep.added;}
  if(prep.module)extra.module=prep.module;if(prep.moduleStatus)extra.moduleStatus=prep.moduleStatus;if(prep.reason)extra.reason=prep.reason;
  if(prep.expected!==undefined)extra.expected=prep.expected;if(prep.actual!==undefined)extra.actual=prep.actual;
  if(prep.outer!==undefined)extra.outer=prep.outer;if(prep.inner!==undefined)extra.inner=prep.inner;
  if(prep.currentSummary)extra.currentSummary=prep.currentSummary;if(prep.backupSummary)extra.backupSummary=prep.backupSummary;if(prep.downgrade!==undefined)extra.downgrade=prep.downgrade;
  if(prep.message)extra.message=prep.message;
  return reply({error:prep.error,...extra},prep.status||400);
}

export { bsFinalizeCommitted, bsDeletePreview, bsRestoreErrorReply, bsMarkFailed };
