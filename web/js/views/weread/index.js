import { s, connectReading, refreshReading, disconnectReading, loadSnapshot, readingApi, fetchReadingProgress } from './api.js';
import { updateReadingList, readingPreview, paintWeRead, renderWeRead } from './shelf.js';
import { $, toast } from '../../core/util.js';
import { showReadingBook, fetchReadingNotes, filterReadingNotes, filterReadingNotesChapter, openLinkedBook } from './detail.js';
import { collectWereadNotes } from '../../core/weread-export.js';
import { exportWereadMarkdown, saveWereadToObsidian } from '../../features/weread-export.js';
import { runWereadBatch, updateBatchUi, showBatchReport } from './batch.js';
import { ui } from '../../core/store.js';

function filterWeRead(value) {
  s.query = value;
  s.limit = 20;
  updateReadingList(s);
}

function handleWeReadAction(act, el) {
  if (act === 'wr-mode') {
    var list = el.dataset.mode === 'list';
    if (!!s.list === list) return;
    s.list = list;
    el.parentNode.querySelectorAll('button').forEach(function (button) {
      button.setAttribute('aria-pressed', String(button === el));
    });
    if ($('#wrPreview')) $('#wrPreview').innerHTML = list ? '' : readingPreview();
    else updateReadingList(s);
  }
  if (act === 'wr-book') showReadingBook(s, Number(el.dataset.index));
  if (act === 'wr-connect') connectReading();
  if (act === 'wr-refresh') refreshReading();
  if (act === 'wr-disconnect') disconnectReading();
  if (act === 'wr-retry') { s.loaded = false; s.error = ''; paintWeRead(); loadSnapshot(); }
// 完整已缓存笔记导出：核对快照、合并全部分页后再交给 Markdown / Obsidian 导出，避免只导出当前显示的 20 条。
async function completeWereadExport(book, kind) {
  if (!book || !book.id) return;
  try {
    var collected = await collectWereadNotes(function (offset, limit, extra) {
      return readingApi('?notes=' + encodeURIComponent(book.id) + '&offset=' + offset + '&limit=' + limit + (extra || ''));
    }, { limit: 50 });
    var index = s.books.indexOf(book);
    var full = Object.assign({}, book, { notes: Object.assign({}, book.notes || {}, collected.notes) });
    var out = kind === 'md' ? exportWereadMarkdown(full, { fullExport: true }) : await saveWereadToObsidian(full, { fullExport: true });
    if (out && index >= 0) {
      s.books[index] = Object.assign(s.books[index], { notes: collected.notes });
      toast('完整导出已核对 ' + collected.pages + ' 页快照一致性', 'ok');
    }
  } catch (e) {
    toast('完整导出失败（未生成不完整文件）：' + (e && e.message ? e.message : e), 'err');
  }
}

  if (act === 'wr-progress') fetchReadingProgress(s, s.books[Number(el.dataset.index)], true);
  if (act === 'wr-export-md') { completeWereadExport(s.books[Number(el.dataset.index)], 'md'); return; }
  if (act === 'wr-export-obs') { completeWereadExport(s.books[Number(el.dataset.index)], 'obs'); return; }
  if (act === 'wr-batch-md') { runWereadBatch('md', false); return; }
  if (act === 'wr-batch-inc') { runWereadBatch('md', true); return; }
  if (act === 'wr-batch-obs') { runWereadBatch('obs', false); return; }
  if (act === 'wr-batch-cancel') { if (s.batch) s.batch.cancelled = true; updateBatchUi(); return; }
  if (act === 'wr-batch-report') { showBatchReport(s.batch); return; }
  if (act === 'wr-notes') fetchReadingNotes(s, s.books[Number(el.dataset.index)], true);
  if (act === 'wr-notes-more') fetchReadingNotes(s, s.books[Number(el.dataset.index)], false, true);
  if (act === 'wr-note-toggle') {
    var card = el.closest('.wr-thought, .wr-mark');
    var text = card && card.querySelector('.wr-note-text');
    if (text) {
      var expanded = text.classList.toggle('expanded');
      el.textContent = expanded ? '收起' : '展开全文';
    }
  }
  if (act === 'wr-filter') { s.filter = el.dataset.filter; s.limit = 20; paintWeRead(); }
  if (act === 'wr-more') { s.limit += 20; updateReadingList(s); }
}

document.addEventListener('visibilitychange', function () {
  if (!document.hidden && ui.view === 'weread') renderWeRead();
});

// 全站搜索按需读取当前书架与已打开书籍的缓存笔记；不下载密钥、不写缓存。
async function wereadSearchDocs() {
  var books = s.books;
  if (!books) {
    try {
      var data = await readingApi('');
      if (data && data.connected && Array.isArray(data.books)) books = data.books;
    } catch { /* 未连接或离线时不阻塞其他模块搜索 */ }
  }
  var out = [];
  (books || []).forEach(function (b, index) {
    if (!b) return;
    var base = [b.author || '', b.title || '微信读书'].filter(Boolean).join(' ');
    out.push({ id: 'wr-book-' + (b.id || index), type: '微信读书', title: b.title || '未命名书籍', body: base, route: 'weread', bookIndex: index, role: 'book' });
    var n = b.notes;
    if (!n) return;
    (n.bookmarks || []).forEach(function (m, j) {
      if (!m || !m.text) return;
      out.push({ id: 'wr-mark-' + (b.id || index) + '-' + (m.id || j), type: '微信读书', title: (b.title || '') + ' · 划线', body: [m.text, m.chapter].filter(Boolean).join(' '), route: 'weread', bookIndex: index, role: 'notes' });
    });
    (n.reviews || []).forEach(function (r, j) {
      if (!r || (!r.content && !r.abstract)) return;
      out.push({ id: 'wr-thought-' + (b.id || index) + '-' + (r.id || j), type: '微信读书', title: (b.title || '') + ' · 想法', body: [r.content, r.abstract, r.chapter].filter(Boolean).join(' '), route: 'weread', bookIndex: index, role: 'notes' });
    });
  });
  return out;
}

// 仅使用当前会话中已读取的笔记，不在首页触发远程读取。
function cachedHighlights(){
  return (s.books||[]).flatMap((book,index)=>{
    const notes=book?.notes;
    return [...(notes?.bookmarks||[]),...(notes?.reviews||[])].map(note=>({
      text:note.text||note.content||note.abstract,title:book.title,route:'weread',
      open:()=>{if(s.books?.[index]===book)showReadingBook(s,index);}
    })).filter(note=>note.text?.trim());
  });
}

export { renderWeRead, handleWeReadAction, filterWeRead, filterReadingNotes, filterReadingNotesChapter, wereadSearchDocs, cachedHighlights, openLinkedBook };
