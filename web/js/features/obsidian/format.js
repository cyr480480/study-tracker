/* =========================================================
 * Obsidian 同步 · Markdown 细节处理
 *   文件名净化、去重、表格转义、引用块、Front Matter
 * =======================================================*/
import { obs } from './state.js';
import { isLocalRes } from '../library-data.js';
import { fmtSize } from '../local-files.js';

function pad3(n) { n = String(n); while (n.length < 3) n = '0' + n; return n; }

function obsName(s, fb) {
  var n = String(s == null ? '' : s);
  // 这些字符会破坏文件名或 wikilink，统一换成空格
  n = n.replace(/[\\/:*?"<>|#^\[\]]/g, ' ').replace(/[\r\n\t]/g, ' ');
  n = n.replace(/\s+/g, ' ').trim().replace(/^[.\s]+|[.\s]+$/g, '');
  if (n.length > 60) n = n.slice(0, 60).trim();
  return n || (fb || '未命名');
}

function obsUnique(name, used) {
  var base = name, i = 2;
  while (used[name.toLowerCase()]) { name = base + ' ' + i; i++; }
  used[name.toLowerCase()] = true;
  return name;
}

function tc(s) {
  var v = String(s == null ? '' : s).replace(/\r?\n/g, '<br>').replace(/\|/g, '\\|').trim();
  return v || '—';
}

function quote(text) {
  return String(text || '').split(/\r?\n/).map(function (l) { return '> ' + l; }).join('\n');
}

function obsFM(obj) {
  var out = ['---'];
  Object.keys(obj).forEach(function (k) {
    var v = obj[k];
    if (v === null || v === undefined || v === '') return;
    if (Array.isArray(v)) {
      out.push(k + ': [' + v.map(function (x) {
        var s = String(x);
        return /^[^\s,:\]\[#&*!|>'"%@`]+$/.test(s) ? s : JSON.stringify(s);
      }).join(', ') + ']');
    } else if (typeof v === 'number' || typeof v === 'boolean') {
      out.push(k + ': ' + v);
    } else {
      out.push(k + ': ' + JSON.stringify(String(v)));
    }
  });
  out.push('---');
  return out.join('\n');
}

function obsModuleRoot() { return obsName(obs.folder, '学习打卡'); }

function obsWhereRes(r) {
  if (isLocalRes(r)) {
    if (r.folderName) return ' · 文件夹 `' + r.folderName + '`（' + (r.fileCount || 0) + ' 个文件 · ' + fmtSize(r.fileSize) + '，存在网站浏览器里）';
    if (r.fileName) return ' · 文件 `' + r.fileName + '`（' + fmtSize(r.fileSize) + '，存在网站浏览器里）';
    return ' · 还没选文件';
  }
  return r.url ? ' · ' + r.url : '';
}

export {
  pad3, obsName, obsUnique, tc, quote, obsFM, obsModuleRoot, obsWhereRes
};
