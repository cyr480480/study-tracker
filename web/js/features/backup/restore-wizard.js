import { safetyDbName } from '../../core/account-scope.js';
import { currentAccount, enc, accountHeaders } from './codec.js';
import { sha256Hex } from '../../core/backup/full.js';
import { openSafetyDb, statusText, fetchCloudBackup, cloudModuleFailures, createBackupZip, storeSafetySnapshot, verifySafetySnapshot, makeRequestId } from './export.js';
import { parseAndVerifyBackup, moduleRows, moduleDetail, SLICE_KEYS, parseManualValue } from './preview.js';
import { toast, esc, todayStr } from '../../core/util.js';
import { openModal, closeModal } from '../../ui/modal.js';
import { readRaw } from '../../core/storage-engine.js';
import { download } from '../backup.js';
import { syncNow, localSyncInfo } from '../sync.js';
import { studyRestoreGuard, canApplyRemoteStudy } from '../../core/backup/local-guard.js';
import { state, save, normalize } from '../../core/store.js';
import { render } from '../../ui/shell.js';

const jobKey=()=>safetyDbName(currentAccount())+'/lastRestore';
async function postRestore(action,body,progress){
  const raw=JSON.stringify(body);let data=enc.encode(raw);
  const headers=accountHeaders({'Content-Type':'application/json'});
  const url='/api/backup/'+action;
  if(data.length<=1048576)return fetch(url,{method:'POST',headers,body:raw});
  if(data.length>48*1024*1024)throw new Error('本次恢复超过 48 MiB，请分模块恢复。');
  // 只将可复用的恢复内容分块，任务号和本次确认凭据随最终提交发送。
  if(action==='restore'){
    const {requestId,previewId,safetySnapshot,...payload}=body;
    headers['X-Restore-Context']=encodeURIComponent(JSON.stringify({requestId,previewId,safetySnapshot}));
    data=enc.encode(JSON.stringify(payload));
  }
  const id=await sha256Hex(data),path='/api/backup/parts?id='+id;
  const step=524288,parts=Math.ceil(data.length/step);
  const ctrl=new AbortController();
  const stop=document.createElement('button'),label=document.createElement('span');
  stop.type='button';stop.className='btn sm';stop.textContent='暂停上传';
  stop.onclick=()=>ctrl.abort();
  progress.replaceChildren(label,stop);
  const opts={headers:accountHeaders(),signal:ctrl.signal};
  try{
    const info=await fetch(path,opts);
    if(!info.ok)throw new Error('无法查询上传进度');
    const done=new Set((await info.json()).parts);
    for(let i=0;i<parts;i++){
      if(done.has(i))continue;
      if(!stop.isConnected)ctrl.abort();
      label.textContent='上传恢复数据 '+(i+1)+' / '+parts+' ';
      const part=data.subarray(i*step,(i+1)*step);
      const res=await fetch(path+'&part='+i,{method:'PUT',signal:ctrl.signal,body:part,headers:accountHeaders({'X-Part-SHA256':await sha256Hex(part)})});
      if(!res.ok)throw new Error('分块上传失败，请在一小时内重试');
    }
    if(!stop.isConnected||ctrl.signal.aborted)throw new Error('已取消');
  }catch(e){
    if(ctrl.signal.aborted)throw new Error('已暂停上传，一小时内重新选择同一备份可续传。');
    throw e;
  }finally{stop.remove();}
  label.textContent='上传完成，正在校验…';
  const response=await fetch(url+'?upload='+id+'&bytes='+data.length,{method:'POST',headers});
  if(response.ok)fetch(path,{method:'DELETE',headers:accountHeaders()}).catch(()=>{});
  return response;
}
async function restoreHistory(el){
  const id=localStorage.getItem(jobKey());
  if(id){
    const p=document.createElement('p');el.append(p);
    try{
      const r=await fetch('/api/backup/status?id='+encodeURIComponent(id),{headers:accountHeaders()});
      const j=await r.json();
      p.textContent='上次恢复 '+id+' · '+({verified:'已校验完成',running:'正在执行',committing:'已提交，待校验',failed:'失败',expired:'已超时，请核对数据',needs_recovery:'需要检查恢复点'}[j.status]||'结果未知，请核对云端记录');
    }catch{p.textContent='上次恢复结果查询失败';}
  }
  const db=await openSafetyDb();
  try{
    const tx=db.transaction('snapshots','readonly'),store=tx.objectStore('snapshots');
    const keys=await new Promise((ok,fail)=>{const q=store.getAllKeys();q.onsuccess=()=>ok(q.result);q.onerror=()=>fail(q.error);});
    if(!keys.length)return;
    const select=document.createElement('select');
    select.setAttribute('aria-label','恢复前安全快照');
    for(const key of keys.reverse())select.add(new Option(key,key));
    const use=document.createElement('button');use.className='btn';use.textContent='从安全快照恢复…';
    el.append(select,use);
    use.onclick=async()=>{
      const d=await openSafetyDb();
      try{
        const row=await new Promise((ok,fail)=>{const q=d.transaction('snapshots').objectStore('snapshots').get(select.value);q.onsuccess=()=>ok(q.result);q.onerror=()=>fail(q.error);});
        if(!row||row.account!==currentAccount()||await sha256Hex(row.bytes)!==row.sha256)throw new Error('安全快照校验失败');
        showRestorePreview(await parseAndVerifyBackup(row.bytes),row.id);
      }catch(e){toast(e.message,'err');}finally{d.close();}
    };
  }finally{db.close();}
}
function fileInputModal(error=''){
  openModal({title:'从完整 ZIP 恢复',body:`<div class="form-grid">
    <p class="help">选择「学习打卡完整备份-*.zip」或部分备份。先校验 ZIP 中央目录、路径、大小与 SHA-256，再由云端生成字段级合并预览；恢复前必须成功保存可验证的本机安全快照。</p>
    ${error?'<p class="wr-error-line" role="alert">无法恢复：'+esc(error)+'</p>':''}
    <label class="btn primary file-btn" style="justify-content:center">选择备份文件<input id="fullRestoreFile" type="file" accept=".zip,application/zip" hidden></label>
  </div>`,foot:'<button class="btn" data-act="close-modal">取消</button>'});
  const input=document.getElementById('fullRestoreFile');
  const history=document.createElement('div');input.parentNode.after(history);
  restoreHistory(history).catch(()=>{history.append('本机快照暂不可用');});
  if(input)input.onchange=async()=>{
    const file=input.files&&input.files[0];if(!file)return;
    if(file.size>80_000_000){toast('备份文件超过 80MB，已拒绝','err');return;}
    try{
      const parsed=await parseAndVerifyBackup(new Uint8Array(await file.arrayBuffer()));
      showRestorePreview(parsed,file.name);
    }catch(e){fileInputModal(e.message);toast('无法恢复：'+e.message,'err');}
  };
}
function openBackupRestore(){fileInputModal('');}
function showRestorePreview(parsed,name){
  const rows=moduleRows(parsed);
  let currentPreview=null,restoreRequestId=null;
  // V18.2：记录本机数据快照，用于检测预览后是否有其他标签页/本机未同步修改。
  const previewLocalRaw=readRaw();
  const isDisallowed=st=>['failed','missing','corrupted','unsupported','unknown'].includes(st);
  const wereadCan=!!parsed.weread?.connected&&['complete','partial','legacy'].includes(rows.find(r=>r[0]==='weread')?.[2]?.status||'');
  const defaultChecked=(k,st,kind)=>{
    if(isDisallowed(st.status))return false;
    if(k==='study')return true;
    if(kind==='slice')return false;
    if(k==='weread')return false;
    if(st.status==='complete')return true;
    if(st.status==='legacy'&&(k==='health'||k==='anki'||k==='history'))return false;
    return false;
  };
  const moduleHtml=rows.map(([k,label,st,kind])=>{
    const dis=isDisallowed(st.status)||(k==='weread'&&!wereadCan);
    const checked=defaultChecked(k,st,kind);
    const detail=moduleDetail(k,parsed);
    const extra=dis?'（不可恢复）':st.status==='partial'?'（仅允许合并补充）':st.status==='legacy'?'（旧版兼容，仅安全合并）':k==='weread'&&!wereadCan?'（仅归档，无缓存可恢复）':'';
    return `<label class="anki-opt"><input type="checkbox" data-restore-module="${k}" data-restore-kind="${kind}" ${checked?'checked':''} ${dis?'disabled':''} data-status="${esc(st.status)}"><span>${esc(label)} · ${esc(statusText(st))} · ${esc(detail)}${extra}</span></label>`;
  }).join('');
  openModal({title:'恢复预览与确认',body:`<div class="form-grid">
    <div class="kv"><span>备份文件</span><b>${esc(name)}</b></div>
    <div class="kv"><span>备份时间</span><b>${esc(parsed.manifest.createdAt||'未知')}</b></div>
    <div class="kv"><span>完整性</span><b>SHA-256 全部通过（${Object.keys(parsed.checks.files).length} 个文件）</b></div>
    <div class="kv"><span>版本</span><b>${esc(parsed.manifest.version)}</b></div>
    <div class="kv"><span>备份状态</span><b>${parsed.modulesMeta?.complete===false?'部分备份（存在缺失模块）':'完整'}</b></div>
    ${parsed.modulesMeta?.legacyFallback?'<p class="wr-error-line" role="alert">检测到旧版无模块清单备份：按兼容模式只允许安全合并恢复，默认不选子模块与历史版本。</p>':''}
    ${parsed.weread?.connected?'<details><summary>离线查看微信读书归档（不写入在线书架）</summary><button class="btn" id="wrArchiveSave">导出离线 JSON</button><pre id="wrArchiveView" style="white-space:pre-wrap;overflow-wrap:anywhere;max-height:300px;overflow:auto"></pre></details>':''}
    ${moduleHtml}
    <p class="help">学习记录（study）与子模块（课程/考研/专注/算法/错题/FSRS/计划/设置）互斥：整库恢复会自动覆盖全部子模块，逐子模块恢复请先取消学习记录。</p>
    ${parsed.modulesMeta?.modules?.weread?`<p class="help">微信读书缓存：${esc(statusText(parsed.modulesMeta.modules.weread))} · 仅恢复书架/进度/笔记/分块缓存，不包含也不恢复旧 API Key 或授权凭证，需当前账号已重新连接授权。</p>`:''}
    <label class="anki-opt"><input type="checkbox" id="restoreOverwrite"><span>覆盖云端对应模块（默认关闭=安全合并；覆盖需额外确认并显示差异）</span></label>
    <label class="anki-opt"><input type="checkbox" id="restoreConfirmEmpty"><span>我确认允许恢复空模块（仅当所选模块为空时需要）</span></label>
    <div id="restorePreviewArea" class="restore-preview-area"><p class="help">正在读取云端当前版本并生成合并预览…</p></div>
    <div id="restoreProgress" class="help" role="status"></div>
  </div>`,foot:'<button class="btn" data-act="close-modal">取消</button><button class="btn primary" id="restoreConfirm" disabled>确认恢复</button>'});
  const archive=document.getElementById('wrArchiveView');
  if(archive){
    const content=JSON.stringify(parsed.weread,null,2);
    archive.parentNode.ontoggle=()=>{archive.textContent=archive.parentNode.open?content:'';};
    document.getElementById('wrArchiveSave').onclick=()=>download('微信读书离线归档.json',content,'application/json');
  }
  const confirmBtn=document.getElementById('restoreConfirm');
  const area=document.getElementById('restorePreviewArea');
  const progress=document.getElementById('restoreProgress');
  const picked=()=>[...document.querySelectorAll('[data-restore-module]:checked')].map(x=>x.dataset.restoreModule);
  const overwrite=()=>!!document.getElementById('restoreOverwrite')?.checked;
  function buildCloudData(sel){
    const data={};
    if(sel.includes('study'))data.study={state:parsed.study};
    if(sel.includes('health'))data.health=parsed.health||[];
    if(sel.includes('anki'))data.anki=parsed.anki||null;
    if(sel.includes('attachments'))data.attachments=parsed.attachments;
    if(sel.includes('archives'))data.archives=parsed.archives;
    if(sel.includes('history'))data.history=parsed.history||[];
    if(sel.includes('weread'))data.weread=parsed.weread;
    const sliceData={courses:parsed.courses,examPlan:parsed.examPlan,focus:parsed.focus,algo:parsed.algo,mistakes:parsed.mistakes?.items||[],review:parsed.review,planner:parsed.planner,settings:parsed.settings};
    for(const k of SLICE_KEYS)if(sel.includes(k))data[k]=sliceData[k];
    return data;
  }
  function previewPayload(){
    const ac=currentAccount();
    const ow=overwrite();
    return {modules:picked(),mode:ow?'overwrite':'merge',data:buildCloudData(picked()),backupStatus:parsed.modulesMeta?.modules||{},baselineState:parsed.cloudStudy?.state||null,confirmLegacy:ow,...(ac?{account:ac}:{})};
  }
  let previewSequence=0;
  async function refreshPreview(){
    const seq=++previewSequence;
    const sel=picked();
    currentPreview=null;confirmBtn.disabled=true;
    if(!sel.length){area.innerHTML='<p class="wr-error-line" role="alert">请至少选择一个恢复模块。</p>';return;}
    area.innerHTML='<p class="help">正在读取云端当前版本并生成合并预览…</p>';
    try{
      const res=await postRestore('preview',previewPayload(),area);
      const body=await res.json().catch(()=>({}));
      if(!res.ok)throw new Error(({empty_requires_confirmation:'所选模块为空，请勾选“允许恢复空模块”后重新预览。',partial_overwrite_forbidden:'部分备份不能覆盖恢复，请关闭覆盖或仅合并。',module_incomplete:'所选模块备份不完整或读取失败，无法恢复。',downgrade_requires_confirmation:'覆盖恢复会降低 Anki 快照，需要确认。',legacy_overwrite_forbidden:'旧版无清单备份默认禁止覆盖，请使用安全合并。',module_integrity:'备份模块完整性校验失败（数量或摘要不符），已拒绝恢复。',anki_timestamp_invalid:'Anki 快照时间戳非法，已拒绝。',anki_timestamp_mismatch:'Anki 外层与内层时间戳不一致，已拒绝。',preview_stale:'预览已过期或选择已变化，正在重新生成预览。',preview_expired:'预览已过期，正在重新生成。',preview_invalid:'预览已失效，正在重新生成。',preview_account_mismatch:'账号已切换，旧预览已失效，请重新登录并预览。'}[body.error])||body.message||body.error||('HTTP '+res.status));
      if(seq!==previewSequence)return;
      currentPreview=body;
      area.innerHTML=renderPreviewHtml(body,parsed,sel,overwrite());
      const conflicts=[...area.querySelectorAll('.restore-conflict-row')];
      if(conflicts.length>40){
        const nav=document.createElement('div');
        conflicts[0].before(nav);
        const draw=i=>{
          conflicts.forEach((el,j)=>{el.style.display=Math.floor(j/40)===i?'':'none';});
          nav.innerHTML='<button type="button" class="btn">上一页</button> '+(i+1)+' / '+Math.ceil(conflicts.length/40)+' <button type="button" class="btn">下一页</button>';
          nav.firstChild.disabled=i===0;nav.lastChild.disabled=(i+1)*40>=conflicts.length;
          nav.firstChild.onclick=()=>draw(i-1);nav.lastChild.onclick=()=>draw(i+1);
        };
        draw(0);
      }
      confirmBtn.disabled=false;
    }catch(e){if(seq!==previewSequence)return;area.innerHTML='<p class="wr-error-line" role="alert">'+esc(e.message)+'</p>';}
  }
  function renderPreviewHtml(body,parsedData,sel,ow){
    const out=[];
    out.push(`<div class="kv"><span>当前云端版本</span><b>revision ${esc(body.currentRevision)}</b></div>`);
    if(sel.includes('study')&&body.study){
      const m=body.study.mergeStats||{addedRecords:0,updatedRecords:0,resolvedConflicts:0,conflictCount:0};
      out.push(`<div class="kv"><span>学习记录合并</span><b>${ow?'覆盖替换（字段级差异见下）':`补充 ${m.addedRecords} 条 · 更新 ${m.updatedRecords} 条 · 冲突 ${body.study.totalConflicts||0} 处`}</b></div>`);
      if(m.added&&m.added.length){
        out.push('<details class="study-detail" open><summary>备份独有、将补充的记录（'+esc(m.addedRecords)+'）</summary><div class="restore-conflicts">'+m.added.map(x=>`<div><b>${esc(x.title||'')}</b> <small>${esc(x.path)}</small></div>`).join('')+'</div></details>');
      }
    }
    if(sel.includes('slices')||sel.some(k=>SLICE_KEYS.includes(k))){
      if(body.slices){
        const sm=body.slices.mergeStats||{addedRecords:0,updatedRecords:0,resolvedConflicts:0,conflictCount:0};
        out.push(`<div class="kv"><span>子模块合并</span><b>${ow?'覆盖替换所选子模块':`模块 ${esc((body.slices.modules||[]).join('、')||'无变更')} · 补充 ${sm.addedRecords} 条 · 更新 ${sm.updatedRecords} 条 · 冲突 ${body.slices.totalConflicts||0} 处`}</b></div>`);
        if(sm.added&&sm.added.length)out.push('<details class="study-detail" open><summary>子模块补充的记录（'+esc(sm.addedRecords)+'）</summary><div class="restore-conflicts">'+sm.added.map(x=>`<div><b>${esc(x.title||'')}</b> <small>${esc(x.path)}</small></div>`).join('')+'</div></details>');
      }
    }
    const allConflicts=[...(body.study?.conflicts||[]),...(body.slices?.conflicts||[])];
    if(allConflicts.length){
      const total=(body.study?.totalConflicts||0)+(body.slices?.totalConflicts||0);
      out.push('<div class="restore-conflicts-block"><b>需要人工选择的字段冲突（共 '+Math.max(total,allConflicts.length)+' 处，四列对照：基线 / 本地当前 / 云端备份 / 手动合并）</b>');
      allConflicts.forEach((c,idx)=>{
        const show=v=>typeof v==='object'&&v!==null?JSON.stringify(v):String(v===undefined||v===null?'—':v);
        const cur=show(c.current),bak=show(c.backup),base=show(c.base);
        out.push(`<div class="restore-conflict-row restore-conflict-4col" data-conflict-row="${idx}" data-conflict-path="${esc(c.path)}">
          <div class="rc-col"><b>基线</b><code>${esc(base.slice(0,160))}</code></div>
          <label class="rc-col"><b>本地当前</b><input type="radio" name="rc-${idx}" data-conflict-idx="${idx}" value="current"> <code>${esc(cur.slice(0,160))}</code></label>
          <label class="rc-col"><b>云端备份</b><input type="radio" name="rc-${idx}" data-conflict-idx="${idx}" value="backup"> <code>${esc(bak.slice(0,160))}</code></label>
          <label class="rc-col"><b>手动合并</b><input type="radio" name="rc-${idx}" data-conflict-idx="${idx}" value="manual"> <input type="text" class="restore-manual-input" data-manual-path="${esc(c.path)}" placeholder="JSON 或文本，如 {&quot;a&quot;:1}" aria-label="${esc(c.path)} 手动合并值"></label>
        </div>`);
      });
      out.push('</div>');
    }
    if(sel.includes('health')&&body.health){
      const h=body.health;
      out.push(`<div class="kv"><span>健康日报</span><b>${ow?`覆盖：将替换当前 ${h.currentCount} 天为备份 ${h.backupCount} 天`:`合并：当前 ${h.currentCount} 天，备份 ${h.backupCount} 天（不删除当前记录，按日期保留较新）`}</b></div>`);
      if(ow&&h.currentCount>h.backupCount)out.push(`<p class="wr-error-line" role="alert">覆盖后健康记录由 ${h.currentCount} 天减少为 ${h.backupCount} 天。</p>`);
      if(h.backupCount===0)out.push('<p class="wr-error-line" role="alert">所选健康模块为空，需要勾选“允许恢复空模块”。</p>');
    }
    if(sel.includes('anki')&&body.anki){
      const a=body.anki;
      const fmt=s=>s?`${s.collected} / 卡片 ${s.cards} / 作答 ${s.answers} / 用时 ${Math.round(s.ms/1000)} 秒`:'无快照';
      out.push(`<div class="kv"><span>Anki 快照</span><b>当前：${esc(fmt(a.currentSummary))}<br>备份：${esc(fmt(a.backupSummary))}</b></div>`);
      const actLabel={insert:'当前无快照，将写入备份',update:'备份快照较新，将更新',skip:'将跳过 Anki（保留当前/内容相同）',replace:'覆盖替换当前快照',conflict:'时间戳相同但内容不同，需要选择',update_equal_choice:'使用备份同时间戳快照'}[a.action]||a.action;
      out.push(`<div class="hint">Anki 处理：${esc(actLabel)}</div>`);
      if(a.action==='conflict'){
        out.push(`<div class="restore-conflict-row"><b>Anki 同时间戳冲突</b><label><input type="radio" name="ankiChoice" value="current"> 保留当前快照</label><label><input type="radio" name="ankiChoice" value="backup"> 使用备份快照</label></div>`);
      }
      if(a.downgrade)out.push(`<p class="wr-error-line" role="alert">覆盖恢复会降低当前 Anki 快照（卡片/作答/用时或时间戳变旧）。</p><label class="anki-opt"><input type="checkbox" id="restoreConfirmDowngrade"><span>我确认覆盖并接受 Anki 快照降级</span></label>`);
      if((parsedData.anki===null||parsedData.anki===undefined)&&sel.includes('anki'))out.push('<p class="wr-error-line" role="alert">所选 Anki 模块为空，需要勾选“允许恢复空模块”。</p>');
    }
    if(sel.includes('archives')&&body.archives){
      out.push('<p>往年归档 · '+esc(body.archives.map(r=>r.year+' 年 '+r.summary.activeDays+' 天').join('、'))+'</p>');
    }
    if(sel.includes('history')&&body.history){
      const h=body.history;
      out.push(`<div class="kv"><span>历史版本</span><b>备份 ${h.total} 个版本，可补充缺失旧版本 ${h.restorable} 个，跳过已存在/较新/当前版本 ${h.skipped} 个（不改写当前学习记录版本）</b></div>`);
    }
    if(sel.includes('weread')&&body.weread){
      const w=body.weread;
      const actText={replace:'覆盖恢复缓存',merge:'合并缓存（保留本地较新记录）',skip:'无可恢复缓存'}[w.action]||w.action;
      out.push(`<div class="kv"><span>微信读书缓存</span><b>${esc(actText)} · ${w.count} 条缓存${w.shelfApply?' · 将应用备份书架':''}</b></div>`);
      out.push('<p class="help">恢复不会写入、覆盖或恢复微信读书 API Key / 授权信息，仅恢复当前已授权连接的缓存数据。</p>');
    }
    const totalAdded=(body.study?.mergeStats?.addedRecords||0)+(body.slices?.mergeStats?.addedRecords||0);
    if(totalAdded>0)out.push('<label class="anki-opt"><input type="checkbox" id="restoreAllowAdditions"><span>确认将备份独有的 '+esc(totalAdded)+' 条记录补充到当前数据（不会静默复活已删除记录）</span></label>');
    if(ow)out.push('<label class="anki-opt"><input type="checkbox" id="restoreOverwriteAck"><span>我已阅读以上覆盖差异并确认覆盖云端对应模块</span></label>');
    out.push('<p class="help">确认后将先在 IndexedDB 保存并回读校验“恢复前安全快照”，随后在云端单批事务中恢复；失败不会留下部分模块写入。微信读书 API Key 不在备份中，恢复不会恢复旧授权。</p>');
    return out.join('');
  }
  document.querySelectorAll('[data-restore-module],#restoreOverwrite,#restoreConfirmEmpty').forEach(el=>{
    el.addEventListener('change',()=>{
      if(el.dataset.restoreModule==='study'&&el.checked){document.querySelectorAll('[data-restore-kind="slice"]').forEach(x=>{x.checked=false;});}
      if(el.dataset.restoreKind==='slice'&&el.checked){const st=document.querySelector('[data-restore-module="study"]');if(st)st.checked=false;}
      restoreRequestId=null;refreshPreview();
    });
  });
  function showLocalChoice(_info,changed){
    confirmBtn.disabled=false;
    progress.innerHTML='<div class="restore-local-guard"><b>本机存在尚未同步的学习修改'+(changed?'（或预览后其他标签页又有改动）':'')+'，为保护本机数据已暂停恢复学习记录。</b>'
      +'<div class="restore-local-actions">'
      +'<button class="btn sm" id="localChoiceSync">先同步本机修改再继续</button>'
      +'<button class="btn sm" id="localChoiceKeep">保留本机修改继续（恢复后不覆盖本机）</button>'
      +'<button class="btn sm ghost" id="localChoiceExport">导出本机副本</button>'
      +'<button class="btn sm ghost" id="localChoiceCancel">取消</button>'
      +'</div></div>';
    document.getElementById('localChoiceSync').onclick=async()=>{
      progress.textContent='正在先同步本机修改…';
      try{await syncNow();}catch{/* 同步状态由其内部 UI 展示 */}
      let after;try{after=await localSyncInfo();}catch{after={pending:true,unknown:true};}
      if(after.pending||after.unknown){toast('同步未完成或仍有未同步修改，已暂停恢复学习记录','err');showLocalChoice(after,true);return;}
      runRestore('synced');
    };
    document.getElementById('localChoiceKeep').onclick=()=>runRestore('keep');
    document.getElementById('localChoiceExport').onclick=()=>{
      try{download('本机学习副本-'+todayStr()+'.json',new Blob([readRaw()||'{}'],{type:'application/json'}),'application/json');}
      catch(e){toast('导出本机副本失败：'+e.message,'err');}
    };
    document.getElementById('localChoiceCancel').onclick=()=>{progress.textContent='已取消恢复，本机与云端均未变更。';confirmBtn.disabled=false;};
  }
  async function runRestore(localChoice){
    if(!currentPreview)return;
    const sel=picked();
    const ow=overwrite();
    const choices={};
    let manualInvalid='';
    document.querySelectorAll('.restore-conflict-row[data-conflict-path]').forEach(row=>{
      const path=row.dataset.conflictPath;
      const pick=row.querySelector('input[type="radio"]:checked')?.value;
      if(!pick){manualInvalid=path;return;}
      if(pick==='manual'){
        const raw=row.querySelector('.restore-manual-input')?.value??'';
        if(!raw.trim()){manualInvalid=path;return;}
        choices[path]={manual:parseManualValue(raw)};
      }else choices[path]=pick;
    });
    if(manualInvalid){toast('请处理冲突字段「'+manualInvalid+'」的手动合并值','err');return;}
    const addedCount=(currentPreview.study?.mergeStats?.addedRecords||0)+(currentPreview.slices?.mergeStats?.addedRecords||0);
    if(addedCount>0&&!document.getElementById('restoreAllowAdditions')?.checked){toast('请先确认补充备份独有记录','err');return;}
    const statusByKey=Object.fromEntries(rows.map(r=>[r[0],r[2]?.status]));
    const anyEmpty=sel.some(k=>statusByKey[k]==='empty'||(k==='health'&&(parsed.health||[]).length===0)||(k==='anki'&&!parsed.anki));
    if(anyEmpty&&!document.getElementById('restoreConfirmEmpty')?.checked){toast('所选模块为空，请勾选允许恢复空模块','err');return;}
    const downgrade=!!currentPreview.anki?.downgrade;
    if(downgrade&&!document.getElementById('restoreConfirmDowngrade')?.checked){toast('请确认接受 Anki 快照降级','err');return;}
    if(ow&&!document.getElementById('restoreOverwriteAck')?.checked){toast('请确认已阅读覆盖差异','err');return;}
    const ankiChoice=document.querySelector('input[name="ankiChoice"]:checked')?.value||undefined;
    const needStudy=sel.includes('study')||sel.some(k=>SLICE_KEYS.includes(k));
    const initialRaw=needStudy?readRaw():null;
    // V18.2 P0-01：恢复学习记录前检查本机未同步修改与预览后变化，禁止静默丢弃本机修改。
    if(needStudy&&!localChoice){
      let info;try{info=await localSyncInfo();}catch{info={pending:true,unknown:true};}
      const rawNow=readRaw();
      const guard=studyRestoreGuard({hasStudy:true,localPending:!!(info.pending||info.unknown),localChanged:rawNow!==previewLocalRaw,forceChoice:localChoice});
      if(guard.blocked){showLocalChoice(info,rawNow!==previewLocalRaw);return;}
    }
    confirmBtn.disabled=true;
    let stalePreview=false;
    progress.textContent='正在保存并校验本机安全快照…';
    try{
      // 1) 云端当前数据必须可读取且相关模块未读取失败，确保安全快照可靠。
      const cloudNow=await fetchCloudBackup();
      const failed=cloudModuleFailures(cloudNow).filter(x=>sel.some(k=>x.startsWith(k+':')));
      if(failed.length)throw new Error('当前云端数据不完整，无法生成可靠安全快照：'+failed.join('；'));
      for(const k of sel){
        const st=cloudNow.moduleStatus?.[k]?.status;
        if(['failed','corrupted','missing','unsupported','unknown'].includes(st))throw new Error('当前云端 '+k+' 状态异常（'+st+'），无法生成安全快照');
      }
      const ac=currentAccount();
      const safety=await createBackupZip(state,cloudNow);
      const safetySha=await sha256Hex(safety.bytes);
      let safetyId;
      try{
        safetyId=await storeSafetySnapshot(safety.bytes,safetySha,ac);
        await verifySafetySnapshot(safetyId,safetySha,safety.bytes.length,ac);
      }catch(e){
        throw new Error('无法保存可验证的本机安全快照，已取消恢复：'+(e.message||e.name));
      }
      download('恢复前安全快照-'+todayStr()+'-'+safetyId.slice(-5)+'.zip',new Blob([safety.bytes],{type:'application/zip'}),'application/zip');
      progress.textContent='安全快照已保存并校验（'+safetyId+'），正在提交云端恢复…';
      // 2) 使用同一请求号重试幂等，避免响应丢失导致重复写入。
      if(!restoreRequestId)restoreRequestId=makeRequestId();
      const body={
        requestId:restoreRequestId,expectedRevision:currentPreview.currentRevision,modules:sel,
        mode:ow?'overwrite':'merge',confirm:ow?true:false,confirmEmpty:anyEmpty?true:false,confirmDowngrade:downgrade?true:false,
        conflictChoices:choices,allowAdditions:addedCount>0?true:false,
        data:buildCloudData(sel),backupStatus:parsed.modulesMeta?.modules||{},baselineState:parsed.cloudStudy?.state||null,
        safetySnapshot:safetyId,previewId:currentPreview.previewId||undefined,confirmLegacy:ow?true:false,
        ...(ac?{account:ac}:{})
      };
      if(ankiChoice)body.ankiChoice=ankiChoice;
      const rawBeforeRestore=needStudy?initialRaw:null;
      let res;
      try{
        localStorage.setItem(jobKey(),body.requestId);
        res=await postRestore('restore',body,progress);
      }catch(netErr){
        if(netErr instanceof Error&&!(netErr instanceof TypeError))throw netErr;
        throw new Error('网络异常，云端结果未知；安全快照已保存。请保持网络后重试（同一请求号不会重复写入）。');
      }
      const report=await res.json().catch(()=>({}));
      if(!res.ok){
        if(res.status>=400&&res.status<500){
          if(['revision_changed','conflicts_require_resolution','additions_require_confirmation','anki_conflict','downgrade_requires_confirmation','empty_requires_confirmation','preview_invalid','preview_expired','preview_stale','preview_account_mismatch'].includes(report.error)){restoreRequestId=null;stalePreview=true;}
          const msg=({revision_changed:'云端版本已变化，请关闭后重新选择备份预览',conflicts_require_resolution:'存在未解决冲突，请重新预览',additions_require_confirmation:'需要确认补充备份记录',anki_conflict:'Anki 快照冲突需要选择',restore_in_progress:'同一恢复请求或账号恢复锁正在执行',request_id_conflict:'该请求号已用于不同的恢复内容，请重新预览后提交',preview_stale:'预览已过期或选择已变化',preview_expired:'预览已过期',preview_invalid:'预览已失效',preview_account_mismatch:'账号已切换，旧预览已失效',module_integrity:'备份模块完整性校验失败',legacy_overwrite_forbidden:'旧版无清单备份禁止覆盖，请使用安全合并'}[report.error])||report.message||report.error||('HTTP '+res.status);
          throw new Error(msg+(report.rolledBack?'（已整体回滚，无部分写入）':''));
        }
        throw new Error(report.message||report.error||('HTTP '+res.status));
      }
      restoreRequestId=null;
      // 3) V18.2 模块隔离：只有恢复学习记录时才回读学习状态；仅恢复健康/Anki 时不读写本机学习数据。
      let localMode='untouched';
      if(needStudy){
        if(localChoice==='keep'){localMode='kept-local';}
        else{
          try{
            const remoteRes=await fetch('/api/study',{cache:'no-store',headers:accountHeaders()});
            if(remoteRes.ok){
              const remote=await remoteRes.json();
              const latest=readRaw();
              // 恢复过程中本机或其他标签页又有新修改时，不以云端结果覆盖本机。
              const applyGuard=canApplyRemoteStudy({localChoice,beforeRestoreRaw:rawBeforeRestore,latestRaw:latest});
              if(!applyGuard.apply){localMode='kept-local';}
              else if(remote&&remote.state){localMode=save(normalize(remote.state,{duplicates:0}),true)?'remote':'save-failed';}
              else localMode='no-remote';
            }else localMode='read-failed';
          }catch{localMode='read-failed';}
        }
      }
      closeModal();render();
      toast('恢复完成：'+sel.join(' / ')+(ow?'（覆盖）':'（合并）'),'ok');
      const localText={untouched:'未触碰（仅恢复所选其他模块，本机学习数据保持原样）',remote:'已从云端回读恢复后的学习记录','kept-local':'检测到本机修改已保留，将在下次同步安全合并','save-failed':'本机保存失败，数据保留在云端，下次同步更新','read-failed':'云端回读失败，下次同步更新','no-remote':'云端无学习记录'}[localMode]||localMode;
      setTimeout(()=>openModal({title:'恢复完成报告',body:`<div class="form-grid">
        <div class="kv"><span>本机模块</span><b>${esc(sel.join('、'))} · ${esc(localText)}</b></div>
        <div class="kv"><span>云端恢复</span><b>${esc(JSON.stringify(report.counts||{}))}</b></div>
        <div class="kv"><span>云端版本</span><b>revision ${esc(report.revision)}（已验证${report.studyTouched?' · 学习记录已更新':' · 学习记录未改动'}）</b></div>
        <div class="kv"><span>安全快照</span><b>IndexedDB 已保存并回读校验：${esc(safetyId)}；同时触发下载</b></div>
        <div class="kv"><span>Anki 跳过/动作</span><b>${esc((report.anki?.action||'—')+(report.skipped?.anki?' · '+report.skipped.anki:''))}</b></div>
        <p class="help">恢复在单个数据库批处理内完成；失败则整体回滚。微信读书 API Key 不在备份中，恢复缓存不会恢复授权；如需更换授权请重新连接。</p>
      </div>`,foot:'<button class="btn primary" data-act="close-modal">完成</button>'}),120);
    }catch(e){
      progress.textContent='';
      toast('恢复失败：'+e.message,'err');
      if(stalePreview){refreshPreview();return;}
      confirmBtn.disabled=!currentPreview;
    }
  }
  confirmBtn.onclick=()=>runRestore(null);
  refreshPreview();
}

export { openBackupRestore, showRestorePreview };
