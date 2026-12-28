import { toast } from '../../core/util.js';

/* =========================================================
 * Obsidian 同步 · 配置与运行时状态
 *   · 配置（obs）存 localStorage，句柄存独立 IndexedDB
 *   · 运行时状态（rt）集中一份，供写库 / 导出 / 页面共享
 * =======================================================*/
var OBS_KEY = 'study-tracker/obsidian';
var OBS_DB = 'study-tracker-obsidian';
var OBS_STORE = 'kv';
var OBS_TIP = '> [!info] 由「学习打卡」自动生成\n' +
  '> 两条 STUDY-TRACKER 标记之间由网站维护；标记之后写下的个人补充会永久保留。';

function defaultObs() {
  return {
    folder: '学习打卡',
    scope: { detailed:false, overview: true, courses: true, daily: true, algo: true, library: true, mistakes: true, review: true, reports: true },
    lastSync: 0,
    vaultName: '',
    vaultId: '',
    counts: null,
    baseline: {scopes: {}}
  };
}

var obs = (function () {
  var d = defaultObs();
  try {
    var raw = localStorage.getItem(OBS_KEY);
    if (raw) {
      var o = JSON.parse(raw) || {};
      if (o.folder) d.folder = String(o.folder);
      if (o.scope && typeof o.scope === 'object') d.scope = Object.assign(d.scope, o.scope);
      for (const k of ['mistakes','review','reports']) if (o.scope && o.scope[k] === undefined) d.scope[k] = true;
      d.lastSync = Number(o.lastSync) || 0;
      d.vaultName = o.vaultName || '';
      d.vaultId = o.vaultId || '';
      d.counts = o.counts || null;
      // 旧版扁平 baseline 不再复用（缺少账号/仓库/根目录作用域），按无基线处理，首次同步会先预览冲突。
      d.baseline = (o.baseline && typeof o.baseline === 'object' && o.baseline.scopes && typeof o.baseline.scopes === 'object' && !Array.isArray(o.baseline.scopes))
        ? {scopes: o.baseline.scopes}
        : {scopes: {}};
    }
  } catch (_e) { /* 忽略 */ }
  return d;
})();

/* 运行时状态：仓库句柄、权限、同步中标记、本次同步日志。
   拆成多个模块后这里只保留一份对象引用，避免各模块各持一份副本。 */
var rt = { handle: null, perm: '', busy: false, log: [] };

function saveObs() {
  try {
    localStorage.setItem(OBS_KEY, JSON.stringify({
      folder: obs.folder, scope: obs.scope, lastSync: obs.lastSync,
      vaultName: obs.vaultName, vaultId: obs.vaultId, counts: obs.counts, baseline: obs.baseline
    }));
    return true;
  } catch (_e) {
    toast('Obsidian 设置保存失败，请检查浏览器存储空间', 'err');
    return false;
  }
}

function obsHasFSA() {
  return typeof window.showDirectoryPicker === 'function';
}

function obsNewVaultId() {
  return 'vault-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

/* ---- 句柄持久化（单独一个 IndexedDB，避免动到文件库） ---- */
var obsDbPromise = null;
function obsDB() {
  if (obsDbPromise) return obsDbPromise;
  obsDbPromise = new Promise(function (resolve, reject) {
    if (!window.indexedDB) { reject(new Error('浏览器不支持 IndexedDB')); return; }
    var req = window.indexedDB.open(OBS_DB, 1);
    req.onupgradeneeded = function () {
      if (!req.result.objectStoreNames.contains(OBS_STORE)) req.result.createObjectStore(OBS_STORE);
    };
    req.onsuccess = function () { resolve(req.result); };
    req.onerror = function () { reject(req.error || new Error('打开本地存储失败')); };
  });
  return obsDbPromise;
}

function obsKVGet(k) {
  return obsDB().then(function (db) {
    return new Promise(function (resolve) {
      try {
        var tx = db.transaction(OBS_STORE, 'readonly');
        var rq = tx.objectStore(OBS_STORE).get(k);
        rq.onsuccess = function () { resolve(rq.result || null); };
        rq.onerror = function () { resolve(null); };
      } catch (_e) { resolve(null); }
    });
  }).catch(function () { return null; });
}

function obsKVSet(k, v) {
  return obsDB().then(function (db) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(OBS_STORE, 'readwrite');
      tx.objectStore(OBS_STORE).put(v, k);
      tx.oncomplete = function () { resolve(true); };
      tx.onerror = function () { reject(tx.error); };
      tx.onabort = function () { reject(tx.error); };
    });
  });
}

function obsRestoreHandle() {
  if (!obsHasFSA()) return Promise.resolve(false);
  return Promise.all([obsKVGet('vault'), obsKVGet('vaultId')]).then(function (res) {
    var h = res[0];
    if (!h || typeof h.queryPermission !== 'function') return false;
    rt.handle = h;
    obs.vaultName = h.name || obs.vaultName;
    if (typeof res[1] === 'string' && res[1]) {
      obs.vaultId = res[1];
    } else {
      obs.vaultId = obsNewVaultId();
      saveObs();
      obsKVSet('vaultId', obs.vaultId).catch(function () { /* 忽略 */ });
    }
    return h.queryPermission({ mode: 'readwrite' }).then(function (p) {
      rt.perm = p || '';
      return p === 'granted';
    }).catch(function () { return false; });
  }).catch(function () { return false; });
}

export {
  OBS_TIP, obs, rt, saveObs, obsHasFSA, obsNewVaultId, obsKVGet, obsKVSet, obsRestoreHandle
};
