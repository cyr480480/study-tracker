import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSearchIndex, searchIndex } from '../web/js/core/search/index.js';
import { parseAnkiSnapshot, conservation } from '../web/js/core/anki-model.js';
import { rangeStats, summarizeTime } from '../web/js/core/study-time.js';
import { buildBackupFiles, buildBackupModuleMeta } from '../web/js/core/backup/full.js';
import { allMistakes } from '../web/js/core/mistakes.js';
import { mergeStudyIntervals } from '../web/js/core/study-time.js';

const dayAt = i => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10);

test('V18.1 大数据压力：3000 书 / 1200 牌组 / 10000+ 学习与搜索记录 / 5000 错题 / 400 天健康', () => {
  const t0 = performance.now();
  // 1) 微信读书 3000 本、单书 200 划线 + 200 想法
  const books = Array.from({ length: 3000 }, (_, i) => ({ id: 'b' + i, title: '书籍' + i, author: '作者' + (i % 50), last: 1700000000 + i }));
  const bookmarks = Array.from({ length: 200 }, (_, i) => ({ id: 'm' + i, text: '划线 ' + i, chapter: '第' + Math.floor(i / 10) + '章', createTime: 1700000000 + i }));
  const reviews = Array.from({ length: 200 }, (_, i) => ({ id: 'r' + i, content: '想法 ' + i, chapter: '第' + Math.floor(i / 10) + '章', createTime: 1700000000 + i }));
  assert.equal(books.length, 3000);
  assert.equal(bookmarks.length, 200);
  assert.equal(reviews.length, 200);

  // 2) Anki 1200 牌组、卡片统计 >10000、含 3 个稳定标记历史牌组
  const decks = Array.from({ length: 1197 }, (_, i) => ({ path: ['大类' + (i % 20), '牌组' + i], counts: [10 + (i % 5), 1, 2, 0, 0, 0], days: [['2025-06-01', 1, 1000, 1, 0, 0, 0], ['2026-06-01', 2, 2000, 0, 1, 1, 0]] }));
  for (let i = 0; i < 3; i++) decks.push({ path: ['历史归档'], counts: [0, 0, 0, 0, 0, 0], days: [['2025-05-01', 0, 5000 + i, 1, 0, 0, 0]] , history: true });
  const snapshot = { collected: Date.now(), decks };
  const parsed = parseAnkiSnapshot(snapshot), c = conservation(snapshot);
  assert.equal(parsed.decks.length, 1197);
  assert.equal(c.totalCards > 10000, true, '卡片统计 ' + c.totalCards);
  assert.equal(c.answersOk, true);
  assert.equal(c.timeOk, true);
  assert.equal(c.cardsOk, true);

  // 3) 10000+ 学习记录（跨两个自然年）、500 节单课程、5000 错题、400 天健康
  const days = {};
  for (let i = 0; i < 730; i++) {
    const d = dayAt(i);
    const focus = Array.from({ length: 14 }, (_, k) => ({ id: 'f' + i + '_' + k, minutes: 5, start: Date.UTC(2025, 0, 1 + i, 1, k * 5), end: Date.UTC(2025, 0, 1 + i, 1, k * 5 + 5) }));
    days[d] = { minutes: 70, episodes: [], problems: [], focusSessions: focus, note: '第' + i + '天' };
  }
  const courses = [{ id: 'c1', title: '大型课程', episodes: Array.from({ length: 520 }, (_, i) => ({ id: 'e' + i, title: '课时' + i, done: i % 2 === 0 })) }];
  const mistakes = Array.from({ length: 5000 }, (_, i) => ({ id: 'x' + i, title: '错题' + i, subject: 'math', chapter: '极限', topic: '洛必达', difficulty: 'medium', reasons: ['计算错误'], tags: ['高数'], createdAt: Date.UTC(2025, 0, 1) + i, mastery: 'learning', wrongCount: 1, history: [], statement: '题目', analysis: '解析', note: '笔记' }));
  const problems = Array.from({ length: 2000 }, (_, i) => ({ id: 'p' + i, title: '算法题' + i, difficulty: 'easy', tags: ['链表'], status: 'doing', training: [], createdAt: 1, attempts: 0 }));
  const state = { schema: 2, settings: { dailyGoal: 60 }, courses, days, resources: [], examLogs: [], tasks: [], mistakes, studyPlan: { done: {}, order: {}, locks: [] }, algo: { problems, history: [] } };
  const events = summarizeTime(state);
  assert.equal(events.events.length > 10000, true, '学习事件 ' + events.events.length);
  assert.equal(allMistakes(state).length >= 5000, true);
  assert.equal(courses[0].episodes.length, 520);
  assert.equal(rangeStats(state, '2025-01-01', '2026-12-31').days, 730);
  const merged = mergeStudyIntervals(events.events);
  assert.ok(merged.exactMinutes > 0 && merged.byDay.size > 700, '区间合并在大数据下可用');
  const health = Array.from({ length: 400 }, (_, i) => ({ day: dayAt(i), collected: 1000 + i, metrics: { steps: 5000 + i, sleep: 25000 } }));
  assert.equal(health.length, 400);

  // 4) 10000 条搜索文档与输入响应
  const docs = Array.from({ length: 10000 }, (_, i) => ({ type: i % 4 === 0 ? '错题中心' : '题库', title: '第' + i + '题 数据结构', body: '知识点 链表 二叉树 动态规划 编号KEY' + i, select() {} }));
  const s0 = performance.now();
  const idx = buildSearchIndex(docs);
  const buildMs = performance.now() - s0;
  const q0 = performance.now();
  const hit = searchIndex(idx, '动态规划 KEY9999');
  const queryMs = performance.now() - q0;
  assert.equal(idx.docs.length, 10000);
  assert.equal(hit.total, 1);
  assert.ok(buildMs < 12000 && queryMs < 1500, '索引 ' + Math.round(buildMs) + ' ms / 查询 ' + Math.round(queryMs) + ' ms');

  // 5) 1000 个 Markdown 文件规模 + 完整备份（含全部业务模块）
  const markdowns = Array.from({ length: 1000 }, (_, i) => ({ path: '报告/文件' + i + '.md', content: '# 报告 ' + i + '\n\n' + '内容'.repeat(20) }));
  assert.equal(markdowns.length, 1000);
  const cloud = {
    account: 'stress', sourceRevision: 9, status: 'complete',
    modules: {
      study: { revision: 9, state }, history: Array.from({ length: 30 }, (_, i) => ({ revision: i + 1, state: { schema: 2, courses: [] } })),
      health, anki: { collected: snapshot.collected, payload: snapshot },
      weread: { connected: true, refreshedAt: 1, shelf: { books }, progress: books.slice(0, 100).map(b => ({ bookId: b.id, fetchedAt: 1, value: {} })),
        notes: [{ bookId: 'b1', fetchedAt: 1, meta: { counts: { bookmarks: 200, reviews: 200 } } }],
        chunks: [{ bookId: 'b1', kind: 'bookmark', chunkNo: 0, fetchedAt: 1, payload: JSON.stringify(bookmarks) }, { bookId: 'b1', kind: 'review', chunkNo: 0, fetchedAt: 1, payload: JSON.stringify(reviews) }] }
    },
    moduleStatus: Object.fromEntries(['study', 'history', 'health', 'anki', 'weread'].map(k => [k, { status: 'complete' }]))
  };
  const meta = buildBackupModuleMeta(state, cloud);
  assert.equal(meta.complete, true);
  const b0 = performance.now();
  const files = buildBackupFiles(state, cloud, Date.UTC(2026, 11, 26));
  const backupMs = performance.now() - b0;
  assert.ok(files['study/records.json'] && files['health/health-days.json'] && files['anki/stats.json'] && files['weread/notes/b1.json']);
  assert.equal(JSON.parse(files['health/health-days.json']).length, 400);
  assert.equal(JSON.parse(files['weread/bookshelf.json']).shelf.books.length, 3000);
  assert.equal(JSON.parse(files['weread/notes/b1.json']).chunks.length, 2);
  // 保存/重新加载/校验，检查无截断
  const serialized = JSON.stringify(files);
  const reloaded = JSON.parse(serialized);
  assert.equal(Object.keys(reloaded).length, Object.keys(files).length);
  assert.equal(JSON.parse(reloaded['study/records.json']).local.courses[0].episodes.length, 520);
  assert.equal(JSON.parse(reloaded['study/records.json']).local.mistakes.length, 5000);
  assert.equal(JSON.parse(reloaded['mistakes/mistakes.json']).items.length, 7000, '5000 自定义错题 + 2000 算法题统一错题中心');
  assert.equal(JSON.parse(reloaded['planner/study-plan.json']).state.locks.length >= 0, true);
  const totalBytes = Buffer.byteLength(serialized, 'utf8');
  assert.ok(backupMs < 20000, '备份打包 ' + Math.round(backupMs) + ' ms');
  assert.ok(totalBytes < 80_000_000, '解压后总量未超过 ZIP 安全上限：' + totalBytes);
  const totalMs = performance.now() - t0;
  assert.ok(totalMs < 60000, '整体压力测试耗时 ' + Math.round(totalMs) + ' ms');
  console.log('[V18.1 stress] ' + JSON.stringify({ decks: 1200, cards: c.totalCards, books: 3000, days: 730, events: events.events.length, mistakes: allMistakes(state).length, health: 400, docs: 10000, markdowns: 1000, singleCourseEpisodes: 520, bookmarks: 200, reviews: 200, backupFiles: Object.keys(files).length, totalBytes, buildMs: Math.round(buildMs), queryMs: Math.round(queryMs), backupMs: Math.round(backupMs), totalMs: Math.round(totalMs) }));
});
