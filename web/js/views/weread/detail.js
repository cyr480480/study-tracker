import { openModal } from '../../ui/modal.js';
import { readingCover, readingBook, readingCaption } from './shelf.js';
import { fetchReadingProgress, readingApi, s, loadSnapshot } from './api.js';
import { $, dstr, esc, toast } from '../../core/util.js';
import { state as study } from '../../core/store.js';
import { fromReading } from '../../core/links.js';
import { addReview } from '../../features/links.js';

function showReadingBook(s, i) {
  var b = s.books[i];
  if (!b) return;
  openModal({
    title: '书籍详情',
    body: `<div class="wr-detail" data-index="${i}">${readingCover(b, i)}<div class="wr-info"><div class="wr-book">${readingBook(b, i)}</div><div class="wr-notes" data-index="${i}">${readingNotesHtml(b, i)}</div></div></div>`,
    foot: '<button class="btn" data-act="close-modal">返回书架</button>'
  });
  if (b.id) {
    fetchReadingProgress(s, b, true);
    fetchReadingNotes(s, b, false);
  }
}

// 只更新变化的进度，避免连续请求让整架书重复入场、重新加载图片。
function updateReadingProgress(state, b) {
  if (!state.books) return;
  var i = state.books.indexOf(b);
  if (i < 0) return;
  var row = $('#wrList .wr-row[data-index="' + i + '"]');
  if (row) row.outerHTML = readingBook(b, i);
  var caption = $('#wrList .wr-slot[data-index="' + i + '"] .wr-caption b');
  if (caption) caption.textContent = readingCaption(b);
  var info = $('#modal.on .wr-detail[data-index="' + i + '"] .wr-book');
  if (info) info.innerHTML = readingBook(b, i);
}

function readingWhen(ts) {
  if (!ts) return '';
  return dstr(new Date(ts > 1e11 ? ts : ts * 1000));
}

function noteTextHtml(text, tag) {
  if (!text) return '';
  var str = String(text), long = str.length > 140;
  return '<' + tag + ' class="wr-note-text' + (long ? ' long' : '') + '">' + esc(str) + '</' + tag + '>' +
    (long ? '<button type="button" class="wr-note-toggle" data-act="wr-note-toggle">展开全文</button>' : '');
}

function readingNotesCounts(n) {
  var c = n && n.counts && typeof n.counts === 'object' ? n.counts : {};
  var loadedB = (n && n.bookmarks || []).length, loadedR = (n && n.reviews || []).length;
  var bookmarks = Number.isFinite(c.bookmarks) ? c.bookmarks : loadedB;
  var reviewsKnown = c.reviewsTotalKnown !== false && Number.isFinite(c.reviews);
  var reviews = reviewsKnown ? c.reviews : null;
  var reviewsAtLeast = Number.isFinite(c.reviewsAtLeast) ? c.reviewsAtLeast : (reviewsKnown ? c.reviews : loadedR);
  return {
    bookmarks: bookmarks,
    reviews: reviews,
    reviewsKnown: reviewsKnown,
    reviewsAtLeast: reviewsAtLeast,
    bookmarksTruncated: !!c.bookmarksTruncated,
    reviewsTruncated: !!c.reviewsTruncated
  };
}

function readingNotesListHtml(b, i) {
  var n = b && b.notes;
  if (!n) return '';
  var out = [];
  if (b.notesLoading) out.push('<p class="help">正在读取完整缓存…</p>');
  if (b.notesError) out.push('<p class="wr-error-line" role="alert">更新失败：' + esc(b.notesError) + '（继续显示上次内容）</p>');
  if (n.cacheWarning) out.push('<p class="wr-error-line" role="alert">' + esc(n.cacheWarning) + '</p>');
  if (b.notesNotice) out.push('<p class="help wr-notes-notice" role="status">' + esc(b.notesNotice) + '</p>');
  if (n.stale) out.push('<p class="wr-error-line">' + esc(n.error || '暂时无法更新，显示上次缓存的笔记。') + '</p>');
  var q = String(b.notesQuery || '').trim(), chapter = b.notesChapter || '';
  var marks = n.bookmarks || [], reviews = n.reviews || [];
  var f = n.filtered || {bookmarks: (n.loaded && n.loaded.bookmarks) || marks.length, reviews: (n.loaded && n.loaded.reviews) || reviews.length};
  if (q || chapter) {
    out.push('<p class="help wr-notes-filter-info">完整缓存筛选：划线 ' + f.bookmarks + ' 条 · 想法 ' + f.reviews + ' 条</p>');
  }
  if (!marks.length && !reviews.length) {
    out.push('<p class="help">' + ((q || chapter) ? '没有匹配的划线或想法。' : '这本书还没有划线或想法。') + '</p>');
  }
  if (reviews.length) {
    out.push('<div class="wr-note-list">' + reviews.map(function (r,j) {
      return '<div class="wr-thought">' + reviewButton(b,r,i,j,'reviews')+ noteTextHtml(r.content, 'p') +
        (r.abstract ? '<blockquote>' + esc(r.abstract) + '</blockquote>' : '') +
        (r.truncated ? '<small class="wr-trunc">原文过长，已截断显示</small>' : '') +
        '<small>' + esc([r.chapter, readingWhen(r.createTime)].filter(Boolean).join(' · ')) + '</small></div>';
    }).join('') + '</div>');
  }
  if (marks.length) {
    out.push('<div class="wr-note-list wr-marks">' + marks.map(function (m,j) {
      return '<div class="wr-mark">' + reviewButton(b,m,i,j,'bookmarks')+ noteTextHtml(m.text, 'blockquote') +
        (m.truncated ? '<small class="wr-trunc">划线过长，已截断显示</small>' : '') +
        '<small>' + esc([m.chapter, readingWhen(m.createTime)].filter(Boolean).join(' · ')) + '</small></div>';
    }).join('') + '</div>');
  }
  if (n.hasMore) {
    out.push('<div class="wr-notes-more"><button type="button" class="btn sm" data-act="wr-notes-more" data-index="' + i + '"' +
      (b.notesLoading ? ' disabled' : '') + '>' + (b.notesLoading ? '加载中…' : '加载更多') + '</button>' +
      '<span class="hint">已加载 划线 ' + marks.length + ' 条 · 想法 ' + reviews.length + ' 条</span></div>');
  }
  return out.join('');
}

function readingNotesHtml(b, i) {
  if (!b || !b.id) return '';
  var n = b.notes;
  var cnt = n ? readingNotesCounts(n) : {bookmarks: 0, reviews: 0, reviewsKnown: true, reviewsAtLeast: 0};
  var reviewText = cnt.reviewsKnown ? String(cnt.reviews) : '至少 ' + cnt.reviewsAtLeast;
  var head = '<div class="wr-notes-head"><b>划线 / 想法</b>' +
    (n ? '<span class="hint">划线 ' + cnt.bookmarks + ' · 想法 ' + reviewText + '</span>'
       : '<span class="hint">' + (b.notesLoading ? '读取中…' : '') + '</span>') +
    (n || b.notesError ? '<button type="button" class="btn sm ghost" data-act="wr-notes" data-index="' + i + '"' + (b.notesLoading ? ' disabled' : '') + '>' +
      (b.notesLoading ? '更新中…' : n ? '更新笔记' : '重试') + '</button>' : '') +
    (n ? '<button type="button" class="btn sm ghost" data-act="wr-export-md" data-index="' + i + '" title="导出当前已缓存笔记为 Markdown">导出 Markdown</button>' +
      '<button type="button" class="btn sm ghost" data-act="wr-export-obs" data-index="' + i + '" title="写入已连接的 Obsidian 仓库">导出到 Obsidian</button>' : '') +
  '</div>';
  if (!n) {
    return head + (b.notesError
      ? '<p class="wr-error-line" role="alert">' + esc(b.notesError) + '</p>'
      : '<p class="help">正在读取划线、想法…</p>');
  }
  var out = [];
  var loaded = n.loaded || {bookmarks: (n.bookmarks || []).length, reviews: (n.reviews || []).length};
  if (cnt.bookmarksTruncated || cnt.reviewsTruncated) {
    var pieces = [];
    if (cnt.bookmarksTruncated) pieces.push('划线共 ' + cnt.bookmarks + ' 条，已保留最新 ' + loaded.bookmarks + ' 条');
    if (cnt.reviewsTruncated) {
      pieces.push((cnt.reviewsKnown ? '想法共 ' : '想法至少 ') + cnt.reviewsAtLeast + ' 条，已保留最新 ' + loaded.reviews + ' 条');
    }
    out.push('<p class="wr-trunc">内容较多：' + esc(pieces.join('；')) + '。超出上限的部分请到微信读书查看。</p>');
  }
  var cachedTotal = (loaded.bookmarks || 0) + (loaded.reviews || 0);
  if (!cachedTotal) {
    out.push('<p class="help">这本书还没有划线或想法。</p>');
    return head + out.join('');
  }
  var chapters = Array.isArray(n.chapters) && n.chapters.length ? n.chapters.slice() : [];
  if (!chapters.length) {
    (n.bookmarks || []).concat(n.reviews || []).forEach(function (x) {
      if (x && x.chapter && chapters.indexOf(x.chapter) < 0) chapters.push(x.chapter);
    });
  }
  if (b.notesChapter && chapters.indexOf(b.notesChapter) < 0) b.notesChapter = '';
  out.push('<div class="wr-notes-tools">' +
    '<input id="wrNotesSearch" class="wr-notes-search" type="search" aria-label="搜索完整缓存的划线、想法或章节" placeholder="搜索完整缓存中的划线、想法或章节" value="' + esc(b.notesQuery || '') + '">' +
    '<select id="wrNotesChapter" aria-label="按章节筛选"><option value="">全部章节</option>' +
      chapters.map(function (ch) {
        return '<option value="' + esc(ch) + '"' + (b.notesChapter === ch ? ' selected' : '') + '>' + esc(ch) + '</option>';
      }).join('') +
    '</select>' +
  '</div>');
  out.push('<div class="wr-notes-list-wrap" data-index="' + i + '">' + readingNotesListHtml(b, i) + '</div>');
  return head + out.join('');
}

function updateReadingNotes(state, b) {
  if (!state.books) return;
  var i = state.books.indexOf(b);
  if (i < 0) return;
  var box = $('#modal.on .wr-notes[data-index="' + i + '"]');
  if (box) box.innerHTML = readingNotesHtml(b, i);
}

function updateNotesList(state, b) {
  if (!state.books) return;
  var i = state.books.indexOf(b);
  if (i < 0) return;
  var list = $('#modal.on .wr-notes-list-wrap[data-index="' + i + '"]');
  if (list) list.innerHTML = readingNotesListHtml(b, i);
}

async function fetchReadingNotes(state, b, fresh, more) {
  if (!b || !b.id) return;
  var seq = (b.notesSeq || 0) + 1;
  b.notesSeq = seq;
  var q = String(b.notesQuery || '').trim(), chapter = String(b.notesChapter || '').trim();
  var normQ = q.toLowerCase();
  // 只有当前列表确实对应同一查询条件时才追加下一页，否则从第一页重新取，避免筛选与分页混页。
  var sameContext = !!(b.notes && b.notesContext && b.notesContext.q === normQ && b.notesContext.chapter === chapter);
  var append = !fresh && !!more && sameContext;
  var offset = append ? (b.notes.offset || 0) + (b.notes.limit || 20) : 0;
  var expectedSnapshot = b.notesContext && b.notesContext.snapshot ||
    (b.notes && (b.notes.snapshot || String(b.notes.fetchedAt || ''))) || '';
  var full = fresh || !b.notes;
  b.notesLoading = true;
  b.notesError = '';
  b.notesNotice = '';
  if (full) updateReadingNotes(state, b);
  else updateNotesList(state, b);
  try {
    var query = (q ? '&q=' + encodeURIComponent(q) : '') + (chapter ? '&chapter=' + encodeURIComponent(chapter) : '');
    var r = await readingApi('?notes=' + encodeURIComponent(b.id) + '&offset=' + offset + '&limit=20' + query + (fresh ? '&fresh=1' : ''));
    if (seq !== (b.notesSeq || 0)) return;
    if (!r.notes) throw new Error('暂时没有返回这本书的笔记。');
    var gotQ = String(r.notes.filtered && r.notes.filtered.q || '').toLowerCase();
    var gotChapter = String(r.notes.filtered && r.notes.filtered.chapter || '');
    if (gotQ !== normQ || gotChapter !== chapter) throw new Error('笔记筛选条件已变化，请重试。');
    var gotSnapshot = String(r.notes.snapshot || r.notes.fetchedAt || '');
    var reloaded = false;
    if (append && r.notes.offset > 0 && expectedSnapshot && gotSnapshot && expectedSnapshot !== gotSnapshot) {
      // 前后两页来自不同缓存快照：丢弃本页，保持关键词和章节重新获取第一页。
      var first = await readingApi('?notes=' + encodeURIComponent(b.id) + '&offset=0&limit=20' + query);
      if (seq !== (b.notesSeq || 0)) return;
      if (!first.notes) throw new Error('暂时没有返回这本书的笔记。');
      var firstQ = String(first.notes.filtered && first.notes.filtered.q || '').toLowerCase();
      var firstChapter = String(first.notes.filtered && first.notes.filtered.chapter || '');
      if (firstQ !== normQ || firstChapter !== chapter) throw new Error('笔记筛选条件已变化，请重试。');
      r = first;
      reloaded = true;
      full = true;
      b.notesNotice = '笔记已更新（其他设备已刷新），已重新加载第一页。';
    }
    if (append && !reloaded && r.notes.offset > 0) {
      b.notes = Object.assign({}, b.notes, {
        bookmarks: (b.notes.bookmarks || []).concat(r.notes.bookmarks || []),
        reviews: (b.notes.reviews || []).concat(r.notes.reviews || []),
        offset: r.notes.offset,
        limit: r.notes.limit,
        hasMore: r.notes.hasMore,
        filtered: r.notes.filtered,
        counts: r.notes.counts,
        loaded: r.notes.loaded,
        chapters: Array.isArray(r.notes.chapters) && r.notes.chapters.length ? r.notes.chapters : b.notes.chapters,
        snapshot: r.notes.snapshot,
        fetchedAt: r.notes.fetchedAt
      });
    } else {
      b.notes = r.notes;
      window.dispatchEvent(new Event('weread-updated'));
    }
    b.notesContext = {
      q: normQ, chapter: chapter,
      snapshot: String(r.notes.snapshot || r.notes.fetchedAt || '')
    };
  } catch (e) {
    if (seq !== (b.notesSeq || 0)) return;
    b.notesError = e.message;
    if (e.authExpired) {
      state.authExpired = true;
      state.serverError = e.message;
    }
  }
  b.notesLoading = false;
  if (full || !b.notes) updateReadingNotes(state, b);
  else updateNotesList(state, b);
}

function notesBookFromModal() {
  var box = $('#modal.on .wr-notes[data-index]');
  if (!box || !s.books) return null;
  return s.books[Number(box.dataset.index)] || null;
}

function filterReadingNotes(value) {
  var b = notesBookFromModal();
  if (!b) return;
  b.notesQuery = value;
  fetchReadingNotes(s, b, false, false);
}

function filterReadingNotesChapter(value) {
  var b = notesBookFromModal();
  if (!b) return;
  b.notesChapter = value;
  fetchReadingNotes(s, b, false, false);
}

function linkedReading(ref){
  return study.mistakes.find(m=>m.externalRef?.bookId===ref.bookId&&m.externalRef.noteId===ref.noteId);
}
function reviewButton(book,n,i,j,kind){
  const existing=linkedReading(fromReading(book,n,kind).externalRef);
  return '<button class="btn sm" data-wr-card="'+i+':'+kind+':'+j+'">'+(existing?'已在复习库':'加入复习')+'</button>';
}
document.addEventListener('click',e=>{
  const value=e.target.closest('[data-wr-card]')?.dataset.wrCard;
  if(!value)return;
  const [i,kind,j]=value.split(':'),b=s.books[i],n=b?.notes?.[kind]?.[j];
  if(!n)return;
  const m=fromReading(b,n,kind);
  addReview(m,linkedReading(m.externalRef));
});
async function openLinkedBook(id){
  if(!s.books)await loadSnapshot(true);
  const i=s.books?.findIndex(b=>b.id===id)??-1;
  if(i<0)return toast('书架中未找到该书');
  showReadingBook(s,i);
}

export { updateReadingProgress, showReadingBook, fetchReadingNotes, filterReadingNotes, filterReadingNotesChapter, openLinkedBook };
