import { backupInflate } from './codec.js';
import { bsEq } from './merge.js';
import { bsWereadCount } from './reading.js';

/* ========== 结果回读与报告 ========== */
async function bsVerifyResult(db,user,body,prep,mode,token,nextRev){
  const missing=[];
  const counts={};
  const skipped={...prep.skipped};
  if(prep.steps.study){
    const after=await db.prepare('SELECT revision,payload,restore_token FROM study_records WHERE account=?').bind(user).first();
    if(!after||Number(after.revision)!==nextRev||after.restore_token!==token)missing.push('study_revision');
    else{
      try{const saved=await backupInflate(after.payload);if(!bsEq(saved,prep.steps.study.state))missing.push('study_payload');}catch{missing.push('study_payload');}
    }
    counts.study={changes:1,revision:nextRev,mode,merge:prep.steps.study.mergeStats||null,conflictsResolved:Object.keys(body.conflictChoices||{}).length};
  }
  if(prep.steps.slices&&!prep.steps.slices.skippedAll){
    const after=await db.prepare('SELECT revision,payload,restore_token FROM study_records WHERE account=?').bind(user).first();
    if(!after||Number(after.revision)!==nextRev||after.restore_token!==token)missing.push('study_revision');
    else{
      try{const saved=await backupInflate(after.payload);if(!bsEq(saved,prep.steps.slices.state))missing.push('study_payload');}catch{missing.push('study_payload');}
    }
    counts.slices={modules:prep.steps.slices.modules.slice(),changes:1,revision:nextRev,mode,merge:prep.steps.slices.mergeStats||null,conflictsResolved:Object.keys(body.conflictChoices||{}).length};
  }
  if(prep.steps.health){
    const h=prep.steps.health;
    const dbRows=await db.prepare('SELECT day,collected,metrics FROM health_days WHERE account=?').bind(user).all();
    const map=new Map((dbRows.results||[]).map(r=>[r.day,r]));
    let matched=0,bad=0;
    for(const r of h.rows){
      const cur=map.get(r.day);
      const metric=JSON.stringify(r.metrics);
      if(cur&&Number(cur.collected)===Number(r.collected)&&cur.metrics===metric)matched++;
      if(!cur||(cur.metrics!==metric&&Number(cur.collected)<Number(r.collected)))bad++;
    }
    counts.health={received:h.rows.length,applied:matched,changes:matched,status:h.status};
    if(mode==='overwrite')counts.health.replaced=h.currentCount;
    if(bad)missing.push('health_rows');
  }
  if(prep.steps.anki){
    const a=prep.steps.anki;
    const curRow=await db.prepare('SELECT collected,payload FROM anki_stats WHERE account=?').bind(user).first();
    let applied=false;
    if(a.action!=='skip'&&curRow){
      try{applied=Number(curRow.collected)===Number(a.collected)&&bsEq(JSON.parse(curRow.payload),JSON.parse(a.rawAnki));}catch{applied=false;}
    }
    counts.anki={action:a.action,collected:a.collected,changes:applied?1:0,applied};
    if(a.action==='skip'){/* skipped already set by prepare */}
    else if(!applied){
      if(curRow&&Number(curRow.collected)>Number(a.collected))skipped.anki='newer_snapshot_arrived';
      else if(a.action==='insert'&&curRow)skipped.anki='existing_snapshot_kept';
      else missing.push('anki_snapshot');
    }
  }
  if(prep.steps.attachments){
    for(const r of prep.steps.attachments){
      const row=await db.prepare('SELECT sha256 FROM study_attachments WHERE account=? AND id=?').bind(user,r.id).first();
      if(row?.sha256!==r.sha256)missing.push('attachment');
    }
    counts.attachments={applied:prep.steps.attachments.length};
  }
  if(prep.steps.archives){
    for(const r of prep.steps.archives){
      const saved=await db.prepare('SELECT payload FROM study_archives WHERE account=? AND year=?').bind(user,r.year).first();
      if(!saved||!bsEq(await backupInflate(saved.payload),body.data.archives[r.year]))missing.push('archive_payload');
    }
    counts.archives={applied:prep.steps.archives.length};
  }
  if(prep.steps.history){
    const h=prep.steps.history;
    let applied=0,bad=0;
    for(const row of h.rows){
      const cur=await db.prepare('SELECT payload FROM study_history WHERE account=? AND revision=?').bind(user,row.revision).first();
      if(!cur){bad++;continue;}
      try{const saved=await backupInflate(cur.payload);if(bsEq(saved,row.state))applied++;else bad++;}catch{bad++;}
    }
    counts.history={received:h.total,enqueued:h.rows.length,applied,skipped:h.skipped,status:h.status};
    if(bad)missing.push('history_rows');
  }
  if(prep.steps.weread){
    const w=prep.steps.weread;
    if(w.action==='skip')counts.weread={action:'skip',changes:0};
    else{
      const conn=await db.prepare('SELECT refreshed_at,payload FROM weread_accounts WHERE account=?').bind(user).first();
      let applied=0,bad=0,shelfApplied=false,shelfKept=false;
      if(w.value.shelf!==undefined&&w.value.shelf!==null){
        if(w.shelfApply){
          try{const curPayload=conn&&conn.payload?JSON.parse(conn.payload):null;shelfApplied=!!conn&&bsEq(curPayload,w.value.shelf)&&Number(conn.refreshed_at)===Number(w.value.refreshedAt);}catch{shelfApplied=false;}
          if(!shelfApplied)bad++;
        }else shelfKept=true;
      }
      for(const p of w.value.progress||[]){
        const cur=await db.prepare('SELECT fetched_at,payload FROM weread_progress WHERE account=? AND book_id=?').bind(user,p.bookId).first();
        let same=false;try{same=cur&&Number(cur.fetched_at)===Number(p.fetchedAt)&&bsEq(JSON.parse(cur.payload),p.value);}catch{same=false;}
        if(same)applied++;
        else if(cur&&Number(cur.fetched_at)>Number(p.fetchedAt)){/* 保留更新的当前进度 */}
        else bad++;
      }
      const backupNotes=new Map((w.value.notes||[]).map(n=>[n.bookId,n]));
      const notesNow=new Map();
      for(const n of w.value.notes||[]){
        const cur=await db.prepare('SELECT fetched_at,payload FROM weread_notes WHERE account=? AND book_id=?').bind(user,n.bookId).first();
        const fetched=cur?Number(cur.fetched_at):0;notesNow.set(n.bookId,fetched);
        let same=false;try{same=!!cur&&fetched===Number(n.fetchedAt)&&bsEq(JSON.parse(cur.payload),n.meta);}catch{same=false;}
        if(same)applied++;
        else if(cur&&fetched>Number(n.fetchedAt)){/* 保留更新的当前笔记元数据 */}
        else bad++;
      }
      for(const c of w.value.chunks||[]){
        const meta=backupNotes.get(c.bookId);
        const curNoteFetched=meta?Number(notesNow.get(c.bookId)||0):0;
        if(meta&&curNoteFetched>Number(meta.fetchedAt))continue; // 该书保留了更新的当前快照
        const cur=await db.prepare('SELECT fetched_at,payload FROM weread_note_chunks WHERE account=? AND book_id=? AND kind=? AND chunk_no=?').bind(user,c.bookId,c.kind,c.chunkNo).first();
        if(cur&&Number(cur.fetched_at)===Number(c.fetchedAt)&&cur.payload===c.payload)applied++;
        else bad++;
      }
      if(!conn)bad++;
      counts.weread={action:w.action,applied,shelfApplied,shelfKept,expected:bsWereadCount(w.value),changes:applied+(shelfApplied?1:0)};
      if(bad)missing.push('weread_cache');
    }
  }
  const studyTouched=!!(prep.steps.study||(prep.steps.slices&&!prep.steps.slices.skippedAll));
  const revision=studyTouched?nextRev:prep.currentRevision;
  return {ok:missing.length===0,missing,report:{counts,revision,skipped,studyTouched,anki:prep.steps.anki?{action:prep.steps.anki.action,downgrade:!!prep.steps.anki.downgrade}:null}};
}

export { bsVerifyResult };
