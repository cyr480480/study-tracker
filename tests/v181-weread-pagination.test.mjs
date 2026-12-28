import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import { fixture } from './db.mjs';
import { collectWereadNotes, buildWereadMarkdown, wereadGeneratedShrink, mergeWereadMarked } from '../web/js/core/weread-export.js';

const root = 'https://tracker.test';
const st = () => ({ schema: 2, settings: {}, courses: [], days: {}, resources: [], examLogs: [], tasks: [], mistakes: [], studyPlan: { done: {}, order: {}, locks: [] }, algo: { problems: [], history: [] } });
const marks = n => Array.from({ length: n }, (_, i) => ({ id: 'm' + i, text: '划线内容 ' + i, chapter: '第' + Math.floor(i / 10) + '章', createTime: 1700000000 + i }));
const reviews = n => Array.from({ length: n }, (_, i) => ({ id: 'r' + i, content: '我的想法 ' + i, abstract: '原文 ' + i, chapter: '第' + Math.floor(i / 10) + '章', createTime: 1700000000 + i }));

// 模拟 /api/weread?notes= 在完整缓存上分页
function fakeCache(bookmarks, reviewList, opts = {}) {
  const snapshot = opts.snapshot || 'snap-1';
  return async (offset, limit) => {
    const b = bookmarks.slice(offset, offset + limit), r = reviewList.slice(offset, offset + limit);
    return { notes: {
      bookmarks: b, reviews: r, counts: { bookmarks: bookmarks.length, reviews: reviewList.length },
      filtered: { bookmarks: bookmarks.length, reviews: reviewList.length, q: '', chapter: '' },
      loaded: { bookmarks: bookmarks.length, reviews: reviewList.length },
      offset, limit, hasMore: bookmarks.length > offset + limit || reviewList.length > offset + limit,
      snapshot: typeof opts.snapshotAt === 'function' ? opts.snapshotAt(offset) : snapshot,
      fetchedAt: 1700000000, cacheWarning: opts.cacheWarning && offset > 0 ? opts.cacheWarning : null
    } };
  };
}

test('V18.1 V16 强制场景：150 划线 / 75 想法，页面仅 20 条时完整导出仍包含全部缓存', async () => {
  const b = marks(150), r = reviews(75);
  const collected = await collectWereadNotes(fakeCache(b, r), { limit: 20 });
  assert.equal(collected.pages, 8);
  assert.equal(collected.notes.bookmarks.length, 150);
  assert.equal(collected.notes.reviews.length, 75);
  assert.equal(collected.complete, true);
  const out = buildWereadMarkdown({ id: 'b1', title: '测试书籍', author: '作者', notes: collected.notes }, { fullExport: true });
  assert.equal(out.bookmarks, 150);
  assert.equal(out.reviews, 75);
  assert.equal((out.text.match(/记录时间：/g) || []).length, 225);
  assert.match(out.text, /完整已缓存笔记导出/);
  assert.match(out.filename, /\.md$/);
});

test('V18.1 V16 分页边界：0/1/19/20/21/39/40/41/199/200 条不漏不重', async () => {
  for (const n of [0, 1, 19, 20, 21, 39, 40, 41, 199, 200]) {
    const b = marks(n), r = reviews(Math.floor(n / 2));
    const c = await collectWereadNotes(fakeCache(b, r), { limit: 20 });
    assert.equal(c.notes.bookmarks.length, n, '划线 ' + n);
    assert.equal(c.notes.reviews.length, Math.floor(n / 2), '想法 ' + n);
    assert.equal(new Set(c.notes.bookmarks.map(x => x.id)).size, n, '不重复 ' + n);
  }
});

test('V18.1 V16 快照变化、缓存降级、取消与重复记录：完整导出失败时不产生不完整成功结果', async () => {
  let page = 0;
  const changing = async (offset, limit) => {
    page++;
    const b = marks(40);
    return { notes: { bookmarks: b.slice(offset, offset + limit), reviews: [], counts: { bookmarks: 40, reviews: 0 }, filtered: { bookmarks: 40, reviews: 0 }, loaded: { bookmarks: 40, reviews: 0 }, offset, limit, hasMore: 40 > offset + limit, snapshot: page > 1 ? 'snap-2' : 'snap-1', fetchedAt: 1 } };
  };
  await assert.rejects(() => collectWereadNotes(changing, { limit: 20 }), /快照|更新/);
  await assert.rejects(() => collectWereadNotes(fakeCache(marks(40), reviews(20), { cacheWarning: '缓存保存失败' }), { limit: 20 }), /缓存保存失败/);
  await assert.rejects(() => collectWereadNotes(fakeCache(marks(40), []), { limit: 20, cancel: () => true }), /用户取消/);
  const dup = [...marks(40), marks(40)[0], marks(40)[1]];
  const dupFetch = async (offset, limit) => {
    const res = await fakeCache(dup, [])(offset, limit);
    res.notes.filtered.bookmarks = 40; res.notes.loaded.bookmarks = 40;
    return res;
  };
  const c = await collectWereadNotes(dupFetch, { limit: 20 });
  assert.equal(c.notes.bookmarks.length, 40, '重复记录按稳定 ID 去重');
});

test('V18.1 V16 Obsidian 保护：第一次 200 条、第二次仅 20 条不得无提示删除其余内容', () => {
  const book = { id: 'b1', title: '测试书籍' };
  const first = buildWereadMarkdown({ ...book, notes: { bookmarks: marks(200), reviews: [], counts: { bookmarks: 200, reviews: 0 } } });
  const merged = mergeWereadMarked('', first.text);
  assert.ok(merged.includes('<!-- STUDY-TRACKER:START -->'));
  const second = buildWereadMarkdown({ ...book, notes: { bookmarks: marks(20), reviews: [], counts: { bookmarks: 20, reviews: 0 } } });
  const shrink = wereadGeneratedShrink(merged, second.text);
  assert.equal(shrink.oldCount, 200);
  assert.equal(shrink.newCount, 20);
  assert.equal(shrink.shrink, true);
  const hand = merged + '\n\n个人手写内容';
  assert.equal(wereadGeneratedShrink(hand, second.text).shrink, true);
  assert.equal(mergeWereadMarked(hand, first.text).includes('个人手写内容'), true, '同量更新保留手写尾段');
  assert.equal(wereadGeneratedShrink('无标记旧文件', first.text).noMarker, true);
});

test('V18.1 V16 真实 Worker 缓存全分页读取：150 划线 / 75 想法与快照一致性', async () => {
  const env = fixture();
  await worker.fetch(new Request(root + '/api/study', { method: 'PUT', headers: { 'oai-authenticated-user-id': 'u', 'X-Study-Account': 'u', 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: 0, state: st() }) }), env);
  const key = 'wrk-v181-export-key-1';
  const auth = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)))).slice(0, 16).map(b => b.toString(16).padStart(2, '0')).join('');
  const now = Date.now();
  env.sql.prepare('INSERT INTO weread_accounts(account,api_key,conn_id,refreshed_at,payload) VALUES(?,?,?,?,?)').run('u', key, 'conn-1', now, JSON.stringify({ books: [{ id: 'b1', title: '测试书籍', author: '作者' }], articles: false, month: null, stats: null }));
  env.sql.prepare('INSERT INTO weread_notes(account,book_id,auth,conn_id,fetched_at,payload) VALUES(?,?,?,?,?,?)').run('u', 'b1', auth, 'conn-1', now, JSON.stringify({ version: 2, snapshot: 'snap-real', counts: { bookmarks: 150, reviews: 75 }, chapters: [] }));
  env.sql.prepare('INSERT INTO weread_note_chunks(account,book_id,kind,chunk_no,auth,conn_id,fetched_at,payload) VALUES(?,?,?,?,?,?,?,?)').run('u', 'b1', 'bookmark', 0, auth, 'conn-1', now, JSON.stringify(marks(150)));
  env.sql.prepare('INSERT INTO weread_note_chunks(account,book_id,kind,chunk_no,auth,conn_id,fetched_at,payload) VALUES(?,?,?,?,?,?,?,?)').run('u', 'b1', 'review', 0, auth, 'conn-1', now, JSON.stringify(reviews(75)));
  const fetchPage = async (offset, limit, extra = '') => {
    const r = await worker.fetch(new Request(root + '/api/weread?notes=b1&offset=' + offset + '&limit=' + limit + extra, { headers: { 'oai-authenticated-user-id': 'u' } }), env);
    assert.equal(r.status, 200);
    return r.json();
  };
  const first = await fetchPage(0, 20);
  assert.equal(first.notes.bookmarks.length, 20, '视图第一页仍只显示 20 条');
  assert.equal(first.notes.snapshot, 'snap-real');
  const collected = await collectWereadNotes(fetchPage, { limit: 50 });
  assert.equal(collected.snapshot, 'snap-real');
  assert.equal(collected.notes.bookmarks.length, 150);
  assert.equal(collected.notes.reviews.length, 75);
  const out = buildWereadMarkdown({ id: 'b1', title: '测试书籍', notes: collected.notes }, { fullExport: true });
  assert.equal((out.text.match(/记录时间：/g) || []).length, 225);
});
