import { BS_SLICE_MODULES, bsSanitizeState, bsRelationIssues, bsValidateSliceValue, bsSliceCountOf, bsSliceExport, bsApplySlice } from './slices.js';
import { bsStatusFor, bsGate, bsCheckIntegrity, validBackupDay } from './policy.js';
import { validateData } from '../../web/js/core/validate.js';
import { backupInflate, backupDeflate } from './codec.js';
import { bsIsObj, bsMergeState, bsChoiceResolved, bsClone, bsEq, bsMergeValue, bsPreviewStats } from './merge.js';
import { verifyImage, quota } from '../attachments.js';
import { summaryOf } from '../archive.js';
import { backupAnkiSummary } from './export.js';
import { validAnki } from '../../anki.js';
import { bsWereadValidate, bsWereadCount, bsBinding } from './reading.js';
import { wrAccount } from '../../weread.js';

/* ========== 恢复校验与预处理 ========== */
async function bsPrepareRestore(db,user,body,mode,action,env){
  const out={mode,steps:{},skipped:{}};
  const row=await db.prepare('SELECT revision,payload,updated_at FROM study_records WHERE account=?').bind(user).first();
  out.currentRow=row||null;
  out.currentRevision=row?Number(row.revision):0;
  const now=Date.now();
  const legacyDefault=!body.backupStatus||typeof body.backupStatus!=='object';
  if(body.modules.includes('study')&&body.modules.some(m=>BS_SLICE_MODULES.has(m)))return {error:'module_overlap',status:400,message:'study 模块已包含全部学习数据，不能与子模块同时恢复'};
  // 先对所有所选模块统一做状态/完整性门槛检查：任一模块不完整、不合法即整单拒绝，不进入任何合并或写入。
  for(const m of body.modules){
    const st=bsStatusFor(m,body.backupStatus,legacyDefault);
    if(m==='anki'&&st.status==='partial')return {error:'module_incomplete',module:m,moduleStatus:'partial',status:409};
    const gate=bsGate(m,st,mode,body);
    if(gate)return gate;
  }

  if(body.modules.includes('study')){
    const st=bsStatusFor('study',body.backupStatus,legacyDefault);
    const gate=bsGate('study',st,mode,body);
    if(gate&&action==='restore')return gate;
    if(gate&&gate.error==='module_incomplete')return gate;
    const data=body.data.study;
    const backupState=data&&(data.state||data);
    if(!backupState||typeof backupState!=='object'||backupState.schema!==2)return {error:'study_format',status:400};
    try{validateData(JSON.parse(JSON.stringify(backupState)),{duplicates:0});}catch{return {error:'study_invalid',status:400};}
    const integ=await bsCheckIntegrity('study',st,1,backupState);
    if(integ)return integ;
    if(st.status==='empty')return {error:'module_integrity',module:'study',reason:'status_data_mismatch',status:409};
    let finalState,mergeStats=null,conflicts=[];
    if(mode==='merge'){
      const currentState=row?await backupInflate(row.payload):null;
      if(body.baselineState!==undefined&&body.baselineState!==null&&!bsIsObj(body.baselineState))return {error:'baseline_format',status:400};
      const merged=bsMergeState(currentState,backupState,body.baselineState||null,now,{conflictChoices:body.conflictChoices||{}});
      conflicts=merged.conflicts;mergeStats=merged.stats;finalState=merged.state;
      if(conflicts.length&&action==='restore'){
        const choices=body.conflictChoices||{};
        const pending=conflicts.filter(c=>!bsChoiceResolved(choices[c.path]));
        if(pending.length)return {error:'conflicts_require_resolution',status:409,conflicts:pending.slice(0,100),totalConflicts:pending.length,message:'存在需要人工选择的字段冲突'};
      }
      if(mergeStats.addedRecords>0&&action==='restore'&&body.allowAdditions!==true){
        return {error:'additions_require_confirmation',status:409,addedRecords:mergeStats.addedRecords,added:mergeStats.added,message:'备份包含当前不存在的记录，请确认补充'};
      }
    }else{
      finalState=bsClone(backupState);
    }
    finalState=bsSanitizeState(finalState);
    try{validateData(JSON.parse(JSON.stringify(finalState)),{duplicates:0});}catch{return {error:'study_merge_invalid',status:400};}
    const payload=await backupDeflate(finalState);
    if(payload.byteLength>1_800_000)return {error:'study_size',status:413};
    out.steps.study={kind:mode,state:finalState,payload,mergeStats,conflicts};
  }

  if(body.modules.includes('attachments')){
    const rows=body.data.attachments,st=bsStatusFor('attachments',body.backupStatus,legacyDefault);
    if(!Array.isArray(rows)||!rows.length||st.status!=='complete')return {error:'image_format',status:400};
    const integ=await bsCheckIntegrity('attachments',st,rows.length,rows.map(({id,mime,size,sha256,created_at})=>({id,mime,size,sha256,created_at})));
    if(integ)return integ;
    const sizes=new Map((await db.prepare('SELECT id,size FROM study_attachments WHERE account=?').bind(user).all()).results.map(x=>[x.id,x.size]));
    out.steps.attachments=[];
    for(const item of rows){
      const bytes=await verifyImage(item).catch(()=>null);
      if(!bytes)return {error:'image_invalid',status:400};
      sizes.set(item.id,item.size);
      out.steps.attachments.push({...item,bytes:bytes.buffer});
    }
    if([...sizes.values()].reduce((n,v)=>n+v,0)>quota)return {error:'image_quota',status:413};
  }
  if(body.modules.includes('archives')&&!out.steps.study)return {error:'archives_require_study',status:400};
  if(out.steps.study){
    const years=out.steps.study.state.archivedYears||{};
    const existing=await db.prepare('SELECT year,summary FROM study_archives WHERE account=?').bind(user).all();
    const local=Object.fromEntries(existing.results.map(r=>[r.year,JSON.parse(r.summary)]));
    if(body.modules.includes('archives')){
      const input=body.data.archives;
      if(!bsIsObj(input)||Object.keys(input).length>100)return {error:'archives_format',status:400};
      const st=bsStatusFor('archives',body.backupStatus,legacyDefault);
      if(st.status!=='complete'||!Object.keys(input).length)return {error:'archives_incomplete',status:409};
      const integ=await bsCheckIntegrity('archives',st,Object.keys(input).length,input);
      if(integ)return integ;
      const rows=[];
      for(const [year,data] of Object.entries(input)){
        let summary;
        try{summary=summaryOf(year,data);}catch{return {error:'archives_format',status:400};}
        if(!bsEq(summary,years[year]))return {error:'archives_index',status:409};
        if(mode==='merge'&&local[year]){
          const old=await db.prepare('SELECT payload FROM study_archives WHERE account=? AND year=?').bind(user,year).first();
          if(!bsEq(await backupInflate(old.payload),data))return {error:'archives_conflict',status:409};
        }
        const payload=await backupDeflate(data);
        if(payload.byteLength>1800000)return {error:'archives_size',status:413};
        rows.push({year,summary,payload});
      }
      if(Object.keys(years).some(y=>!input[y]&&(mode!=='merge'||!bsEq(local[y],years[y]))))return {error:'archives_missing',status:409};
      out.steps.archives=rows;
    }else if(!bsEq(local,years))return {error:'archives_required',status:409};
  }

  if(body.modules.includes('health')){
    const rows=body.data.health;
    const st=bsStatusFor('health',body.backupStatus,legacyDefault);
    const gate=bsGate('health',st,mode,body);
    if(gate)return gate;
    if(!Array.isArray(rows)||rows.length>4000||!rows.every(validBackupDay))return {error:'health_format',status:400};
    const integ=await bsCheckIntegrity('health',st,rows.length,rows);
    if(integ)return integ;
    if(st.status==='empty'&&rows.length>0)return {error:'module_integrity',module:'health',reason:'status_data_mismatch',status:409};
    if(st.status==='complete'&&rows.length===0)return {error:'module_integrity',module:'health',reason:'status_data_mismatch',status:409};
    if(rows.length===0&&body.confirmEmpty!==true)return {error:'empty_requires_confirmation',module:'health',status:409};
    const cur=await db.prepare('SELECT COUNT(*) AS n FROM health_days WHERE account=?').bind(user).first();
    out.steps.health={rows,status:st.status,currentCount:Number(cur&&cur.n)||0};
    out.steps.health.rowsCount=rows.length;
  }

  if(body.modules.includes('anki')){
    const anki=body.data.anki;
    const st=bsStatusFor('anki',body.backupStatus,legacyDefault);
    if(st.status==='partial')return {error:'module_incomplete',module:'anki',moduleStatus:'partial',status:409};
    const gate=bsGate('anki',st,mode,body);
    if(gate)return gate;
    const curRow=await db.prepare('SELECT collected,payload FROM anki_stats WHERE account=?').bind(user).first();
    const current=curRow?{collected:curRow.collected,payload:JSON.parse(curRow.payload)}:null;
    if(anki===null||anki===undefined){
      const integ0=await bsCheckIntegrity('anki',st,0,null);
      if(integ0)return integ0;
      if(st.status==='complete')return {error:'module_integrity',module:'anki',reason:'status_data_mismatch',status:409};
      if(body.confirmEmpty!==true)return {error:'empty_requires_confirmation',module:'anki',status:409};
      out.steps.anki={action:'skip',current,currentSummary:backupAnkiSummary(current&&current.payload),backupSummary:null,status:st.status,downgrade:false};
    }else{
      if(!anki||typeof anki!=='object'||Array.isArray(anki))return {error:'anki_format',status:400};
      const outer=anki.collected,inner=anki.payload&&anki.payload.collected;
      const validTs=n=>Number.isSafeInteger(n)&&n>=0&&n<=now+600000;
      if(!validTs(outer)||!validTs(inner))return {error:'anki_timestamp_invalid',status:400};
      if(outer!==inner)return {error:'anki_timestamp_mismatch',status:400,outer,inner};
      if(!validAnki(anki.payload))return {error:'anki_format',status:400};
      const integ=await bsCheckIntegrity('anki',st,1,anki.payload);
      if(integ)return integ;
      if(st.status==='empty')return {error:'module_integrity',module:'anki',reason:'status_data_mismatch',status:409};
      const collected=outer;
      const rawAnki=JSON.stringify(anki.payload);
      if(new TextEncoder().encode(rawAnki).length>1_800_000)return {error:'anki_size',status:413};
      const backupSummary=backupAnkiSummary(anki.payload),currentSummary=backupAnkiSummary(current&&current.payload);
      if(mode==='overwrite'){
        const downgrade=!!(current&&(Number(collected)<Number(current.collected)||(currentSummary&&backupSummary&&(backupSummary.cards<currentSummary.cards||backupSummary.answers<currentSummary.answers||backupSummary.ms<currentSummary.ms))));
        if(downgrade&&action==='restore'&&body.confirmDowngrade!==true)return {error:'downgrade_requires_confirmation',status:409,module:'anki',currentSummary,backupSummary,downgrade:true};
        out.steps.anki={action:'replace',collected,rawAnki,current,currentSummary,backupSummary,downgrade,status:st.status};
      }else{
        let act='insert';
        if(!current){act='insert';}
        else if(Number(collected)>Number(current.collected)){act='update';}
        else if(Number(collected)<Number(current.collected)){act='skip';out.skipped.anki='current_newer';}
        else if(bsEq(anki.payload,current.payload)){act='skip';out.skipped.anki='unchanged';}
        else{
          const choice=body.ankiChoice;
          if(choice==='current'){act='skip';out.skipped.anki='conflict_keep_current';}
          else if(choice==='backup'){act='update_equal_choice';}
          else if(action==='preview'){act='conflict';}
          else return {error:'anki_conflict',status:409,module:'anki',currentSummary,backupSummary,message:'同一时间戳的 Anki 快照内容不同，请选择保留当前或使用备份'};
        }
        out.steps.anki={action:act,collected,rawAnki,current,currentSummary,backupSummary,status:st.status,downgrade:false};
      }
    }
  }

  const sliceMods=body.modules.filter(m=>BS_SLICE_MODULES.has(m));
  if(sliceMods.length){
    const curState=row?await backupInflate(row.payload):null;
    if(!curState||typeof curState!=='object'||curState.schema!==2)return {error:'study_missing',module:sliceMods[0],status:409};
    const baseline=body.baselineState&&typeof body.baselineState==='object'&&!Array.isArray(body.baselineState)?body.baselineState:null;
    const nextState=bsClone(curState);
    const beforeIssues=bsRelationIssues(curState);
    const ctx={addedRecords:0,updatedRecords:0,resolvedConflicts:0,conflicts:[],added:[]};
    const choiceOpts={conflictChoices:body.conflictChoices||{}};
    const keyNames={courses:'courses',examPlan:'examLogs',focus:'focusSessions',algo:'algo',mistakes:'mistakes',review:'review',planner:'studyPlan',settings:'settings'};
    const applied=[];
    for(const m of sliceMods){
      const st=bsStatusFor(m,body.backupStatus,legacyDefault);
      const gate=bsGate(m,st,mode,body);
      if(gate&&gate.error==='module_incomplete')return gate;
      if(gate&&gate.error==='partial_overwrite_forbidden')return gate;
      if(gate&&action==='restore')return gate;
      const val=body.data[m];
      if(val===null||val===undefined){
        if(st.status==='complete'||st.status==='empty')return {error:'module_integrity',module:m,reason:'status_data_mismatch',status:409};
        if(body.confirmEmpty!==true)return {error:'empty_requires_confirmation',module:m,status:409};
        continue;
      }
      const bad=bsValidateSliceValue(m,val);
      if(bad)return bad;
      const count=bsSliceCountOf(m,val);
      const integ=await bsCheckIntegrity(m,st,count,val);
      if(integ)return integ;
      if(st.status==='empty'){
        // 空切片：数据必须确实为 0 条；合并恢复不产生任何补充，覆盖恢复在显式确认后清空该子模块。
        if(count!==0)return {error:'module_integrity',module:m,reason:'status_data_mismatch',status:409};
        if(mode!=='overwrite')continue;
      }
      const curSlice=bsSliceExport(curState,m).value;
      const baseSlice=baseline?bsSliceExport(baseline,m).value:undefined;
      let merged;
      if(mode==='overwrite')merged=bsClone(val);
      else merged=bsMergeValue(curSlice,val,baseSlice,m,keyNames[m],ctx,choiceOpts);
      if(m==='review'){
        // 关联 ID 检查：FSRS 卡片必须指向当前状态中真实存在的题目或错题。
        const probIds=new Set((nextState.algo?.problems||[]).map(p=>p&&p.id).filter(Boolean));
        const mistakeIds=new Set((nextState.mistakes||[]).map(x=>x&&x.id).filter(Boolean));
        const badCard=(merged.cards||[]).find(c=>c.kind==='problem'?!probIds.has(c.id):!mistakeIds.has(c.id));
        if(badCard)return {error:'module_relation',module:'review',reason:'card_target_missing:'+badCard.kind+':'+badCard.id,status:400};
      }
      bsApplySlice(nextState,m,merged,ctx);
      applied.push(m);
    }
    if(applied.length){
      try{validateData(JSON.parse(JSON.stringify(nextState)));}catch{return {error:'module_relation',module:applied[0],reason:'invalid_state',status:400};}
      const afterIssues=bsRelationIssues(nextState);
      const addedIssues=[...afterIssues].filter(x=>!beforeIssues.has(x));
      if(addedIssues.length)return {error:'module_relation',module:applied[0],reason:addedIssues[0],status:400};
      if(ctx.conflicts.length&&action==='restore'){
        const choices=body.conflictChoices||{};
        const pending=ctx.conflicts.filter(c=>!bsChoiceResolved(choices[c.path]));
        if(pending.length)return {error:'conflicts_require_resolution',status:409,conflicts:pending.slice(0,100),totalConflicts:pending.length,message:'存在需要人工选择的字段冲突'};
      }
      if(ctx.addedRecords>0&&action==='restore'&&body.allowAdditions!==true)return {error:'additions_require_confirmation',status:409,addedRecords:ctx.addedRecords,added:ctx.added.slice(0,80),message:'备份包含当前不存在的记录，请确认补充'};
      const payload=await backupDeflate(nextState);
      if(payload.byteLength>1_800_000)return {error:'study_size',status:413};
      out.steps.slices={modules:applied,state:nextState,payload,mergeStats:bsPreviewStats(ctx),conflicts:ctx.conflicts};
    }else{
      out.steps.slices={modules:[],state:curState,payload:null,mergeStats:bsPreviewStats(ctx),conflicts:ctx.conflicts,skippedAll:true};
    }
  }

  if(body.modules.includes('history')){
    const hist=body.data.history;
    const st=bsStatusFor('history',body.backupStatus,legacyDefault);
    const gate=bsGate('history',st,mode,body);
    if(gate&&gate.error==='module_incomplete')return gate;
    if(gate&&gate.error==='partial_overwrite_forbidden')return gate;
    if(gate&&action==='restore')return gate;
    if(hist===null||hist===undefined){
      if(st.status==='complete'||st.status==='empty')return {error:'module_integrity',module:'history',reason:'status_data_mismatch',status:409};
      if(body.confirmEmpty!==true)return {error:'empty_requires_confirmation',module:'history',status:409};
      out.steps.history={rows:[],skipped:0,status:st.status,total:0};
    }else{
      if(!Array.isArray(hist)||hist.length>30)return {error:'history_format',status:400};
      const integ=await bsCheckIntegrity('history',st,hist.length,hist);
      if(integ)return integ;
      if(st.status==='empty')return {error:'module_integrity',module:'history',reason:'status_data_mismatch',status:409};
      const existingHist=await db.prepare('SELECT revision FROM study_history WHERE account=?').bind(user).all();
      const haveHist=new Set((existingHist.results||[]).map(r=>Number(r.revision)));
      const rows=[],seen=new Set();let skipped=0;
      for(const item of hist){
        if(!item||typeof item!=='object'||Array.isArray(item)||!Number.isSafeInteger(item.revision)||item.revision<=0||!Number.isSafeInteger(item.updatedAt)||item.updatedAt<0||!item.state||typeof item.state!=='object'||item.state.schema!==2)return {error:'history_format',status:400};
        if(seen.has(item.revision))return {error:'history_format',status:400};
        seen.add(item.revision);
        try{validateData(JSON.parse(JSON.stringify(item.state)),{duplicates:0});}catch{return {error:'history_format',status:400};}
        if(item.revision>=out.currentRevision||haveHist.has(item.revision)){skipped++;continue;}
        const payload=await backupDeflate(item.state);
        if(payload.byteLength>1_800_000)return {error:'history_size',status:413};
        rows.push({revision:item.revision,updatedAt:item.updatedAt,state:item.state,payload});
      }
      out.steps.history={rows,skipped,status:st.status,total:hist.length};
    }
  }

  if(body.modules.includes('weread')){
    const st=bsStatusFor('weread',body.backupStatus,legacyDefault);
    const gate=bsGate('weread',st,mode,body);
    if(gate&&gate.error==='module_incomplete')return gate;
    if(gate&&gate.error==='partial_overwrite_forbidden')return gate;
    if(gate&&action==='restore')return gate;
    const wr=body.data.weread;
    if(wr===null||wr===undefined||(typeof wr==='object'&&wr.connected===false)){
      if(st.status==='complete'||st.status==='empty')return {error:'module_integrity',module:'weread',reason:'status_data_mismatch',status:409};
      if(body.confirmEmpty!==true)return {error:'empty_requires_confirmation',module:'weread',status:409};
      out.steps.weread={action:'skip',count:0,status:st.status};
    }else{
      const bad=bsWereadValidate(wr);
      if(bad)return {error:bad,module:'weread',status:400};
      const count=bsWereadCount(wr);
      const integ=await bsCheckIntegrity('weread',st,count,wr);
      if(integ)return integ;
      if(st.status==='empty')return {error:'module_integrity',module:'weread',reason:'status_data_mismatch',status:409};
      const conn=await wrAccount(env,user);
      if(!conn)return {error:'weread_not_connected',module:'weread',status:409,message:'微信读书未连接：备份不包含 API Key，恢复缓存前请先在本站重新连接同一账号授权'};
      if(!wr.binding||wr.binding!==await bsBinding(user,conn.api_key,wr)){
        return {status:409,error:'weread_binding',message:'无法确认备份与当前微信读书授权一致。请取消勾选微信读书，使用离线归档。'};
      }
      const shelfApply=wr.shelf!==undefined&&wr.shelf!==null&&(mode==='overwrite'||Number(wr.refreshedAt||0)>=Number(conn.refreshed_at||0));
      out.steps.weread={action:mode==='overwrite'?'replace':'merge',value:wr,conn,count,status:st.status,shelfApply};
    }
  }

  if(action==='preview'){
    return {ok:true,mode,currentRevision:out.currentRevision,
      study:out.steps.study?{mergeStats:out.steps.study.mergeStats,conflicts:out.steps.study.conflicts,totalConflicts:out.steps.study.conflicts.length}:null,
      slices:out.steps.slices?{modules:out.steps.slices.modules,mergeStats:out.steps.slices.mergeStats,conflicts:out.steps.slices.conflicts,totalConflicts:out.steps.slices.conflicts.length}:null,
      attachments:out.steps.attachments?.length,
      archives:out.steps.archives?.map(r=>({year:r.year,summary:r.summary})),
      history:out.steps.history?{total:out.steps.history.total,restorable:out.steps.history.rows.length,skipped:out.steps.history.skipped,status:out.steps.history.status}:null,
      weread:out.steps.weread?{action:out.steps.weread.action,count:out.steps.weread.count||0,shelfApply:!!out.steps.weread.shelfApply}:null,
      health:out.steps.health?{currentCount:out.steps.health.currentCount,backupCount:out.steps.health.rows.length,status:out.steps.health.status,overwriteDeletes:mode==='overwrite'}:null,
      anki:out.steps.anki?{action:out.steps.anki.action,currentSummary:out.steps.anki.currentSummary,backupSummary:out.steps.anki.backupSummary,downgrade:!!out.steps.anki.downgrade,status:out.steps.anki.status}:null,
      skipped:out.skipped};
  }
  out.now=now;
  return out;
}

export { bsPrepareRestore };
