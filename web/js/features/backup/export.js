import { sha256Hex, buildBackupFiles, runPagedBackup, inspectZipCentralDirectory } from '../../core/backup/full.js';
import { wereadFromFiles, collectWereadNoteFiles, loadFflate, enc, accountHeaders, currentAccount } from './codec.js';
import { packVolumes } from '../../core/backup/volumes.js';
import { parseAndVerifyBackup } from './preview.js';
import { safetyDbName } from '../../core/account-scope.js';
import { todayStr, toast, esc } from '../../core/util.js';
import { openModal, closeModal } from '../../ui/modal.js';
import { state } from '../../core/store.js';
import { download, updateBackupLabel } from '../backup.js';
import { KEY } from '../../core/config.js';

// V18.2：按实际导出的本地/云端文件重算模块摘要（数量 + SHA-256），确保分享/迁移后的 ZIP 恢复仍通过后端独立完整性校验。
function readArchives(files,read){
  return Object.fromEntries(Object.keys(files).filter(p=>/^study\/archives\/\d{4}\.json$/.test(p)).sort().map(p=>[p.slice(-9,-5),read(p)]));
}
async function enrichBackupModules(files){
  const meta=JSON.parse(files['modules.json']);
  const mods=meta.modules||(meta.modules={});
  const set=async(name,{status,count,target})=>{
    const m=mods[name]||(mods[name]={});
    if(['failed','missing','partial','unsupported','corrupted'].includes(m.status)&&['health','anki','weread','history','archives'].includes(name))return;
    m.status=status;m.count=count;m.error=null;m.source='local+cloud';m.restorable=true;
    if(target!==undefined){const digest=await sha256Hex(JSON.stringify(target));m.sha256=digest;m.checksum=digest;}
    else{delete m.sha256;delete m.checksum;}
  };
  const read=(p,fallback)=>{if(!(p in files))return fallback;try{return JSON.parse(files[p]);}catch{return fallback;}};
  const studyFile=read('study/records.json',{local:null});
  await set('study',{status:'complete',count:1,target:studyFile.local});
  const imageList=read('attachments/index.json',[]);
  if(imageList.length)await set('attachments',{status:'complete',count:imageList.length,target:imageList});
  const cold=readArchives(files,read),nYears=Object.keys(cold).length;
  await set('archives',{status:nYears?'complete':'empty',count:nYears,target:cold});
  const history=read('study/history.json',[]);
  await set('history',{status:history.length?'complete':'empty',count:history.length,...(history.length?{target:history}:{})});
  const health=read('health/health-days.json',[]);
  await set('health',{status:health.length?'complete':'empty',count:health.length,...(health.length?{target:health}:{})});
  const anki=read('anki/stats.json',null);
  if(anki&&typeof anki==='object')await set('anki',{status:'complete',count:1,target:anki.payload});
  else await set('anki',{status:'empty',count:0});
  const readFn=Object.assign((p,fb)=>read(p,fb),{names:Object.keys(files)});
  const wr=wereadFromFiles(readFn);
  const wrNotes=collectWereadNoteFiles(readFn);
  wr.notes=wrNotes.notes;wr.chunks=wrNotes.chunks;
  const wrCount=wr.progress.length+wr.notes.length+wr.chunks.length;
  if(wr.connected)await set('weread',{status:'complete',count:wrCount,target:wr});
  else await set('weread',{status:'empty',count:0});
  const courses=read('courses/courses.json',[]);
  await set('courses',{status:courses.length?'complete':'empty',count:courses.length,...(courses.length?{target:courses}:{})});
  const examPlan=read('exam-plan/exam-logs.json',[]);
  await set('examPlan',{status:examPlan.length?'complete':'empty',count:examPlan.length,...(examPlan.length?{target:examPlan}:{})});
  const focus=read('focus/focus-sessions.json',[]);
  await set('focus',{status:focus.length?'complete':'empty',count:focus.length,...(focus.length?{target:focus}:{})});
  const algoFile=read('algo/problems.json',{problems:[],history:[]});
  const algo={problems:Array.isArray(algoFile.problems)?algoFile.problems:[],history:Array.isArray(algoFile.history)?algoFile.history:[]};
  const algoCount=algo.problems.length+algo.history.length;
  await set('algo',{status:algoCount?'complete':'empty',count:algoCount,...(algoCount?{target:algo}:{})});
  const mistakesFile=read('mistakes/mistakes.json',{items:[]});
  const mistakes=Array.isArray(mistakesFile.items)?mistakesFile.items.filter(x=>x&&x.sourceType!=='algo'):[];
  await set('mistakes',{status:mistakes.length?'complete':'empty',count:mistakes.length,...(mistakes.length?{target:mistakes}:{})});
  const reviewFile=read('review/fsrs.json',{settings:null,cards:[]});
  const review={settings:reviewFile.settings??null,cards:Array.isArray(reviewFile.cards)?reviewFile.cards:[]};
  await set('review',{status:review.cards.length?'complete':'empty',count:review.cards.length,...(review.cards.length?{target:review}:{})});
  const plannerFile=read('planner/study-plan.json',{done:{},order:{},locks:[]});
  const planner={done:plannerFile.done&&typeof plannerFile.done==='object'?plannerFile.done:{},order:plannerFile.order&&typeof plannerFile.order==='object'?plannerFile.order:{},locks:Array.isArray(plannerFile.locks)?plannerFile.locks:[]};
  const plannerCount=Object.keys(planner.done).length+Object.keys(planner.order).length+planner.locks.length;
  await set('planner',{status:plannerCount?'complete':'empty',count:plannerCount,...(plannerCount?{target:planner}:{})});
  const settingsFile=read('settings/settings.json',{settings:{}});
  const settings=settingsFile&&typeof settingsFile.settings==='object'&&!Array.isArray(settingsFile.settings)?settingsFile.settings:{};
  await set('settings',{status:Object.keys(settings).length?'complete':'empty',count:Object.keys(settings).length,...(Object.keys(settings).length?{target:settings}:{})});
  meta.complete=!Object.entries(mods).some(([k,m])=>k!=='reports'&&['failed','missing','partial','corrupted','unsupported','unknown'].includes(m.status));
  files['modules.json']=JSON.stringify(meta,null,2);
  return meta;
}
async function createBackupZip(stateValue,cloud,now=Date.now(),hooks={}){
  const fflate=await loadFflate();
  const files=buildBackupFiles(stateValue,cloud,now);
  const moduleMeta=await enrichBackupModules(files);
  const physical=packVolumes(files);
  for(const img of cloud?.modules?.attachments||[]){
    if(!/^att_[a-f0-9]{64}$/.test(img.id))throw Error('附件编号无效');
    physical['attachments/'+img.id+'.webp']=Uint8Array.from(atob(img.data),c=>c.charCodeAt(0));
  }
  const entries=Object.entries(physical);
  const checks={algorithm:'SHA-256',files:{}};
  // V14-08：分页哈希（每页 8 个条目）+ 进度回调 + 可取消；取消时不产出任何文件。
  await runPagedBackup({total:entries.length,pageSize:8,onProgress:hooks.onProgress,shouldCancel:hooks.shouldCancel,work:async({from,to})=>{
    for(let i=from;i<to;i++){const [path,content]=entries[i];const bytes=typeof content==='string'?enc.encode(content):content;checks.files[path]={sha256:await sha256Hex(bytes),bytes:bytes.length};}
  }});
  files['checksums.json']=JSON.stringify(checks,null,2);
  files['manifest.json']=JSON.stringify({
    format:'study-tracker-full-backup',version:1,createdAt:new Date(now).toISOString(),
    modules:{study:true,attachments:true,archives:true,history:true,health:true,anki:true,weread:!!(cloud?.modules?.weread?.connected),courses:true,examPlan:true,focus:true,algo:true,mistakes:true,review:true,planner:true,reports:true,settings:true},
    moduleStatus:moduleMeta.modules,complete:moduleMeta.complete,cloudAvailable:moduleMeta.cloudAvailable,
    containsSecrets:false,note:'业务数据备份，不是 D1 物理全库备份；不包含 API Key、会话、Cookie 或其他账号数据。'
  },null,2);
  const zipFiles={};
  for(const [path,content] of [...entries,['checksums.json',files['checksums.json']],['manifest.json',files['manifest.json']]])zipFiles[path]=typeof content==='string'?enc.encode(content):content;
  let zipped=fflate.zipSync(zipFiles,{level:6});
  try{inspectZipCentralDirectory(zipped);}catch(e){
    if(!e.message.includes('压缩比'))throw e;
    zipped=fflate.zipSync(zipFiles,{level:0});
  }
  await parseAndVerifyBackup(zipped);
  if(hooks.shouldCancel?.())throw Object.assign(new Error('已取消'),{cancelled:true});
  return {bytes:zipped,files,checks,moduleMeta,partial:!moduleMeta.complete,manifest:JSON.parse(files['manifest.json'])};
}
async function fetchCloudBackup(){
  const res=await fetch('/api/backup',{cache:'no-store',credentials:'same-origin',headers:accountHeaders()});
  if(res.status===401||res.status===403)throw new Error('登录状态已失效，请刷新后重试');
  if(!res.ok)throw new Error('无法读取云端备份数据（HTTP '+res.status+'）');
  return res.json();
}
const STATUS_LABEL={complete:'完整',empty:'空',partial:'部分',failed:'读取失败',missing:'缺失',corrupted:'损坏',unsupported:'不支持',legacy:'旧版兼容',unknown:'未知'};
function statusText(st){const s=STATUS_LABEL[st?.status]||st?.status||'未知';return s+(st&&st.count!=null?' · '+st.count:'')+(st?.error?'（'+st.error+'）':'');}
function cloudModuleFailures(cloud){
  const out=[];
  const ms=cloud?.moduleStatus||{};
  for(const m of ['study','history','health','anki','weread','courses','examPlan','focus','algo','mistakes','review','planner','settings']){
    const st=ms[m]?.status;
    if(st==='failed'||st==='corrupted'||st==='unsupported')out.push(m+': '+statusText(ms[m]));
  }
  return out;
}
/* ---------- IndexedDB 可靠恢复点（不能仅依赖浏览器下载） ---------- */
function openSafetyDb(account=currentAccount()){
  return new Promise((resolve,reject)=>{
    if(typeof indexedDB==='undefined')return reject(new Error('浏览器不支持 IndexedDB，无法保存恢复前安全快照'));
    let req;
    // V18.2 P0-04：不同账号使用独立 IndexedDB 库，旧账号快照不会被新账号读取或覆盖。
    try{req=indexedDB.open(safetyDbName(account),1);}catch(e){return reject(new Error('无法打开本机安全快照存储：'+(e.message||e.name)));}
    req.onupgradeneeded=()=>{const db=req.result;if(!db.objectStoreNames.contains('snapshots'))db.createObjectStore('snapshots',{keyPath:'id'});};
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(new Error('无法打开本机安全快照存储：'+(req.error?.message||req.error?.name||'未知错误')));
    req.onblocked=()=>reject(new Error('本机安全快照存储被其他页面占用'));
  });
}
async function storeSafetySnapshot(bytes,sha256,account=currentAccount()){
  const db=await openSafetyDb(account);
  const id='safety-'+todayStr()+'-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8);
  try{
    await new Promise((resolve,reject)=>{
      const tx=db.transaction('snapshots','readwrite');
      tx.oncomplete=()=>resolve();
      tx.onerror=()=>reject(new Error('保存本机安全快照失败：'+(tx.error?.message||tx.error?.name||'写入失败')));
      tx.onabort=()=>reject(new Error('保存本机安全快照被中止：'+(tx.error?.name||'空间不足或事务中止')));
      try{tx.objectStore('snapshots').put({id,account,createdAt:Date.now(),size:bytes.length,sha256,bytes:bytes.slice()});}
      catch(e){try{tx.abort();}catch{}reject(new Error('保存本机安全快照失败：'+(e.message||e.name)));}
    });
  }finally{db.close();}
  return id;
}
async function verifySafetySnapshot(id,sha256,size,account=currentAccount()){
  const db=await openSafetyDb(account);
  try{
    const rec=await new Promise((resolve,reject)=>{
      const tx=db.transaction('snapshots','readonly');
      const req=tx.objectStore('snapshots').get(id);
      req.onsuccess=()=>resolve(req.result);
      req.onerror=()=>reject(new Error('读取本机安全快照失败'));
    });
    if(!rec||!(rec.bytes instanceof Uint8Array))throw new Error('本机安全快照回读失败');
    if(account&&rec.account!==account)throw new Error('本机安全快照账号不匹配');
    if(rec.size!==size)throw new Error('本机安全快照大小校验失败');
    const hash=await sha256Hex(rec.bytes);
    if(hash!==sha256)throw new Error('本机安全快照 SHA-256 校验失败');
    await parseAndVerifyBackup(rec.bytes);
    return rec;
  }finally{db.close();}
}
function makeRequestId(){
  try{if(crypto?.randomUUID)return crypto.randomUUID();}catch{}
  return 'restore-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);
}
async function runFullBackup(mode='manual'){
  // V14-08：大数据备份显示分页进度并可取消；取消时不产出任何不完整文件。
  let cancelRequested=false;
  openModal({title:'正在生成完整 ZIP 备份',body:`<div class="form-grid">
    <p class="help" id="backupProgressText">正在读取云端模块状态…</p>
    <progress id="backupProgressBar" max="100" value="0" style="width:100%"></progress>
    <div class="kv"><span>分页校验进度</span><b id="backupProgressCount">0 / 0 个文件</b></div>
    <p class="help">大模块及批量笔记自动分块，每批校验 8 个文件，下载前自动验证可读性，可随时取消；取消不会生成或下载不完整 ZIP。</p>
  </div>`,foot:'<button class="btn" id="backupCancelBtn">取消备份</button>'});
  const cancelBtn=document.getElementById('backupCancelBtn');
  if(cancelBtn)cancelBtn.onclick=()=>{cancelRequested=true;const t=document.getElementById('backupProgressText');if(t)t.textContent='正在取消备份…';};
  toast('正在汇总云端与本机数据…');
  let cloud=null,error='';
  try{cloud=await fetchCloudBackup();}catch(e){error=e.message;}
  let result;
  try{
    result=await createBackupZip(state,cloud,Date.now(),{
      shouldCancel:()=>cancelRequested,
      onProgress:p=>{
        const bar=document.getElementById('backupProgressBar');if(bar)bar.value=p.percent;
        const t=document.getElementById('backupProgressText');if(t)t.textContent='正在分页校验与打包备份文件… '+p.percent+'%';
        const c=document.getElementById('backupProgressCount');if(c)c.textContent=(p.done||0)+' / '+(p.total||0)+' 个文件';
      }
    });
  }catch(e){
    if(e&&e.cancelled){toast('已取消备份，未生成不完整文件','err');openModal({title:'备份已取消',body:'<div class="form-grid"><p class="help">备份已取消，未生成或下载任何文件，云端与本机数据均未改动。</p></div>',foot:'<button class="btn primary" data-act="close-modal">知道了</button>'});return null;}
    toast('备份生成失败：'+e.message,'err');return null;
  }
  const partial=!!result.partial||!!error;
  const name=mode==='safety'?'恢复前安全快照-'+todayStr()+'-'+Date.now().toString().slice(-5)+'.zip':(partial?'学习打卡部分备份-':'学习打卡完整备份-')+todayStr()+'.zip';
  if(!download(name,new Blob([result.bytes],{type:'application/zip'}),'application/zip'))return null;
  if(!partial&&mode==='manual'){
    try{localStorage.setItem(KEY+'/full-zip',String(Date.now()));updateBackupLabel();}catch{/* 不影响下载 */}
  }
  if(partial)toast('已生成部分备份：存在未读取成功的云端模块，请查看缺失说明','err');
  else toast('完整 ZIP 备份已生成（SHA-256 清单已写入）','ok');
  const rows=Object.entries(result.moduleMeta.modules||{}).map(([k,m])=>`<div class="kv"><span>${esc(k)}</span><b>${esc(statusText(m))}</b><small>${esc(m.source||'')}${m.restorable===false?' · 仅随本机/归档':''}</small></div>`).join('');
  const failures=cloudModuleFailures(cloud);
  openModal({title:partial?'部分 ZIP 备份已生成':'完整 ZIP 备份已生成',body:`<div class="form-grid">
    <div class="kv"><span>文件名</span><b>${esc(name)}</b></div>
    <div class="kv"><span>大小</span><b>${(result.bytes.length/1024).toFixed(1)} KB</b></div>
    <div class="kv"><span>文件条目</span><b>${Object.keys(result.files).length+2} 个</b></div>
    <div class="kv"><span>备份完整性</span><b>${partial?'不完整（不得当作完整备份）':'完整'}</b></div>
    <div class="kv"><span>云端状态</span><b>${cloud?'已读取（revision '+(cloud.sourceRevision||0)+'）':'不可用（仅本机数据）'}</b></div>
    ${error?'<p class="wr-error-line" role="alert">云端读取失败：'+esc(error)+'。health/anki/history/weread 等缺失模块已明确标记，不会被当作完整备份。</p>':''}
    ${failures.length?'<p class="wr-error-line" role="alert">云端读取失败模块：'+esc(failures.join('；'))+'</p>':''}
    <details class="study-detail" open><summary>模块状态</summary>${rows}</details>
    <p class="help">ZIP 内含 manifest.json、modules.json、checksums.json（SHA-256）及 study / health / anki / weread / mistakes / review / planner / reports / settings。不包含 API Key、会话、Cookie 或其他账号数据。</p>
  </div>`,foot:`${error||failures.length?'<button class="btn" id="backupRetry">重新获取云端</button>':''}<button class="btn primary" data-act="close-modal">知道了</button>`});
  const retry=document.getElementById('backupRetry');
  if(retry)retry.onclick=()=>{closeModal();runFullBackup(mode);};
  return result;
}

export { readArchives, openSafetyDb, statusText, fetchCloudBackup, cloudModuleFailures, createBackupZip, storeSafetySnapshot, verifySafetySnapshot, makeRequestId, runFullBackup };
