/* =========================================================
 * 纯函数工具：DOM 选择、转义、日期、数字、提示条
 * 由 legacy/split.mjs 从原 app.js 按行切分而来，函数体未改写
 * =======================================================*/
/* ---------------- 工具 ---------------- */
function $(s, r) { return (r || document).querySelector(s); }
function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
function uid(p) {
  return (p || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function pad2(n) { return n < 10 ? '0' + n : '' + n; }
/* 全站统一按北京时间（Asia/Shanghai，UTC+8，无夏令时）计算日期与时间；
   设备系统时区只影响显示给用户之外的原生 Date 方法，不参与本站日期口径。 */
var BJ_OFFSET = 8 * 60 * 60 * 1000;
function beijingParts(value) {
  var ms = value instanceof Date ? value.getTime() : Number(value == null ? Date.now() : value);
  var d = new Date((Number.isFinite(ms) ? ms : Date.now()) + BJ_OFFSET);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), min: d.getUTCMinutes(), wd: d.getUTCDay() };
}
function dateParts(s) {
  var a = String(s || '').split('-');
  return { y: +a[0] || 1970, m: +a[1] || 1, d: +a[2] || 1 };
}
function dstr(d) {
  var p = beijingParts(d == null ? Date.now() : d);
  return p.y + '-' + pad2(p.m) + '-' + pad2(p.d);
}
function todayStr() { return dstr(Date.now()); }
// 用 UTC 午夜承载纯日期，避免设备时区的夏令时/偏移参与“加一天”运算。
function parseday(s) {
  var p = dateParts(s);
  return new Date(Date.UTC(p.y, p.m - 1, p.d));
}
function dayStartMs(s) {
  var p = dateParts(s);
  return Date.UTC(p.y, p.m - 1, p.d) - BJ_OFFSET;
}
function shiftDay(s, n) {
  var d = parseday(s);
  d.setUTCDate(d.getUTCDate() + n);
  return dstr(d);
}
function weekdayIndex(s) {
  return parseday(s).getUTCDay();
}
function weekdayCn(s) { return '日一二三四五六'.charAt(weekdayIndex(s)); }
function fmtCn(s) {
  var p = dateParts(s);
  return p.y + '年' + p.m + '月' + p.d + '日 星期' + weekdayCn(s);
}
function fmtDate(s) {
  var p = dateParts(s);
  return p.m + '月' + p.d + '日';
}
function hhmm(d) {
  var p = beijingParts(d == null ? new Date() : d);
  return pad2(p.h) + ':' + pad2(p.min);
}
function nf(n) { return Number(n || 0).toLocaleString('zh-CN'); }
function nowMs() { return Date.now(); }
function isUrl(u) { return /^https?:\/\//i.test(String(u || '').trim()); }

function toast(msg, type) {
  var box = $('#toasts');
  var el = document.createElement('div');
  el.className = 'toast ' + (type || '');
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(function () {
    el.style.transition = 'opacity .25s, transform .25s';
    el.style.opacity = '0';
    el.style.transform = 'translateY(6px)';
    setTimeout(function () { el.remove(); }, 260);
  }, 1900);
}

function copyText(text, okMsg) {
  function fallback() {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); toast(okMsg || '已复制'); }
    catch (_e) { toast('复制失败，请手动复制', 'err'); }
    ta.remove();
  }
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).then(function () { toast(okMsg || '已复制'); }, fallback);
  } else fallback();
}
export {
  $, $$, uid, esc,
  pad2, beijingParts, dstr, todayStr, parseday, dayStartMs,
  shiftDay, weekdayIndex, weekdayCn, fmtCn, fmtDate,
  hhmm, nf, nowMs, isUrl,
  toast, copyText
};
