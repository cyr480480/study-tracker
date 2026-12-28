import {attachmentBlob} from '../attachments.js';
/* =========================================================
 * Obsidian 同步 · 写入仓库（File System Access API）
 *   选目录 → 生成预览（新增 / 更新 / 冲突 / 未变）→ 用户确认 → 写入
 *   生成区带 STUDY-TRACKER 标记，标记后的手写内容原样保留；
 *   手改生成区或首次遇到同名非生成文件时进入冲突流程，不直接覆盖。
 * =======================================================*/
import { $, esc, toast, nowMs } from '../../core/util.js';
import { KEY } from '../../core/config.js';
import { openModal, closeModal } from '../../ui/modal.js';
import { obs, rt, saveObs, obsHasFSA, obsNewVaultId, obsKVSet } from './state.js';
import { obsModuleRoot } from './format.js';
import { obsBuild } from './build.js';
import { obsPlanFile, obsCopyPath, obsBaselineScope, obsBaselineMap, obsBaselineWith } from './conflict.js';
import { renderObsidian } from './view.js';

/* ---- 选择仓库 ---- */
function obsPickVault() {
  if (!obsHasFSA()) {
    toast('当前浏览器不支持直接写入，请用「下载笔记包」', 'err');
    return;
  }
  window.showDirectoryPicker({ id: 'study-tracker-vault', mode: 'readwrite' }).then(function (dir) {
    rt.handle = dir;
    rt.perm = 'granted';
    rt.log = [];
    obs.vaultName = dir.name;
    // 每次选择仓库生成新的仓库标识；同步基线按账号+仓库+根目录隔离，不会复用旧仓库记录。
    obs.vaultId = obsNewVaultId();
    saveObs();
    return Promise.all([
      obsKVSet('vault', dir).catch(function () { return null; }),
      obsKVSet('vaultId', obs.vaultId).catch(function () { return null; })
    ]).then(function () {
      renderObsidian();
      toast('已连接：' + dir.name + '，点「立即同步」先预览再写入', 'ok');
    });
  }).catch(function (err) {
    if (err && err.name === 'AbortError') return;
    if (err && (err.name === 'SecurityError' || err.name === 'NotAllowedError')) {
      toast('浏览器拒绝了访问，请改用「下载笔记包」', 'err');
      return;
    }
    toast('选择文件夹失败：' + ((err && err.message) || err), 'err');
  });
}

/* ---- 文件读写（都基于仓库下的模块文件夹句柄） ---- */
function obsParts(path) {
  var parts = String(path).split('/');
  var name = parts.pop();
  return {parts: parts, name: name};
}

async function obsDirs(dir, parts) {
  var d = dir;
  for (var i = 0; i < parts.length; i++) d = await d.getDirectoryHandle(parts[i], {create: true});
  return d;
}

async function obsReadPath(dir, path) {
  var p = obsParts(path);
  try {
    var d = dir;
    for (var i = 0; i < p.parts.length; i++) d = await d.getDirectoryHandle(p.parts[i]);
    var fh = await d.getFileHandle(p.name);
    var file = await fh.getFile();
    return await file.text();
  } catch (err) {
    if (err && (err.name === 'NotFoundError' || err.name === 'TypeMismatchError')) return null;
    throw err;
  }
}

async function obsWritePath(modDir, path, content) {
  var p = obsParts(path);
  var d = await obsDirs(modDir, p.parts);
  var fh = await d.getFileHandle(p.name, {create: true});
  var w = await fh.createWritable();
  try {
    await w.write(content);
    await w.close();
  } catch (err) {
    // 写入失败必须中止写入流，避免把半截内容提交到磁盘。
    try { if (typeof w.abort === 'function') await w.abort(); } catch (_e) { /* 流可能已关闭 */ }
    throw err;
  }
  return path;
}

// 旧接口保留：直接写入单个文件（不做冲突判定，不用于正式同步流程）。
function obsWriteOne(dir, path, content) {
  var p = obsParts(path);
  return obsDirs(dir, p.parts).then(function (d) {
    return d.getFileHandle(p.name, {create: true});
  }).then(function (fh) {
    return fh.getFile().then(function (f) { return f.text(); }).then(function (old) {
      if (old === content) return '未变';
      return fh.createWritable().then(function (w) {
        return w.write(content).then(function () { return w.close(); });
      }).then(function () { return old ? '更新' : '新增'; });
    });
  });
}

/* ---- 生成预览方案 ---- */
async function obsExistingModule(root) {
  try { return await rt.handle.getDirectoryHandle(root); }
  catch (err) {
    if (err && (err.name === 'NotFoundError' || err.name === 'TypeMismatchError')) return null;
    throw err;
  }
}

async function obsBuildPreview() {
  var files = obsBuild();
  const images=new Set();
  for(const f of files)f.content=f.content.replace(/!\[[^\]]*\]\(att:\/\/(att_[a-f0-9]{64})\)/g,(_,id)=>{
    images.add(id);return '![[附件/'+id+'.webp]]';
  });
  var root = obsModuleRoot();
  var modDir = await obsExistingModule(root);
  var baseline = obsBaselineMap(obs.baseline, obsBaselineScope(KEY, obs.vaultId, root));
  var entries = [];
  for (var i = 0; i < files.length; i++) {
    var f = files[i];
    var existing = modDir ? await obsReadPath(modDir, f.path) : null;
    var plan = obsPlanFile(f.content, existing, baseline[f.path] || '');
    entries.push(Object.assign({path: f.path, raw: f.content, existing: existing}, plan));
  }
  return {images:[...images],root: root, entries: entries, taken: files.map(function (f) { return f.path; })};
}

function obsPreviewCounts(entries) {
  var c = {total: entries.length, added: 0, updated: 0, conflict: 0, same: 0};
  entries.forEach(function (e) {
    if (e.kind === 'new') c.added++;
    else if (e.kind === 'update') c.updated++;
    else if (e.kind === 'conflict') c.conflict++;
    else c.same++;
  });
  return c;
}

function obsPlanHtml(plan) {
  var c = obsPreviewCounts(plan.entries);
  var rows = plan.entries.map(function (e, i) {
    var cls = e.kind === 'new' ? 'add' : (e.kind === 'update' ? 'upd' : (e.kind === 'conflict' ? 'err' : 'same'));
    var extra = '';
    if (e.kind === 'conflict') {
      var reason = e.reason === 'non-generated'
        ? '同名文件已存在，且不是网站生成的（没有 STUDY-TRACKER 标记）。首次遇到这种文件不会直接覆盖。'
        : '这个文件的网站生成区域被手动修改过，与最新生成内容不一致。';
      var copy = obsCopyPath(e.path).split('/').pop();
      var snippetNow = String(e.existing || '').slice(0, 700);
      var snippetNext = String(e.write || '').slice(0, 700);
      extra = '<div class="obs-conflict">' +
        '<p class="help">' + esc(reason) + '</p>' +
        '<div class="obs-decisions" role="radiogroup" aria-label="冲突处理方式">' +
          '<label><input type="radio" name="obsDec-' + i + '" value="skip" checked><span>跳过（保留现有文件）</span></label>' +
          '<label><input type="radio" name="obsDec-' + i + '" value="copy"><span>另存副本（写入「' + esc(copy) + '」）</span></label>' +
          '<label><input type="radio" name="obsDec-' + i + '" value="overwrite"><span>确认覆盖</span></label>' +
        '</div>' +
        '<details class="obs-diff"><summary>查看对比预览</summary>' +
          '<div class="obs-diff-grid">' +
            '<div><b>现有文件</b><pre>' + esc(snippetNow) + '</pre></div>' +
            '<div><b>同步后' + (e.legacy ? '（无标记，手写内容会被替换）' : '（保留标记后的手写内容）') + '</b><pre>' + esc(snippetNext) + '</pre></div>' +
          '</div>' +
        '</details>' +
      '</div>';
    } else if (e.kind === 'new') {
      extra = '<div class="help">新文件 · ' + e.raw.length + ' 字符</div>';
    } else if (e.kind === 'update') {
      var keep = /STUDY-TRACKER:END/.test(String(e.existing || ''));
      extra = '<div class="help">只替换网站生成区域' + (keep ? '，标记后的手写内容保留' : '（旧版无标记文件，内容与生成结果一致，升级为带标记格式）') + '</div>';
    }
    return '<div class="obs-plan-row" data-plan-index="' + i + '">' +
      '<span class="obs-tag ' + cls + '">' + esc(e.status) + '</span>' +
      '<div class="obs-plan-txt"><b>' + esc(e.path) + '</b>' + extra + '</div></div>';
  }).join('');
  return '<div class="obs-preview" id="obsPreview">' +
    '<p class="help">同步前先预览：确认后只写有变化的文件。每篇笔记用 <code>STUDY-TRACKER</code> 标记包住网站生成区，标记之后的手写内容会原样保留。</p>' +
    '<div class="obs-counts">' +
      '<span class="obs-chip">共 ' + c.total + ' 篇</span>' +
      (c.added ? '<span class="obs-chip">新增 ' + c.added + '</span>' : '') +
      (c.updated ? '<span class="obs-chip">更新 ' + c.updated + '</span>' : '') +
      (c.conflict ? '<span class="obs-chip obs-chip-warn">冲突 ' + c.conflict + '</span>' : '') +
      (c.same ? '<span class="obs-chip">未变 ' + c.same + '</span>' : '') +
    '</div>' +
    (c.conflict ? '<p class="help obs-warn">有 ' + c.conflict + ' 个冲突需要先选择处理方式（默认跳过，不会覆盖手写内容）。</p>' : '') +
    '<div class="obs-plan-list">' + rows + '</div>' +
  '</div>';
}

/* ---- 同步流程：先预览 ---- */
function obsRunSync() {
  if (rt.busy) return;
  if (!rt.handle) { toast('请先选择 Obsidian 仓库文件夹', 'err'); return; }
  var dir = rt.handle;
  var permP = (typeof dir.requestPermission === 'function')
    ? dir.requestPermission({ mode: 'readwrite' })
    : Promise.resolve('granted');

  permP.then(function (perm) {
    rt.perm = perm || '';
    if (perm !== 'granted') {
      toast('没有写入权限，请重新选择一次仓库文件夹', 'err');
      return null;
    }
    rt.busy = true;
    renderObsidian();
    return obsBuildPreview();
  }).then(function (plan) {
    if (!plan) { rt.busy = false; renderObsidian(); return; }
    rt.busy = false;
    rt.plan = plan;
    renderObsidian();
    openModal({
      title: '同步预览 · Obsidian',
      body: obsPlanHtml(plan),
      foot: '<button type="button" class="btn ghost" data-act="obs-preview-cancel">取消</button>' +
        '<button type="button" class="btn primary" data-act="obs-preview-apply">确认同步</button>'
    });
  }).catch(function (err) {
    rt.busy = false;
    rt.plan = null;
    renderObsidian();
    if (err && (err.name === 'NotFoundError' || err.name === 'NotAllowedError')) {
      rt.handle = null;
      rt.perm = '';
      saveObs();
      toast('仓库文件夹已失效（被移动或删除），请重新选择', 'err');
    } else {
      toast('读取仓库失败：' + ((err && err.message) || err), 'err');
    }
  });
}

function obsCancelPreview() {
  rt.plan = null;
  closeModal();
  renderObsidian();
}

/* ---- 冲突“另存副本”：自动避开已有文件 ---- */
async function obsWriteCopy(modDir, path, content) {
  var base = obsCopyPath(path);
  var p = obsParts(base);
  var stem = p.name.replace(/\.md$/i, '');
  var ext = /\.md$/i.test(p.name) ? '.md' : '';
  for (var n = 1; n < 100; n++) {
    var name = n === 1 ? p.name : stem + ' ' + n + ext;
    var candidate = (p.parts.length ? p.parts.join('/') + '/' : '') + name;
    if (await obsReadPath(modDir, candidate) === null) {
      await obsWritePath(modDir, candidate, content);
      return candidate;
    }
  }
  throw new Error('无法生成唯一的副本文件名');
}

function obsSummarize(log) {
  function count(status) { return log.filter(function (x) { return x.status === status; }).length; }
  return {
    total: log.length,
    added: count('新增'),
    updated: count('更新') + count('覆盖'),
    same: count('未变'),
    skipped: count('跳过'),
    copies: count('副本'),
    conflict: count('冲突'),
    fail: count('失败')
  };
}

async function obsApplyPlan() {
  var plan = rt.plan;
  if (!plan) return;
  var modal = $('#obsPreview');
  var decisions = {};
  plan.entries.forEach(function (e, i) {
    if (e.action !== 'conflict') return;
    var checked = modal ? modal.querySelector('input[name="obsDec-' + i + '"]:checked') : null;
    decisions[i] = checked ? checked.value : 'skip';
  });
  rt.plan = null;
  closeModal();
  if (!rt.handle) { toast('请先选择 Obsidian 仓库文件夹', 'err'); return; }
  var dir = rt.handle;
  rt.busy = true;
  renderObsidian();
  var log = [];
  var scopeKey = obsBaselineScope(KEY, obs.vaultId, plan.root);
  var previous = obsBaselineMap(obs.baseline, scopeKey);
  var baseline = Object.assign({}, previous);
  var changedBlocked = 0;
  try {
    var modDir = await dir.getDirectoryHandle(plan.root, {create: true});
    for(const id of plan.images||[]){
      const path='附件/'+id+'.webp';
      if(await obsReadPath(modDir,path)===null)await obsWritePath(modDir,path,await attachmentBlob(id));
    }
    for (var i = 0; i < plan.entries.length; i++) {
      var e = plan.entries[i];
      var logPath = plan.root + '/' + e.path;
      try {
        // 正式写入前重新读取磁盘：预览后文件可能被手写补充、替换或新建。
        var latest = await obsReadPath(modDir, e.path);
        var changed = latest !== e.existing;
        var fresh = changed ? obsPlanFile(e.raw, latest, previous[e.path] || '') : null;
        if (e.action === 'none') {
          if (!changed) {
            log.push({path: logPath, status: '未变'});
            baseline[e.path] = e.hash;
          } else if (fresh.action === 'none') {
            log.push({path: logPath, status: '未变'});
            baseline[e.path] = fresh.hash;
          } else {
            log.push({path: logPath, status: '冲突', err: '预览后文件已变化，已保留当前内容，请重新同步'});
            changedBlocked++;
          }
          continue;
        }
        if (e.action === 'write') {
          if (!changed) {
            await obsWritePath(modDir, e.path, e.write);
            log.push({path: logPath, status: e.status});
            baseline[e.path] = e.hash;
          } else if (fresh.action === 'write') {
            // 重新计算的方案会保留磁盘上最新的手写尾部。
            await obsWritePath(modDir, e.path, fresh.write);
            log.push({path: logPath, status: fresh.status});
            baseline[e.path] = fresh.hash;
          } else if (fresh.action === 'none') {
            log.push({path: logPath, status: '未变'});
            baseline[e.path] = fresh.hash;
          } else {
            log.push({path: logPath, status: '冲突', err: '预览后文件已变化，已保留当前内容，请重新同步'});
            changedBlocked++;
          }
          continue;
        }
        // 预览时已判定的冲突：按用户选择处理；若确认前磁盘又变化，覆盖决定失效并重新按冲突处理。
        var dec = decisions[i] || 'skip';
        if (dec === 'copy') {
          var copySource = changed ? fresh.write : e.write;
          var copyPath = await obsWriteCopy(modDir, e.path, copySource);
          log.push({path: plan.root + '/' + copyPath, status: '副本'});
        } else if (dec === 'overwrite') {
          if (changed) {
            log.push({path: logPath, status: '冲突', err: '预览后文件已变化，未覆盖，请重新同步'});
            changedBlocked++;
          } else {
            await obsWritePath(modDir, e.path, e.write);
            log.push({path: logPath, status: '覆盖'});
            baseline[e.path] = e.hash;
          }
        } else {
          log.push({path: logPath, status: '跳过'});
          if (previous[e.path]) baseline[e.path] = previous[e.path];
        }
      } catch (err) {
        log.push({path: logPath, status: '失败', err: String((err && err.message) || err)});
      }
    }
    rt.busy = false;
    rt.log = log;
    obs.lastSync = nowMs();
    obs.baseline = obsBaselineWith(obs.baseline, scopeKey, baseline);
    obs.counts = obsSummarize(log);
    saveObs();
    renderObsidian();
    var fail = obs.counts.fail;
    var conflicts = log.filter(function (x) { return x.status === '跳过' || x.status === '副本'; }).length;
    if (fail) toast('同步完成，但有 ' + fail + ' 个文件失败', 'err');
    else if (changedBlocked) toast('有 ' + changedBlocked + ' 个文件在预览后发生变化，已保留当前内容，请重新同步', 'err');
    else if (conflicts) toast('已同步 ' + (log.length - conflicts) + ' 篇；' + conflicts + ' 个冲突按你的选择处理', 'ok');
    else toast('已同步 ' + log.length + ' 篇笔记到 Obsidian', 'ok');
  } catch (err) {
    rt.busy = false;
    renderObsidian();
    if (err && (err.name === 'NotFoundError' || err.name === 'NotAllowedError')) {
      rt.handle = null;
      rt.perm = '';
      saveObs();
      toast('仓库文件夹已失效（被移动或删除），请重新选择', 'err');
    } else {
      toast('同步失败：' + ((err && err.message) || err), 'err');
    }
  }
}

function obsForget() {
  openModal({
    title: '断开 Obsidian 仓库？',
    body: '<div class="help" style="font-size:13px;line-height:1.9">只会忘记这个文件夹的授权，仓库里已经生成的笔记不会被删除。</div>',
    foot: '<button type="button" class="btn ghost" data-act="obs-preview-cancel">取消</button>' +
      '<button type="button" class="btn danger" data-act="obs-forget-ok">断开</button>'
  });
}

function obsForgetOk() {
  rt.handle = null;
  rt.perm = '';
  rt.log = [];
  rt.plan = null;
  obs.vaultName = '';
  obs.vaultId = '';
  saveObs();
  obsKVSet('vault', null).catch(function () { /* 忽略 */ });
  obsKVSet('vaultId', null).catch(function () { /* 忽略 */ });
  closeModal();
  renderObsidian();
  toast('已断开连接', 'ok');
}

export { obsPickVault, obsWriteOne, obsRunSync, obsForget, obsForgetOk, obsApplyPlan, obsCancelPreview };
