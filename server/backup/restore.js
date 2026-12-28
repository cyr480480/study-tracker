import { reply } from '../http.js';
import { bsOriginOk, bsNormalizeBody, bsAccountOk, bsRestoreHash, BS_JOB_TTL, bsCoreHash } from './policy.js';
import { bsReadInput } from './transport.js';
import { BS_SLICE_MODULES } from './slices.js';
import { bsFinalizeCommitted, bsDeletePreview, bsRestoreErrorReply, bsMarkFailed } from './state-machine.js';
import { bsPrepareRestore } from './prepare.js';
import { bsSha256 } from './codec.js';
import { bwAuthTag } from './reading.js';
import { bsVerifyResult } from './verify.js';

async function backupRestore(req,db,user,url,env){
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
  if(mode==='overwrite'&&body.confirm!==true)return reply({error:'confirm'},400);
  if(typeof body.requestId!=='string'||!body.requestId||body.requestId.length>120||!/^[A-Za-z0-9_.:-]+$/.test(body.requestId))return reply({error:'request_id'},400);
  if(!Number.isSafeInteger(body.expectedRevision)||body.expectedRevision<0)return reply({error:'expected_revision'},400);

  const now0=Date.now();
  const bodyHash=await bsRestoreHash(body);
  const prior=await db.prepare('SELECT * FROM backup_restore_jobs WHERE account=? AND request_id=?').bind(user,body.requestId).first();
  if(prior){
    if(prior.body_hash&&prior.body_hash!==bodyHash)return reply({error:'request_id_conflict'},409);
    if((prior.status==='verified'||prior.status==='committed')&&prior.report){
      try{return reply(JSON.parse(prior.report));}catch{return reply({error:'restore_state_corrupted'},500);}
    }
    if(prior.status==='running'&&now0-Number(prior.updated_at||prior.created_at||now0)<BS_JOB_TTL){
      return reply({error:'restore_in_progress'},409);
    }
  }

  // 预览绑定：previewId 必须属于当前账号、未过期、输入摘要一致且版本一致（提交后收尾重试不再要求预览仍有效）。
  if(body.previewId!==undefined&&body.previewId!==null&&!(prior&&prior.status==='committing')){
    if(typeof body.previewId!=='string'||!body.previewId||body.previewId.length>80||!/^[A-Za-z0-9-]+$/.test(body.previewId))return reply({error:'preview_id'},400);
    const pv=await db.prepare('SELECT * FROM backup_restore_previews WHERE preview_id=?').bind(body.previewId).first();
    if(!pv)return reply({error:'preview_invalid'},409);
    if(pv.account!==user)return reply({error:'preview_account_mismatch'},403);
    if(Number(pv.expires_at)<now0){
      try{await db.prepare('DELETE FROM backup_restore_previews WHERE preview_id=?').bind(body.previewId).run();}catch{/* 忽略 */}
      return reply({error:'preview_expired'},409);
    }
    if(body.modules.includes('study')||body.modules.some(m=>BS_SLICE_MODULES.has(m))){
      const latest=await db.prepare('SELECT revision FROM study_records WHERE account=?').bind(user).first();
      const latestRev=Number(latest?.revision)||0;
      if(Number(pv.current_revision)!==Number(body.expectedRevision)||latestRev!==Number(body.expectedRevision))return reply({error:'revision_changed',currentRevision:latestRev},409);
    }
    const core=await bsCoreHash(body);
    if(core!==pv.body_hash)return reply({error:'preview_stale'},409);
  }

  const lock=await db.prepare(`INSERT INTO backup_restore_locks(account,request_id,created_at,expires_at) VALUES(?,?,?,?)
    ON CONFLICT(account) DO UPDATE SET request_id=excluded.request_id,created_at=excluded.created_at,expires_at=excluded.expires_at
    WHERE backup_restore_locks.expires_at < ? OR backup_restore_locks.request_id = ?`)
    .bind(user,body.requestId,now0,now0+BS_JOB_TTL,now0,body.requestId).run();
  if(Number(lock.meta.changes)!==1)return reply({error:'restore_in_progress'},409);

  try{
    // 提交阶段中断后重试：批内已将任务置为 committing，说明业务数据与标记在同一原子批中已提交，直接回读校验并收尾，不重复执行合并/写入。
    if(prior&&prior.status==='committing'){
      const fin=await bsFinalizeCommitted(db,user,prior,body);
      if(!fin.ok)return reply({error:'restore_verify_failed',justCommitted:true,missing:fin.missing},500);
      try{
        await db.prepare("UPDATE backup_restore_jobs SET status='verified',report=?,finished_at=?,updated_at=? WHERE account=? AND request_id=?")
          .bind(JSON.stringify(fin.report),Date.now(),Date.now(),user,body.requestId).run();
      }catch{/* 回读已通过，报告仍可返回 */}
      await bsDeletePreview(db,user,body.previewId);
      return reply(fin.report);
    }
    const prep=await bsPrepareRestore(db,user,body,mode,'restore',env);
    if(prep.error)return bsRestoreErrorReply(prep);
    const sw=prep.steps.study||(prep.steps.slices&&!prep.steps.slices.skippedAll?prep.steps.slices:null);
    const studyIncluded=!!sw;
    if(studyIncluded&&Number(body.expectedRevision)!==Number(prep.currentRevision)){
      return reply({error:'revision_changed',currentRevision:prep.currentRevision},409);
    }
    const curRev=prep.currentRevision,nextRev=curRev+1,token=body.requestId,now=prep.now;

    // 任务进入 running（锁已持有；旧任务重试会更新同一行并重置）。计划报告随任务保存，便于提交后中断时收尾。
    const planCounts={};
    if(prep.steps.study)planCounts.study={changes:1,revision:nextRev,mode,merge:prep.steps.study.mergeStats||null,conflictsResolved:Object.keys(body.conflictChoices||{}).length};
    if(prep.steps.slices&&!prep.steps.slices.skippedAll)planCounts.slices={modules:prep.steps.slices.modules.slice(),changes:1,revision:nextRev,mode,merge:prep.steps.slices.mergeStats||null,conflictsResolved:Object.keys(body.conflictChoices||{}).length};
    if(prep.steps.health)planCounts.health={received:prep.steps.health.rows.length,applied:prep.steps.health.rows.length,changes:prep.steps.health.rows.length,status:prep.steps.health.status,...(mode==='overwrite'?{replaced:prep.steps.health.currentCount}:{})};
    if(prep.steps.anki)planCounts.anki={action:prep.steps.anki.action,collected:prep.steps.anki.collected??null,changes:['insert','update','replace','update_equal_choice'].includes(prep.steps.anki.action)?1:0,applied:['insert','update','replace','update_equal_choice'].includes(prep.steps.anki.action)};
    if(prep.steps.history)planCounts.history={received:prep.steps.history.total,enqueued:prep.steps.history.rows.length,applied:prep.steps.history.rows.length,skipped:prep.steps.history.skipped};
    if(prep.steps.weread)planCounts.weread={action:prep.steps.weread.action,expected:prep.steps.weread.count||0,shelfApplied:!!prep.steps.weread.shelfApply};
    const extraPlan={};
    if(sw)extraPlan.stateHash=await bsSha256(JSON.stringify(sw.state));
    if(prep.steps.anki&&['insert','update','replace','update_equal_choice'].includes(prep.steps.anki.action))extraPlan.anki={collected:prep.steps.anki.collected,payloadHash:await bsSha256(prep.steps.anki.rawAnki)};
    if(prep.steps.weread&&prep.steps.weread.action!=='skip')extraPlan.weread={action:prep.steps.weread.action,shelfApply:!!prep.steps.weread.shelfApply,shelfHash:prep.steps.weread.shelfApply?await bsSha256(JSON.stringify(prep.steps.weread.value.shelf)):null,count:prep.steps.weread.count};
    if(prep.steps.history)extraPlan.historyRevisions=prep.steps.history.rows.map(r=>r.revision);
    const plan=JSON.stringify({pending:true,plan:{startedAt:now,expectedRevision:curRev,nextRevision:nextRev,mode,modules:body.modules.slice(),counts:planCounts,skipped:prep.skipped,extra:extraPlan,anki:prep.steps.anki?{action:prep.steps.anki.action,downgrade:!!prep.steps.anki.downgrade}:null}});
    try{
      if(prior){
        await db.prepare("UPDATE backup_restore_jobs SET status='running',created_at=?,updated_at=?,expected_revision=?,mode=?,modules=?,body_hash=?,report=?,finished_at=NULL WHERE account=? AND request_id=?")
          .bind(now,now,curRev,mode,body.modules.join(','),bodyHash,plan,user,body.requestId).run();
      }else{
        await db.prepare("INSERT INTO backup_restore_jobs(account,request_id,created_at,updated_at,status,expected_revision,mode,modules,body_hash,report) VALUES(?,?,?,?,?,?,?,?,?,?)")
          .bind(user,body.requestId,now,now,'running',curRev,mode,body.modules.join(','),bodyHash,plan).run();
      }
    }catch{
      const again=await db.prepare('SELECT status,report FROM backup_restore_jobs WHERE account=? AND request_id=?').bind(user,body.requestId).first();
      if(again&&again.status==='verified'&&again.report)return reply(JSON.parse(again.report));
      return reply({error:'restore_in_progress'},409);
    }

    const studyGuard='EXISTS (SELECT 1 FROM study_records WHERE account=? AND revision=? AND restore_token=?)';
    const jobGuard="EXISTS (SELECT 1 FROM backup_restore_jobs WHERE account=? AND request_id=? AND status='running')";
    const guardSql=studyIncluded?studyGuard:jobGuard;
    const guardParams=studyIncluded?[user,nextRev,token]:[user,body.requestId];
    const stmts=[],meta=[];
    const push=(sql,params,info)=>{stmts.push(db.prepare(sql).bind(...params));meta.push(info);};

    // 在同一个 D1 批次内断言。条件 UPDATE 影响零行并不会自动回滚。
    const requireRow=(sql,args)=>push('INSERT INTO restore_assertion(ok) SELECT 0 WHERE NOT ('+sql+')',args,{module:'guard',action:'assert'});
    requireRow(jobGuard+' AND EXISTS(SELECT 1 FROM backup_restore_locks WHERE account=? AND request_id=?)',
      [user,body.requestId,user,body.requestId]);
    const wrConn=prep.steps.weread?.conn;
    if(wrConn)requireRow('EXISTS(SELECT 1 FROM weread_accounts WHERE account=? AND auth_tag=? AND conn_id=?)',
      [user,wrConn.auth_tag,wrConn.conn_id]);
    if(studyIncluded){
      const row=prep.currentRow;
      if(row){
        push('UPDATE study_records SET revision=?,payload=?,updated_at=?,restore_token=? WHERE account=? AND revision=?',
          [nextRev,sw.payload,now,token,user,curRev],{module:prep.steps.study?'study':'slices',action:'cas'});
        push('INSERT OR IGNORE INTO study_history(account,revision,payload,updated_at) SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM study_records WHERE account=? AND revision=? AND restore_token=?)',
          [user,curRev,row.payload,row.updated_at,user,nextRev,token],{module:prep.steps.study?'study':'slices',action:'history'});
      }else{
        push('INSERT INTO study_records(account,revision,payload,updated_at,restore_token) SELECT ?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM study_records WHERE account=?)',
          [user,nextRev,sw.payload,now,token,user],{module:prep.steps.study?'study':'slices',action:'cas'});
      }
    }
    if(studyIncluded)requireRow(studyGuard,guardParams);
    // 先按保留窗口清理旧历史，再补回备份中的历史版本：本次恢复的历史快照不应被同一批的保留策略删除。
    if(studyIncluded){
      push('DELETE FROM study_history WHERE account=? AND revision <= COALESCE((SELECT revision-31 FROM study_records WHERE account=?),0)',[user,user],{module:'study',action:'cleanup'});
    }
    // 历史版本恢复：仅补充早于当前版本且不存在的快照，不改变当前学习记录与版本号。
    for(const r of prep.steps.attachments||[]){
      push('INSERT OR IGNORE INTO study_attachments(account,id,mime,size,sha256,bytes,created_at) SELECT ?,?,?,?,?,?,? WHERE '+guardSql,
        [user,r.id,r.mime,r.size,r.sha256,r.bytes,r.created_at,...guardParams],{module:'attachments',action:'insert'});
    }
    if(prep.steps.archives){
      if(mode==='overwrite')push('DELETE FROM study_archives WHERE account=? AND '+guardSql,[user,...guardParams],{module:'archives',action:'delete'});
      for(const r of prep.steps.archives){
        push('INSERT OR REPLACE INTO study_archives(account,year,payload,summary,updated_at) SELECT ?,?,?,?,? WHERE '+guardSql,
          [user,r.year,r.payload,JSON.stringify(r.summary),now,...guardParams],{module:'archives',action:'insert'});
      }
    }
    if(prep.steps.history){
      for(const hrow of prep.steps.history.rows){
        push("INSERT OR IGNORE INTO study_history(account,revision,payload,updated_at) SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM backup_restore_jobs WHERE account=? AND request_id=? AND status='running')",
          [user,hrow.revision,hrow.payload,hrow.updatedAt,user,body.requestId],{module:'history',action:'insert'});
      }
    }

    if(prep.steps.health){
      const h=prep.steps.health;
      if(mode==='overwrite'){
        if(h.rows.length){
          const maxCollected=h.rows.reduce((m,r)=>Math.max(m,r.collected),0);
          // 只清理不晚于备份范围的记录；恢复期间其他设备写入的更新记录不被删除。
          push(`DELETE FROM health_days WHERE account=? AND collected<=? AND ${guardSql}`,[user,maxCollected,...guardParams],{module:'health',action:'delete'});
        }else{
          push(`DELETE FROM health_days WHERE account=? AND ${guardSql}`,[user,...guardParams],{module:'health',action:'delete'});
        }
      }
      for(const r of h.rows){
        const metrics=JSON.stringify(r.metrics);
        if(mode==='overwrite'){
          push(`INSERT INTO health_days(account,day,collected,metrics) SELECT ?,?,?,? WHERE ${guardSql} ON CONFLICT(account,day) DO UPDATE SET collected=excluded.collected,metrics=excluded.metrics WHERE excluded.collected>=health_days.collected`,
            [user,r.day,r.collected,metrics,...guardParams],{module:'health',action:'upsert'});
        }else{
          push(`INSERT INTO health_days(account,day,collected,metrics) SELECT ?,?,?,? WHERE ${guardSql} ON CONFLICT(account,day) DO UPDATE SET collected=excluded.collected,metrics=excluded.metrics WHERE excluded.collected>=health_days.collected`,
            [user,r.day,r.collected,metrics,...guardParams],{module:'health',action:'upsert'});
        }
      }
    }

    if(prep.steps.anki){
      const a=prep.steps.anki;
      if(a.action==='skip'){/* no statements */}
      else if(a.action==='insert'){
        push(`INSERT INTO anki_stats(account,collected,payload) SELECT ?,?,? WHERE ${guardSql} ON CONFLICT(account) DO NOTHING`,
          [user,a.collected,a.rawAnki,...guardParams],{module:'anki',action:'insert'});
      }else if(a.action==='replace'){
        push(`INSERT INTO anki_stats(account,collected,payload) SELECT ?,?,? WHERE ${guardSql} ON CONFLICT(account) DO UPDATE SET collected=excluded.collected,payload=excluded.payload`,
          [user,a.collected,a.rawAnki,...guardParams],{module:'anki',action:'replace'});
      }else{
        // 条件更新：恢复过程中若有更新的自动同步到达绝不回退；受影响行数写进报告。
        push(`UPDATE anki_stats SET collected=?,payload=? WHERE account=? AND collected<=? AND ${guardSql}`,
          [a.collected,a.rawAnki,user,a.collected,...guardParams],{module:'anki',action:'update'});
      }
    }


    if(prep.steps.weread&&prep.steps.weread.action!=='skip'){
      const w=prep.steps.weread,conn=w.conn,auth=await bwAuthTag(conn.api_key);
      const connGuard='EXISTS (SELECT 1 FROM weread_accounts WHERE account=? AND auth_tag=? AND conn_id=?) AND EXISTS (SELECT 1 FROM backup_restore_jobs WHERE account=? AND request_id=? AND status=\'running\')';
      const cparams=[user,conn.auth_tag,conn.conn_id,user,body.requestId];
      // 使恢复前发起、尚未落地的旧请求失效；API Key 与连接版本始终保持当前账号既有值，绝不由备份覆盖。
      push("UPDATE weread_request_versions SET seq=seq+1 WHERE account=? AND conn_id=? AND EXISTS (SELECT 1 FROM backup_restore_jobs WHERE account=? AND request_id=? AND status='running')",[user,conn.conn_id,user,body.requestId],{module:'weread',action:'version_bump'});
      if(w.shelfApply){
        if(mode==='overwrite'){
          push(`UPDATE weread_accounts SET refreshed_at=?,payload=? WHERE account=? AND auth_tag=? AND conn_id=? AND EXISTS (SELECT 1 FROM backup_restore_jobs WHERE account=? AND request_id=? AND status='running')`,
            [w.value.refreshedAt,JSON.stringify(w.value.shelf),user,conn.auth_tag,conn.conn_id,user,body.requestId],{module:'weread',action:'shelf'});
        }else{
          push(`UPDATE weread_accounts SET refreshed_at=?,payload=? WHERE account=? AND auth_tag=? AND conn_id=? AND refreshed_at<=? AND EXISTS (SELECT 1 FROM backup_restore_jobs WHERE account=? AND request_id=? AND status='running')`,
            [w.value.refreshedAt,JSON.stringify(w.value.shelf),user,conn.auth_tag,conn.conn_id,w.value.refreshedAt,user,body.requestId],{module:'weread',action:'shelf'});
        }
      }
      if(mode==='overwrite'){
        push("DELETE FROM weread_note_chunks WHERE account=? AND conn_id=? AND EXISTS (SELECT 1 FROM backup_restore_jobs WHERE account=? AND request_id=? AND status='running')",[user,conn.conn_id,user,body.requestId],{module:'weread',action:'clear_chunks'});
        push("DELETE FROM weread_notes WHERE account=? AND conn_id=? AND EXISTS (SELECT 1 FROM backup_restore_jobs WHERE account=? AND request_id=? AND status='running')",[user,conn.conn_id,user,body.requestId],{module:'weread',action:'clear_notes'});
        push("DELETE FROM weread_progress WHERE account=? AND conn_id=? AND EXISTS (SELECT 1 FROM backup_restore_jobs WHERE account=? AND request_id=? AND status='running')",[user,conn.conn_id,user,body.requestId],{module:'weread',action:'clear_progress'});
      }
      for(const p of w.value.progress||[]){
        push(`INSERT INTO weread_progress(account,book_id,conn_id,auth,fetched_at,payload) SELECT ?,?,?,?,?,? WHERE ${connGuard}
          ON CONFLICT(account,book_id) DO UPDATE SET conn_id=excluded.conn_id,auth=excluded.auth,fetched_at=excluded.fetched_at,payload=excluded.payload WHERE excluded.fetched_at>=weread_progress.fetched_at`,
          [user,p.bookId,conn.conn_id,auth,p.fetchedAt,JSON.stringify(p.value),...cparams],{module:'weread',action:'progress'});
      }
      for(const n of w.value.notes||[]){
        const chunks=(w.value.chunks||[]).filter(c=>c.bookId===n.bookId);
        push(`DELETE FROM weread_note_chunks WHERE account=? AND book_id=? AND ${connGuard} AND EXISTS (SELECT 1 FROM weread_notes WHERE account=? AND book_id=? AND fetched_at<=?)`,
          [user,n.bookId,...cparams,user,n.bookId,n.fetchedAt],{module:'weread',action:'chunks_clear'});
        push(`INSERT INTO weread_notes(account,book_id,auth,conn_id,fetched_at,payload) SELECT ?,?,?,?,?,? WHERE ${connGuard}
          ON CONFLICT(account,book_id) DO UPDATE SET auth=excluded.auth,conn_id=excluded.conn_id,fetched_at=excluded.fetched_at,payload=excluded.payload WHERE excluded.fetched_at>=weread_notes.fetched_at`,
          [user,n.bookId,auth,conn.conn_id,n.fetchedAt,JSON.stringify(n.meta),...cparams],{module:'weread',action:'note'});
        for(const c of chunks){
          push(`INSERT OR REPLACE INTO weread_note_chunks(account,book_id,kind,chunk_no,auth,conn_id,fetched_at,payload) SELECT ?,?,?,?,?,?,?,? WHERE ${connGuard}
            AND EXISTS (SELECT 1 FROM weread_notes WHERE account=? AND book_id=? AND fetched_at=?)`,
            [user,c.bookId,c.kind,c.chunkNo,auth,conn.conn_id,c.fetchedAt,c.payload,...cparams,user,c.bookId,n.fetchedAt],{module:'weread',action:'chunk'});
        }
      }
    }

    // 任务提交标记与业务数据同批写入：批处理成功即代表数据已提交，响应丢失后可据此恢复结果。
    if(studyIncluded){
      push(`UPDATE backup_restore_jobs SET status='committing',updated_at=?,finished_at=? WHERE account=? AND request_id=? AND ${guardSql}`,
        [now,now,user,body.requestId,...guardParams],{module:'job',action:'commit'});
    }else{
      push("UPDATE backup_restore_jobs SET status='committing',updated_at=?,finished_at=? WHERE account=? AND request_id=? AND status='running'",
        [now,now,user,body.requestId],{module:'job',action:'cas'});
    }

    let results;
    try{
      requireRow("EXISTS(SELECT 1 FROM backup_restore_jobs WHERE account=? AND request_id=? AND status='committing')",[user,body.requestId]);
      results=await db.batch(stmts);
    }catch{
      let partial=false;
      try{
        if(studyIncluded){
          const chk=await db.prepare('SELECT revision,restore_token FROM study_records WHERE account=?').bind(user).first();
          partial=!!chk&&Number(chk.revision)===nextRev&&chk.restore_token===token;
        }else{
          const chk=await db.prepare('SELECT status FROM backup_restore_jobs WHERE account=? AND request_id=?').bind(user,body.requestId).first();
          partial=!!chk&&chk.status==='committing';
        }
      }catch{partial=true;}
      if(partial){
        let jobNow=null;
        try{jobNow=await db.prepare('SELECT * FROM backup_restore_jobs WHERE account=? AND request_id=?').bind(user,body.requestId).first();}catch{jobNow=null;}
        if(jobNow&&jobNow.status==='committing'){
          // 完整批处理（含提交标记）已经落地，仅返回路径异常：按已提交收尾并返回可核验报告。
          const fin=await bsFinalizeCommitted(db,user,jobNow,body);
          if(fin.ok){
            try{await db.prepare("UPDATE backup_restore_jobs SET status='verified',report=?,finished_at=?,updated_at=? WHERE account=? AND request_id=?").bind(JSON.stringify(fin.report),Date.now(),Date.now(),user,body.requestId).run();}catch{/* 忽略 */}
            return reply(fin.report);
          }
        }
        try{await db.prepare("UPDATE backup_restore_jobs SET status='needs_recovery',updated_at=? WHERE account=? AND request_id=?").bind(Date.now(),user,body.requestId).run();}catch{/* 忽略 */}
      }else{
        const status=await db.prepare('SELECT status FROM backup_restore_jobs WHERE account=? AND request_id=?').bind(user,body.requestId).first();
        if(status?.status!=='running')return reply({error:'restore_guard_failed',rolledBack:true},409);
        await bsMarkFailed(db,user,body.requestId);
        if(studyIncluded){
          const actual=await db.prepare('SELECT revision FROM study_records WHERE account=?').bind(user).first();
          if(Number(actual?.revision||0)!==curRev)return reply({error:'revision_changed',rolledBack:true,currentRevision:actual?.revision||0},409);
        }
      }
      return reply({error:'restore_failed',rolledBack:!partial,justCommitted:partial,
        message:partial?'数据库事务异常，检测到可能的部分写入；请勿重试同一请求，按回滚方案使用恢复前安全快照':'数据库事务失败，单批事务未提交，已整体回滚'},502);
    }

    const casIndex=meta.findIndex(m=>m.action==='cas');
    const casChanges=casIndex>=0?Number(results[casIndex]?.meta?.changes||0):0;
    if(casChanges!==1){
      await bsMarkFailed(db,user,body.requestId);
      if(studyIncluded){
        const latest=await db.prepare('SELECT revision FROM study_records WHERE account=?').bind(user).first();
        return reply({error:'revision_changed',currentRevision:Number(latest?.revision)||0,rolledBack:true},409);
      }
      return reply({error:'restore_guard_failed',rolledBack:true},409);
    }

    const commitIndex=meta.findIndex(m=>m.action==='commit');
    if(commitIndex>=0&&Number(results[commitIndex]?.meta?.changes||0)!==1){
      await bsMarkFailed(db,user,body.requestId);
      return reply({error:'restore_guard_failed',rolledBack:true},409);
    }

    const fin=await bsVerifyResult(db,user,body,prep,mode,token,nextRev);
    if(!fin.ok)return reply({error:'restore_verify_failed',justCommitted:true,missing:fin.missing},500);
    const report={ok:true,mode,restored:body.modules.slice(),requestId:body.requestId,restoredAt:now,verified:true,account:user,...fin.report};
    try{
      await db.prepare("UPDATE backup_restore_jobs SET status='verified',report=?,finished_at=?,updated_at=? WHERE account=? AND request_id=?")
        .bind(JSON.stringify(report),Date.now(),Date.now(),user,body.requestId).run();
    }catch{report.jobMarked=false;}
    await bsDeletePreview(db,user,body.previewId);
    return reply(report);
  }finally{
    try{await db.prepare('DELETE FROM backup_restore_locks WHERE account=? AND request_id=?').bind(user,body.requestId).run();}catch{/* 忽略 */}
  }
}

export { backupRestore };
