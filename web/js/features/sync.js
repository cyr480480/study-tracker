import {warnSize} from '../core/store.js';
import {hasFreshDraft} from './drafts.js';

let uploading=0,cleanupStarted=false;
async function cleanupLegacy(){
  if(cleanupStarted||!account)return;
  cleanupStarted=true;
  try{
    await fetch('/api/study?removeCards',{method:'POST',headers:{'Content-Type':'application/json','X-Study-Account':account},body:'{}'});
  }catch{/* 下次加载旧快照时重试 */}
}
window.addEventListener('beforeunload',event=>{
  if(navigator.webdriver||window.__SILENT_TEST__||(!uploading&&!hasFreshDraft()))return;
  event.preventDefault();
  event.returnValue=true;
});
import { readRaw, writeRaw, flushStorage } from '../core/storage-engine.js';
import { KEY } from '../core/config.js';
import { newState, normalize, replaceState, storageStatus, ui } from '../core/store.js';
import { render } from '../ui/shell.js';
import { download } from './backup.js';
import { hhmm } from '../core/util.js';
import { lineChanges, equal, mergeRecords } from './sync-merge.js';
import { classifySyncError, retryDelay, pollInterval } from '../core/sync/retry.js';
import { createSyncCoordinator } from '../core/sync/leader.js';

const account = document.documentElement.dataset.account;
const panel = document.getElementById('cloudPanel');
const choices = document.getElementById('cloudChoices');
let database, timer, running = false, queued = false, conflict, initial;
let retryAttempt = 0, lastActivity = Date.now(), lastSuccess = 0, coordinator = null, _renewTimer = null;
const localCacheKey = KEY + '/sync-v1/' + account + '/';

function status(text, type = 'pending') {
  panel.dataset.status = type;
  const kind = type === 'ok' ? 'synced'
    : (!choices.hidden || /冲突|需要确认/.test(text)) ? 'conflict'
    : type === 'issue' ? 'offline'
    : /等待同步|等待首次保存/.test(text) ? 'local'
    : 'syncing';
  panel.dataset.syncKind = kind;
  document.getElementById('importHint').hidden = storageStatus.raw !== null || ui.view === 'settings';
  document.getElementById('cloudLabel').textContent = text;
  const previous = document.getElementById('oldConflict');
  if (previous) previous.hidden = !ui.hasSyncBackup;
}

// 每个账号独立保存最近一次成功同步的基线，避免离线刷新后用新时间戳判断谁覆盖谁。
async function indexedCache(key, value) {
  if (!database) {
    database = new Promise((resolve,reject) => {
      const req = indexedDB.open('study-sync-v1',1);
      req.onupgradeneeded = () => req.result.createObjectStore('snapshots');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(Error('blocked'));
    });
  }
  const db = await database;
  return new Promise((resolve,reject) => {
    const write = value !== undefined;
    const tx = db.transaction('snapshots',write ? 'readwrite' : 'readonly');
    const table = tx.objectStore('snapshots');
    const id = account + '/' + key;
    const req = write ? table.put(value,id) : table.get(id);
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = () => reject(tx.error);
  });
}

async function cache(key,value) {
  const entry=await storageCache(key,value);
  if(value===undefined && entry){
    let changed=false;
    for(const item of [entry.state,entry.local,entry.remote]){
      if(item && Object.hasOwn(item,'ankiCards')){delete item.ankiCards;changed=true;}
    }
    if(changed)await storageCache(key,entry);
  }
  return entry;
}
async function storageCache(key, value) {
  // 部分浏览器配置禁用 IndexedDB 但仍允许站点保存本地数据。
  const name = localCacheKey + key;
  if (localStorage.getItem(name) === null) {
    try { return await indexedCache(key,value); }
    catch (e) {
      if (e.name === 'QuotaExceededError') throw e;
      database = null;
    }
  }
  if (value !== undefined) localStorage.setItem(name,JSON.stringify(value));
  else return JSON.parse(localStorage.getItem(name) || 'null');
}

class SyncError extends Error {
  constructor(message,retryable=true,kind='network',status=0){
    super(message);this.retryable=retryable;this.kind=kind;this.status=status;
    const c=classifySyncError(kind,status);this.code=c.code;this.retryable=c.retryable;
  }
}
function storagePending(){
  try{
    const base=JSON.parse(localStorage.getItem(localCacheKey+'base')||'null');
    const cur=JSON.parse(readRaw()||'null');
    return !!(cur&&base&&JSON.stringify(cur)!==JSON.stringify(base.state));
  }catch{return false;}
}
async function request(revision, state) {
  const headers = {'X-Study-Account':account};
  const controller = new AbortController();
  const options = {cache:'no-store', credentials:'same-origin', redirect:'manual', headers,
    signal:controller.signal};
  if (state) {
    options.method = 'POST';
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify({revision,state});
    options.keepalive = document.hidden && new Blob([options.body]).size < 60000;
  }
  if(options.body?.length>4096&&!options.keepalive&&typeof CompressionStream==='function'){
    try{
      const stream=new Response(options.body).body.pipeThrough(new CompressionStream('gzip'));
      options.body=await new Response(stream).arrayBuffer();
      headers['Content-Encoding']='gzip';
    }catch{/* 浏览器未实现 gzip 时保留原请求 */}
  }
  const timeout = setTimeout(() => controller.abort(),20000);
  let response;
  if(state)uploading++;
  try {
    response = await fetch('/api/study' + (state ? '' : '?since=' + revision), options);
  } catch (e) {
    throw new SyncError((state ? '上传' : '读取') + (e.name === 'AbortError' ? '超时' : '请求未能连接到站点') + ' · 本机记录已保留，将自动重试',true,e.name==='AbortError'?'network':'offline');
  } finally { if(state)uploading--; clearTimeout(timeout); }
  if (response.type === 'opaqueredirect' || response.headers.get('content-type')?.includes('text/html'))
    throw new SyncError('登录已失效，请刷新本站重新登录。本机记录仍保留',false,'auth',401);
  if (response.status === 409) return null;
  if ([401,403].includes(response.status)) throw new SyncError('登录状态已变化，请刷新页面重新登录',false,'auth',response.status);
  if(response.status===413)warnSize();
  if (response.status === 413) throw new SyncError('记录超出云端容量，仅存本机，请先备份并精简内容',false,'size',413);
  if (response.status === 400) throw new SyncError('数据格式异常，已暂停同步，请先导出本机备份',false,'format',400);
  if (!response.ok) throw new SyncError('云端' + (state ? '上传' : '读取') + '暂时失败，本机记录已保留，将自动重试',response.status>=500||response.status===429,response.status===429?'rate':'server',response.status);
  const data = await response.json();
  if (!Number.isSafeInteger(data.revision) || data.revision < 0) throw new SyncError('云端没有返回有效的记录版本，请刷新重试',false,'format');
  return data;
}

function editing() {
  return document.getElementById('modal').classList.contains('on') ||
    (ui.algoDocEdit && (!ui.algoDocEdit.seq || ui.algoDocEdit.editing)) ||
    document.activeElement?.matches('input,textarea,select,[contenteditable=true]') ||
    (ui.view === 'settings' && document.getElementById('view-settings').dataset.dirty === 'yes');
}

function install(next) {
  const json = JSON.stringify(next);
  writeRaw(json,()=>{storageStatus.failed=true;status('本机存储失败，请重新载入','issue');});
  storageStatus.snapshot = storageStatus.raw = json;
  replaceState(next);
  window.dispatchEvent(new Event('study-installed'));
  render();
}

function describe(value) {
  return value === undefined ? '已删除' : typeof value === 'string' ? value || '（空）' : JSON.stringify(value);
}

async function showConflict(local,remote,items) {
  const backup = {local,remote:remote.state};
  await cache('conflict',backup);
  ui.hasSyncBackup = true;
  if (!equal(local,normalize(JSON.parse(storageStatus.snapshot)))) { queued = true; return; }
  conflict = {...backup,revision:remote.revision};
  const diff = document.getElementById('cloudDiff');
  diff.replaceChildren();
  const labels = {days:'学习记录',courses:'课程',note:'笔记',minutes:'时长',settings:'目标',algo:'算法',problems:'题目',episodes:'课时',practiceNotes:'心得'};
  for (const item of items) {
    const box = document.createElement('div');
    box.textContent = item.path.map(k => labels[k] || k).join(' / ') +
      '\n本机　' + describe(item.local) + '\n云端　' + describe(item.remote);
    const key=JSON.stringify(item.path);
    const field=document.createElement('select');
    field.setAttribute('aria-label',item.path.join(' / ')+' 冲突处理');
    field.dataset.field=key;
    field.add(new Option('请选择此项',''));
    field.add(new Option('用本机','local'));
    field.add(new Option('用云端','remote'));
    box.append(document.createElement('br'),field);
    if(typeof item.local==='string'&&typeof item.remote==='string'&&item.path[0]!=='关联记录'){
      const detail=document.createElement('details'),summary=document.createElement('summary'),pre=document.createElement('pre');
      summary.textContent='逐行差异（− 本机，+ 云端）';
      detail.ontoggle=()=>{if(detail.open)pre.textContent=lineChanges(item.local,item.remote);};
      detail.append(summary,pre);
      const input=document.createElement('textarea');
      input.hidden=true;input.rows=5;input.value=item.local;
      input.setAttribute('aria-label','手动合并 '+item.path.join(' / '));
      field.add(new Option('手动合并','manual'));
      field.onchange=()=>{input.hidden=field.value!=='manual';};
      box.append(detail,input);
    }
    diff.append(box);
  }
  choices.hidden = false;
  status('有 ' + items.length + ' 处内容需要确认','issue');
}

function synced() {
  retryAttempt=0;lastSuccess=Date.now();
  try{localStorage.setItem('study-tracker/last-sync',String(lastSuccess));}catch{/* 忽略 */}
  status('已同步 · ' + hhmm(new Date()),'ok');
}

async function reconcile(decision) {
  await flushStorage();
  if (!account) throw new SyncError('请登录站点后同步',false,'auth');
  if (storageStatus.failed) throw new SyncError('本机数据读取失败，已暂停同步，请先导出原始数据',false,'format');
  if (!navigator.onLine) throw new SyncError('离线中 · 已保存到本机，联网后自动同步',true,'offline');
  const base = await cache('base') || {revision:0,state:null};
  const first = initial;
  initial = null;
  const remote = first && first.revision >= base.revision ? first : await request(base.revision);
  if(document.documentElement.dataset.offline){
    delete document.documentElement.dataset.offline;
    window.dispatchEvent(new Event('study-connected'));
  }
  if(remote.legacyCards===true)void cleanupLegacy();
  if (remote.revision < base.revision) throw new SyncError('云端版本暂未更新，稍后重试');
  if (remote.revision === base.revision) remote.state = base.state;
  else remote.state = normalize(remote.state);

  // 等待网络的过程中可能又有本机保存，读最新快照。其他标签写入时同样先保护输入框。
  const raw = readRaw();
  if (raw !== storageStatus.raw) {
    if (editing()) return status('其他页面已更新，请完成编辑后同步');
    if (!raw) throw new SyncError('本机缓存发生变化，请刷新页面');
    const current = normalize(JSON.parse(raw));
    storageStatus.raw = raw;
    storageStatus.snapshot = JSON.stringify(current);
    replaceState(current);
    render();
  }
  const local = raw === null ? null : normalize(JSON.parse(storageStatus.snapshot));
  let next;
  if (!local || equal(local,base.state)) next = remote.state;
  else if (!remote.state || remote.revision === base.revision) next = local;
  else {
    const match = decision && decision.revision === remote.revision && equal(decision.local,local);
    const merged = mergeRecords(base.state || newState(),local,remote.state,match ? decision.prefer : 'local');
    if (merged.conflicts.length && !match) return showConflict(local,remote,merged.conflicts);
    try { next = normalize(merged.state); }
    catch {
      // 两端分别修改了互相关联的条目时，不发布无法恢复的组合。
      if (!match) return showConflict(local,remote,[{path:['关联记录'],local:'保留本机完整版本',remote:'保留云端完整版本'}]);
      if(decision.prefer instanceof Map)return showConflict(local,remote,[{path:['关联记录'],local:'保留本机完整版本',remote:'保留云端完整版本'}]);
      next = decision.prefer === 'local' ? local : remote.state;
    }
  }
  conflict = null;
  choices.hidden = true;
  if (!next) return status('云端已连接 · 等待首次保存','ok');
  if (!equal(local,next)) {
    if (editing()) return status('云端有更新 · 完成编辑后自动同步');
    if (readRaw() !== raw) { queued = true; return; }
    install(next);
  }
  // install 后界面可能直接修改 next，在下一次异步操作前就冻结两份快照。
  const snapshot = JSON.parse(JSON.stringify(next));
  const rawBefore = storageStatus.raw;
  const upload = !equal(next,remote.state);
  if (remote.revision !== base.revision) await cache('base',JSON.parse(JSON.stringify(remote)));
  if (rawBefore !== storageStatus.raw) { queued = true; return; }
  if (!upload) return synced();
  if (readRaw() !== storageStatus.raw || !equal(snapshot,normalize(JSON.parse(storageStatus.snapshot)))) {
    queued = true;
    return;
  }
  const saved = await request(remote.revision,snapshot);
  if (!saved) { queued = true; return; }
  await cache('base',{...saved,state:snapshot});
  if (readRaw() !== storageStatus.raw || !equal(snapshot,normalize(JSON.parse(storageStatus.snapshot)))) queued = true;
  if (!queued) synced();
}

async function sync(decision) {
  if (running) { queued = true; return; }
  if (conflict && !decision) return;
  clearTimeout(timer);
  timer = null;
  running = true;
  if (panel.dataset.status !== 'ok' || decision) status('正在同步…');
  try {
    const work = () => reconcile(decision);
    let locked = false;
    try {
      if (navigator.locks) await navigator.locks.request('study/' + account,() => { locked = true; return work(); });
      else { locked = true; await work(); }
    } catch (err) {
      if (locked || err.name !== 'SecurityError') throw err;
      await work();
    }
  } catch (err) {
    const syncErr=err instanceof SyncError?err:null;
    const retryable=syncErr?syncErr.retryable:!(err.name==='QuotaExceededError'||err.name==='SecurityError');
    const label=syncErr?syncErr.message:err.name === 'QuotaExceededError' ?
      '本机空间不足，请先备份并释放空间' : err.name === 'SecurityError' ?
      '浏览器限制了本机存储，请允许本站保存数据后刷新' : err.message?.startsWith('请检查备份中的') ?
      err.message + '，原记录已保留' : '同步暂未完成，本机记录已保留，将自动重试';
    if(retryable){
      const delay=retryDelay(retryAttempt);
      retryAttempt++;
      status((navigator.onLine?'':'离线中 · ')+label+' · '+Math.round(delay/1000)+' 秒后重试'+(retryAttempt>1?'（第 '+retryAttempt+' 次）':'')+(storagePending()?' · 有待同步修改':''),'issue');
      clearTimeout(timer);timer=setTimeout(()=>sync(),delay);
    }else{
      status(label,'issue');
      clearTimeout(timer);timer=null;
    }
  } finally {
    running = false;
    if (queued) { queued = false; schedule(250); }
    else if (!timer) schedulePoll();
  }
}

let batchStart=0;
function schedule(ms = 600) {
  if(!batchStart)batchStart=Date.now();
  ms=Math.max(0,Math.min(ms,3000-Date.now()+batchStart));
  clearTimeout(timer);
  timer = setTimeout(() => {batchStart=0;sync();},ms);
}
function schedulePoll(){
  clearTimeout(timer);
  const ms=pollInterval(Date.now()-lastActivity,document.hidden,navigator.onLine);
  if(!ms)return;
  timer=setTimeout(()=>{
    if(!document.hidden&&!conflict&&!running&&(!coordinator||coordinator.isLeader()))sync();
    else { if(coordinator)coordinator.renew(); schedulePoll(); }
  },ms);
}

async function exportConflict() {
  const pair = await cache('conflict');
  if (!pair) return;
  for (const key of ['local','remote']) {
    download('学习备份-' + (key === 'local'?'本机':'云端') + '.json', JSON.stringify(pair[key],null,2),'application/json');
  }
}

export function startSync() {
  const bootstrap = document.getElementById('initialStudy');
  if (bootstrap) {
    try { initial = JSON.parse(bootstrap.textContent); } catch { initial = null; }
    bootstrap.remove();
  }
  document.getElementById('syncNow').onclick = () => {
    if (conflict) { conflict = null; choices.hidden = true; }
    status('正在同步…');
    sync();
  };
  document.getElementById('useFields').onclick=()=>{
    if(!conflict)return;
    const fields=new Map();
    for(const select of document.querySelectorAll('#cloudDiff select[data-field]')){
      if(!select.value){select.focus();status('请逐项选择冲突处理方式','issue');return;}
      fields.set(select.dataset.field,select.value==='manual'?{manual:select.parentElement.querySelector('textarea').value}:select.value);
    }
    sync({...conflict,prefer:fields.get(JSON.stringify(['关联记录']))||fields});
  };
  document.getElementById('useLocal').onclick = () => sync({...conflict,prefer:'local'});
  document.getElementById('useRemote').onclick = () => sync({...conflict,prefer:'remote'});
  document.getElementById('saveBoth').onclick = exportConflict;
  document.addEventListener('click', e => {
    if (e.target.id === 'oldConflict') exportConflict();
  });
  document.addEventListener('input',e => {
    if (['setGoal','setTarget'].includes(e.target.id)) document.getElementById('view-settings').dataset.dirty = 'yes';
  });
  coordinator=createSyncCoordinator(account);
  try{coordinator.start();}catch{coordinator=null;}
  if(coordinator)coordinator.on((type)=>{
    if(type==='dirty'&&!document.hidden)schedule(120);
    else if(type==='takeover'&&!document.hidden)schedule(80);
  });
  ['pointerdown','keydown','input','wheel','touchstart'].forEach(ev=>{window.addEventListener(ev,()=>{lastActivity=Date.now();},{passive:true});});
  window.addEventListener('study-saved', () => {
    conflict = null;
    choices.hidden = true;
    lastActivity=Date.now();
    status('已保存到本机 · 等待同步'+(navigator.onLine?'':'（离线，已保存本机）'));
    if(coordinator)coordinator.dirty({reason:'study-saved'});
    schedule();
  });
  window.addEventListener('storage', e => {
    if (e.key === KEY) { conflict = null; choices.hidden = true; schedule(50); }
  });
  window.addEventListener('online', () => { status('网络已恢复 · 正在同步'); retryAttempt=0; schedule(0); });
  window.addEventListener('offline', () => status('离线中 · 修改保存在本机，联网后自动同步','issue'));
  window.addEventListener('focus', () => { lastActivity=Date.now(); schedule(100); });
  document.addEventListener('visibilitychange', () => {
    lastActivity=Date.now();
    if (document.hidden) { if (timer) sync(); schedulePoll(); }
    else schedule(50);
  });
  window.addEventListener('pageshow',e => { if (e.persisted) schedule(0); });
  window.addEventListener('beforeunload',()=>{if(coordinator)coordinator.takeover();});
  _renewTimer=setInterval(()=>{if(coordinator){if(coordinator.isLeader())coordinator.renew();else if(coordinator.acquire())schedulePoll();}},10000);
  schedulePoll();
  if(!navigator.onLine)status('离线中 · 修改保存在本机，联网后自动同步','issue');
  cache('conflict').then(pair => {
    ui.hasSyncBackup = !!pair;
    if (pair && document.getElementById('oldConflict')) document.getElementById('oldConflict').hidden = false;
  }).catch(() => {});
  return sync();
}

// V18.2：供完整备份恢复前检测本机是否有未同步修改；以及“先同步再恢复”的显式入口。
export async function localSyncInfo(){
  try{
    const base=await cache('base');
    const raw=readRaw();
    const local=raw?normalize(JSON.parse(raw)):null;
    const pending=!!(local&&(!base||!base.state||!equal(local,base.state)));
    return {pending,hasLocal:!!local,baseRevision:base?.revision||0,unknown:false};
  }catch(e){
    return {pending:true,hasLocal:true,baseRevision:0,unknown:true,error:e&&e.message?String(e.message):''};
  }
}
export async function syncNow(){ await sync(); }
