import { scopeAccount } from '../../core/account-scope.js';
import { esc, toast, dstr } from '../../core/util.js';
import { s, readingApi } from './api.js';
import { paintWeRead } from './shelf.js';
import { runWereadBatchExport, collectWereadNotes, buildWereadMarkdown, buildWereadBatchReport } from '../../core/weread-export.js';
import { saveWereadToObsidian } from '../../features/weread-export.js';
import { download } from '../../features/backup.js';
import { openModal } from '../../ui/modal.js';

/* ========== V16-02 批量/增量导出：按账号记录逐书上次成功导出时间 ========== */
function batchBookKey(account){
  return 'study-tracker/weread-export-times/' + scopeAccount(account || '');
}
function currentBatchAccount(){ return (typeof document !== 'undefined' && document.documentElement) ? (document.documentElement.dataset.account || '') : ''; }
function batchTimes(){
  try { var v = JSON.parse(localStorage.getItem(batchBookKey(currentBatchAccount())) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
}
function saveBatchTimes(map){
  try { localStorage.setItem(batchBookKey(currentBatchAccount()), JSON.stringify(map || {})); } catch { /* 存储不可用时仅影响增量时间 */ }
}
let fflateP = null;
function loadFflateWeread(){
  if (fflateP) return fflateP;
  fflateP = new Promise(function (resolve, reject) {
    if (globalThis.fflate) return resolve(globalThis.fflate);
    var sc = document.createElement('script');
    sc.src = '/vendor/fflate.js';
    sc.onload = function () { sc.remove(); globalThis.fflate ? resolve(globalThis.fflate) : reject(new Error('压缩组件不可用')); };
    sc.onerror = function () { sc.remove(); reject(new Error('无法加载本地压缩组件')); };
    document.head.appendChild(sc);
  });
  try { return fflateP; } catch (e) { fflateP = null; throw e; }
}
function batchProgressHtml(b){
  if (!b) return '';
  var status = b.running
    ? '正在' + (b.mode === 'incremental' ? '增量' : '批量') + '导出（' + (b.kind === 'obs' ? 'Obsidian' : 'Markdown ZIP') + '）：' + (b.done || 0) + ' / ' + (b.total || 0) + ' 本' + (b.current ? ' · 当前《' + b.current + '》' : '') + ' · 进度 ' + (b.percent || 0) + '%'
    : (b.cancelled ? '导出已取消（已完成部分有效）：' : '导出完成：') + '成功 ' + (b.succeeded || 0) + ' · 跳过 ' + ((b.skipped || []).length) + ' · 失败 ' + ((b.failed || []).length) + ' / 共 ' + (b.total || 0) + ' 本';
  return '<div class="card wr-batch" id="wrBatchArea" role="status">' +
    '<div class="wr-batch-head"><b>微信读书批量导出</b><span class="hint">按快照一致性逐书合并全部分页；失败书籍不写入增量时间，下次增量会重试。</span></div>' +
    '<progress id="wrBatchBar" max="100" value="' + (b.percent || 0) + '" style="width:100%"></progress>' +
    '<div id="wrBatchText" class="help">' + esc(status) + '</div>' +
    '<div class="wr-batch-actions">' +
    (b.running ? '<button class="btn sm" data-act="wr-batch-cancel">取消导出</button>' : '<button class="btn sm" data-act="wr-batch-report">查看导出报告</button>') +
    '</div></div>';
}
function batchStatusLine(b){
  return b.running
    ? '正在' + (b.mode === 'incremental' ? '增量' : '批量') + '导出：' + (b.done || 0) + ' / ' + (b.total || 0) + ' 本' + (b.current ? ' · 当前《' + b.current + '》' : '') + ' · 进度 ' + (b.percent || 0) + '%'
    : (b.cancelled ? '导出已取消（已完成部分有效）：' : '导出完成：') + '成功 ' + (b.succeeded || 0) + ' · 跳过 ' + ((b.skipped || []).length) + ' · 失败 ' + ((b.failed || []).length) + ' / 共 ' + (b.total || 0) + ' 本';
}
function updateBatchUi(){
  var b = s.batch; if (!b) return;
  var bar = document.getElementById('wrBatchBar'); if (bar) bar.value = b.percent || 0;
  var txt = document.getElementById('wrBatchText'); if (txt) txt.textContent = batchStatusLine(b);
}
async function runWereadBatch(kind, incremental){
  if (s.batch && s.batch.running) { toast('已有批量导出正在执行','err'); return; }
  var books = (s.books || []).filter(function (b) { return b && b.id; });
  if (!books.length) { toast('当前没有可导出的书籍','err'); return; }
  var times = batchTimes();
  var startedAt = Date.now();
  var job = { running: true, kind: kind, mode: incremental ? 'incremental' : 'full', done: 0, total: books.length, percent: 0, current: '', failed: [], skipped: [], succeeded: 0, cancelled: false, startedAt: startedAt, report: null };
  s.batch = job;
  if (incremental && !Object.keys(times).length) toast('尚无逐书导出记录，本次将执行完整批量导出并记录时间','ok');
  paintWeRead();
  var zipFiles = {};
  var mdExport = kind === 'md';
  try {
    if (mdExport) { await loadFflateWeread(); }
    var result = await runWereadBatchExport(books, async function (book, opts) {
      if (job.cancelled) { var ce = new Error('用户取消导出'); ce.cancelled = true; throw ce; }
      var collected = await collectWereadNotes(function (offset, limit, extra) {
        return readingApi('?notes=' + encodeURIComponent(book.id) + '&offset=' + offset + '&limit=' + limit + (extra || ''));
      }, { limit: 50, cancel: function () { return job.cancelled; } });
      var full = Object.assign({}, book, { notes: Object.assign({}, book.notes || {}, collected.notes) });
      if (mdExport) {
        var out = buildWereadMarkdown(full, { fullExport: true, since: opts.since });
        if (opts.since > 0 && out.bookmarks === 0 && out.reviews === 0) return { skipped: true, reason: '自上次导出后无新笔记' };
        if(Object.hasOwn(zipFiles,out.filename))throw new Error('书名与导出文件重复，已保留前一份文件');
        zipFiles[out.filename] = out.text;
        return { filename: out.filename, bookmarks: out.bookmarks, reviews: out.reviews };
      }
      var written = await saveWereadToObsidian(full, { fullExport: true, since: opts.since });
      if (!written) throw new Error('写入 Obsidian 失败或未连接仓库');
      return { filename: sanitizeBookName(book) };
    }, {
      kind: kind,
      since: function (book) { return incremental ? (Number(times[book.id]) || 0) : 0; },
      shouldCancel: function () { return job.cancelled; },
      onProgress: function (p) { job.done = p.done; job.percent = p.percent; job.current = p.current; job.succeeded = p.succeeded; job.skipped = resultSkipped(p); updateBatchUi(); }
    });
    // runWereadBatchExport 返回后才拿到完整 skipped/failed；写回进度状态。
    job.done = result.done; job.percent = result.percent; job.current = '';
    job.succeeded = result.succeeded; job.failed = result.failed; job.skipped = result.skipped; job.cancelled = result.cancelled; job.running = false;
    // 仅在完成压缩、成功发起下载后更新 Markdown 增量时间。
    job.report = buildWereadBatchReport(result, { mode: job.mode, kind: kind, at: Date.now() });
    if (mdExport && result.results.length) {
      var zipped = globalThis.fflate.zipSync(Object.fromEntries(Object.entries(zipFiles).map(function (kv) { return [kv[0], globalThis.fflate.strToU8(kv[1])]; })), { level: 6 });
      if(!download('微信读书笔记批量导出-' + (incremental ? '增量-' : '') + dstr(new Date()) + '.zip', new Blob([zipped], { type: 'application/zip' }), 'application/zip'))throw new Error('无法发起下载，增量进度未更新');
      if(!result.cancelled){
        for(const item of result.results)times[item.bookId]=startedAt;
        saveBatchTimes(times);
      }
    }
    paintWeRead();
    showBatchReport(job);
  } catch (e) {
    job.running = false; job.cancelled = !!e.cancelled;
    job.failed = (job.failed || []).concat([{ bookId: '', title: '批量任务', error: e.message || String(e) }]);
    job.report = buildWereadBatchReport(job, { mode: job.mode, kind: kind, at: Date.now() });
    paintWeRead();
    toast('批量导出未完成：' + (e.message || e), 'err');
    showBatchReport(job);
  }
}
function resultSkipped(p){ return p && p.skipped != null ? p.skipped : (s.batch ? (s.batch.skipped || []).length : 0); }
function sanitizeBookName(book){ return String(book && book.title || '未命名书籍').slice(0, 60); }
function showBatchReport(job){
  if (!job) return;
  var b = job; var failed = b.failed || []; var skipped = b.skipped || [];
  openModal({ title: '微信读书批量导出报告', body: '<div class="form-grid">' +
    '<div class="kv"><span>模式 / 格式</span><b>' + esc((b.mode === 'incremental' ? '增量导出' : '批量导出') + ' · ' + (b.kind === 'obs' ? 'Obsidian 仓库' : 'Markdown ZIP')) + '</b></div>' +
    '<div class="kv"><span>结果</span><b>共 ' + (b.total || 0) + ' 本 · 成功 ' + (b.succeeded || 0) + ' · 跳过 ' + skipped.length + ' · 失败 ' + failed.length + (b.cancelled ? ' · 已取消' : '') + '</b></div>' +
    (skipped.length ? '<details class="study-detail" open><summary>跳过明细（' + skipped.length + '）</summary><div class="restore-conflicts">' + skipped.map(function (x) { return '<div><b>' + esc(x.title || x.bookId) + '</b> <small>' + esc(x.reason || '') + '</small></div>'; }).join('') + '</div></details>' : '') +
    (failed.length ? '<details class="study-detail" open><summary>失败明细（' + failed.length + '）</summary><div class="restore-conflicts">' + failed.map(function (x) { return '<div><b>' + esc(x.title || x.bookId) + '</b> <small>' + esc(x.error || '') + '</small></div>'; }).join('') + '</div></details>' : '') +
    '<p class="help">失败或取消的书籍不会更新逐书增量时间，下次增量导出会重试；报告同时写入导出记录说明。API Key 不进入任何导出文件。</p>' +
    '</div>', foot: '<button class="btn primary" data-act="close-modal">关闭</button>' });
}

export { batchProgressHtml, runWereadBatch, updateBatchUi, showBatchReport };
