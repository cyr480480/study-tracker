import {remoteRead,invalidate} from '../../core/remote-cache.js';
import { dstr, hhmm, $ } from '../../core/util.js';
import { observeReading } from '../../core/reading-trend.js';
import { ui } from '../../core/store.js';
import { paintWeRead } from './shelf.js';
import { updateReadingProgress } from './detail.js';
import { askConfirm } from '../../ui/modal.js';

var s = {
  loaded: false, loading: false, error: '', connectError: '',
  connected: false, books: null, articles: false, month: null, stats: null,
  refreshedAt: 0, keyHint: '', stale: false, authExpired: false, serverError: '',
  loadedAt: 0, query: '', filter: '全部', limit: 20, list: false, autoRan: false,
  batch: null
};

async function readingApi(path, body) {
  var res, data;
  try {
    if(body||path?.includes('fresh=1'))invalidate('weread');
    res = !path&&!body?await remoteRead('/api/weread'):await fetch('/api/weread' + (path || ''), {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(25000)
    });
    try { data = await res.json(); } catch { data = {}; }
  } catch {
    throw new Error('无法连接本站云端，请检查网络后重试。');
  }
  if (!res.ok) {
    var error = new Error(data.message || (res.status === 401 ? '登录状态已失效，请刷新页面后重新登录。' : '请求未成功，请稍后重试。'));
    error.authExpired = !!data.authExpired || data.error === 'auth';
    throw error;
  }
  return data;
}

function readingStamp(ms) {
  if (!ms) return '—';
  var d = new Date(ms);
  return dstr(d) + ' ' + hhmm(d);
}

function applySnapshot(j) {
  window.dispatchEvent(new Event('weread-updated'));
  observeReading(j);
  s.connected = true;
  s.books = Array.isArray(j.books) ? j.books : [];
  s.articles = !!j.articles;
  s.month = j.month || { seconds: null, days: null, finished: null };
  s.stats = j.stats || null;
  s.refreshedAt = j.refreshedAt || 0;
  s.keyHint = j.keyHint || '';
  s.stale = !!j.stale;
  s.authExpired = !!j.authExpired;
  s.serverError = j.error || '';
  s.error = '';
  s.loaded = true;
  s.loadedAt = Date.now();
  if (!s.autoRan) {
    s.autoRan = true;
    autoFetchProgress();
  }
}

function resetReading() {
  s.connected = false; s.books = null; s.month = null; s.stats = null; s.articles = false;
  s.refreshedAt = 0; s.keyHint = ''; s.stale = false; s.authExpired = false;
  s.serverError = ''; s.autoRan = false; s.query = ''; s.filter = '全部'; s.limit = 20;
  s.connectError = '';
}

function autoFetchProgress() {
  (s.books || []).filter(function (b) { return b.id && b.last && !b.progress; }).slice(0, 3).forEach(function (b) {
    fetchReadingProgress(s, b, false);
  });
}

async function loadSnapshot(silent) {
  if (s.loading) return;
  s.loading = true;
  if (!silent) s.error = '';
  try {
    var data = await readingApi('');
    if (data.connected) applySnapshot(data);
    else { s.connected = false; s.books = null; s.loaded = true; s.loadedAt = Date.now(); }
  } catch (e) {
    s.loaded = true;
    s.error = e.message;
  }
  s.loading = false;
  if (ui.view === 'weread') paintWeRead();
}

async function fetchReadingProgress(state, b, fresh) {
  if (!b || !b.id || b.loading) return;
  if (!fresh && b.progress) return;
  b.loading = true;
  b.error = '';
  updateReadingProgress(state, b);
  try {
    var r = await readingApi('?progress=' + encodeURIComponent(b.id) + (fresh ? '&fresh=1' : ''));
    if (!r.progress) throw new Error('暂时没有返回这本书的进度。');
    b.progress = r.progress;
  } catch (e) {
    b.error = e.message;
    if (e.authExpired && state === s) {
      s.authExpired = true;
      s.serverError = e.message;
      b.loading = false;
      paintWeRead();
      return;
    }
  }
  b.loading = false;
  updateReadingProgress(state, b);
}

async function connectReading() {
  if (s.loading) return;
  var input = $('#wrKey');
  var key = (input ? input.value : '').trim();
  if (!/^wrk-[A-Za-z0-9_-]{4,200}$/.test(key)) {
    s.connectError = '请粘贴以 wrk- 开头的微信读书 API Key。';
    paintWeRead();
    var box = $('#wrKey');
    if (box) box.focus();
    return;
  }
  s.loading = true; s.connectError = ''; s.error = '';
  paintWeRead();
  try {
    var data = await readingApi('', { action: 'connect', key: key });
    s.authExpired = false; s.stale = false; s.serverError = '';
    s.autoRan = false;
    s.query = ''; s.filter = '全部'; s.limit = 20;
    applySnapshot(data);
  } catch (e) {
    s.connectError = e.message;
  }
  s.loading = false;
  paintWeRead();
}

async function refreshReading() {
  if (s.loading) return;
  s.loading = true; s.error = '';
  paintWeRead();
  try {
    var data = await readingApi('', { action: 'refresh' });
    if (data.connected) applySnapshot(data);
    else { s.connected = false; s.books = null; s.loaded = true; }
  } catch (e) {
    s.error = e.message;
  }
  s.loading = false;
  paintWeRead();
}

function disconnectReading() {
  if (s.loading) return;
  askConfirm('断开微信读书连接', '将删除保存在本站云端的 API Key 和书架缓存，之后需要重新粘贴 API Key 才能查看。<br>学习记录不受影响。', async function () {
    s.loading = true; s.error = '';
    try {
      await readingApi('', { action: 'disconnect' });
      resetReading();
      s.loaded = true; s.loadedAt = Date.now();
    } catch (e) {
      s.error = e.message;
    }
    s.loading = false;
    paintWeRead();
  }, '断开连接');
}

export { s, readingApi, fetchReadingProgress, readingStamp, loadSnapshot, connectReading, refreshReading, disconnectReading };
window.addEventListener('study-account-changed',()=>{resetReading();s.loaded=false;s.loadedAt=0;});
