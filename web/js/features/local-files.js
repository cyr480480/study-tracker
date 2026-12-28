/* =========================================================
 * 本地文件 / 文件夹：IndexedDB 存取、blob 预览、文件夹列表弹窗
 * 由 legacy/split.mjs 从原 app.js 按行切分而来，函数体未改写
 * =======================================================*/
import { esc, toast } from '../core/util.js';
import { openModal } from '../ui/modal.js';

/* ---------------- 资源库 · 本地文件存储（IndexedDB） ---------------- */
var FILE_DB = 'study-tracker-files';
var FILE_STORE = 'blobs';
var fileDBPromise = null;

function fileDB() {
  if (fileDBPromise) return fileDBPromise;
  fileDBPromise = new Promise(function (resolve, reject) {
    if (!window.indexedDB) { reject(new Error('当前浏览器不支持本地文件存储')); return; }
    var req = window.indexedDB.open(FILE_DB, 1);
    req.onupgradeneeded = function () {
      if (!req.result.objectStoreNames.contains(FILE_STORE)) req.result.createObjectStore(FILE_STORE);
    };
    req.onsuccess = function () { resolve(req.result); };
    req.onerror = function () { reject(req.error || new Error('本地文件库打开失败')); };
  });
  return fileDBPromise;
}

function idbPut(id, payload) {
  return fileDB().then(function (db) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(FILE_STORE, 'readwrite');
      payload.savedAt = Date.now();
      tx.objectStore(FILE_STORE).put(payload, id);
      tx.oncomplete = function () { resolve(); };
      tx.onerror = function () { reject(tx.error || new Error('保存本地文件失败')); };
      tx.onabort = function () { reject(tx.error || new Error('保存本地文件被中断')); };
    });
  });
}

function idbGet(id) {
  return fileDB().then(function (db) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(FILE_STORE, 'readonly');
      var req = tx.objectStore(FILE_STORE).get(id);
      req.onsuccess = function () { resolve(req.result || null); };
      req.onerror = function () { reject(req.error); };
    });
  });
}

function removeLocalFiles(id) {
  return fileDB().then(function (db) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(FILE_STORE, 'readwrite');
      var store = tx.objectStore(FILE_STORE);
      if (id === undefined) store.clear();
      else store.delete(id);
      tx.oncomplete = function () { resolve(); };
      tx.onabort = tx.onerror = function () { reject(tx.error); };
    });
  });
}

function idbDel(id) {
  if (!id) return;
  return removeLocalFiles(id).catch(function () { toast('本地副本删除失败', 'err'); });
}

function clearLocalFiles() {
  return removeLocalFiles();
}

function fmtSize(n) {
  n = Number(n) || 0;
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
  return (n / 1024 / 1024 / 1024).toFixed(2) + ' GB';
}

// 用 blob URL 在新标签预览（PDF/图片/文本/音视频浏览器原生支持）
function openBlobInTab(blob, name) {
  if (!blob) { toast('文件内容缺失', 'err'); return; }
  var url = URL.createObjectURL(blob);
  var win = null;
  try { win = window.open(url, '_blank'); } catch (_e) { win = null; }
  if (!win) {
    // 弹窗被拦截：退化为下载到本地，再用系统程序打开
    var a = document.createElement('a');
    a.href = url;
    a.download = name || 'file';
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast('浏览器拦截了新窗口，已改为下载文件', 'ok');
  }
  setTimeout(function () {
    try { URL.revokeObjectURL(url); } catch (_e) { /* 忽略 */ }
  }, 60000);
}

var modalFolder = null;

function openLocalFolder(r, rec) {
  var files = (rec.files || []).slice().sort(function (a, b) {
    return String(a.path || a.name || '').localeCompare(String(b.path || b.name || ''));
  });
  modalFolder = files;
  var rows = files.map(function (f, i) {
    return '<button class="folder-file" data-act="folder-open" data-i="' + i + '">' +
      '<span class="ff-name">' + esc(f.path || f.name || '未命名') + '</span>' +
      '<span class="ff-size">' + fmtSize(f.size) + '</span>' +
      '</button>';
  }).join('');
  openModal({
    title: '文件夹 · ' + (rec.name || r.title) + '（' + files.length + ' 个文件）',
    body: '<div class="folder-list">' + (rows || '<div class="help">这个文件夹是空的</div>') + '</div>',
    foot: '<button class="btn ghost" data-act="close-modal">关闭</button>'
  });
}

// 打开本地资源：单文件直接预览，文件夹弹出文件列表
function openLocalFile(r) {
  idbGet(r.fileKey || r.id).then(function (rec) {
    if (!rec || (!rec.blob && !rec.files)) {
      toast('本地文件不在当前浏览器里（可能来自备份），请编辑该资源重新选择文件', 'err');
      return;
    }
    if (rec.kind === 'folder' || Array.isArray(rec.files)) {
      openLocalFolder(r, rec);
      return;
    }
    openBlobInTab(rec.blob, rec.name || r.fileName);
  }).catch(function (e) {
    toast(e && e.message ? e.message : '打开本地文件失败', 'err');
  });
}
function resetFolderModal() { modalFolder = null; }

function handleFolderOpen(el) {
  var fi = Number(el.getAttribute('data-i'));
  if (modalFolder && modalFolder[fi]) {
    openBlobInTab(modalFolder[fi].blob, modalFolder[fi].name || modalFolder[fi].path);
  }
}

export {
  idbPut, idbDel, clearLocalFiles, fmtSize, openBlobInTab,
  openLocalFolder, openLocalFile, resetFolderModal, handleFolderOpen
};
