import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBackupFiles, buildBackupModuleMeta, paginateEntries, splitBackupChunks, runPagedBackup, SENSITIVE_SETTING_RE } from '../web/js/core/backup/full.js';
import { segmentPlan, buildAnnualPdf, annualObsidianNote, annualObsidianImageName } from '../web/js/core/annual-export.js';
import { annualReport, annualMarkdown } from '../web/js/core/annual.js';
import { runWereadBatchExport, buildWereadBatchReport, buildWereadMarkdown } from '../web/js/core/weread-export.js';
import { normalizePlan, availableMinutes, generateDayPlan, weekPlan, lockPlanTask, orderPlanTasks, togglePlanTask, planCompletion } from '../web/js/core/plan.js';
import { periodRange, reportAnalytics, autoSummary } from '../web/js/core/analytics.js';
import { rangeStats } from '../web/js/core/study-time.js';
import { scopeAccount, safetyDbName, searchRecentKey, searchIndexMetaKey, syncLeaderKey, syncCachePrefix } from '../web/js/core/account-scope.js';

const sampleState = () => ({
  schema: 2, settings: { dailyGoal: 30, targetDate: '2027-01-10', apiKey: 'SECRET', token: 'TOKEN', fsrs: { mode: 'fsrs', requestRetention: 0.9 } },
  courses: [{ id: 'c1', title: '课程A', episodes: [{ id: 'e1', title: '课时1', done: true, doneAt: '2026-12-20' }] }],
  days: { '2026-12-25': { minutes: 90, note: 'x', episodes: [{ id: 'e1' }], problems: ['p1'], focusSessions: [{ id: 'f1', minutes: 25, start: 1, end: 2 }] } },
  resources: [], examLogs: [{ id: 'l1', subject: 'math', kind: '错题', title: '极限', date: '2026-12-25' }], tasks: [],
  mistakes: [{ id: 'm1', title: '自定义错题', fsrs: { card: { due: '2026-12-30T00:00:00Z' } } }],
  studyPlan: { done: { '2026-12-25': { x: true } }, order: { '2026-12-25': ['x'] }, locks: ['2026-12-25|x'] },
  algo: { problems: [{ id: 'p1', title: '反转链表', fsrs: { card: { due: '2026-12-30T00:00:00Z' } }, training: [] }], history: [{ id: 'h1' }] }
});

test('V18.2 P1-03/P1-04 备份文件：全部业务子模块、非敏感设置、微信读书缓存与旧版兼容字段', async () => {
  const state = sampleState();
  const cloud = {
    account: 'u', sourceRevision: 3, modules: {
      study: { revision: 3, state },
      history: [{ revision: 1, updatedAt: 1000, state: { schema: 2 } }],
      health: [{ day: '2026-12-25', collected: 1, metrics: { steps: 100 } }],
      anki: { collected: 1, payload: { collected: 1, decks: [] } },
      weread: { connected: true, refreshedAt: 5, shelf: { books: [{ id: 'b1', title: '书' }] }, progress: [{ bookId: 'b1', fetchedAt: 1, value: { percent: 10 } }], notes: [{ bookId: 'b1', fetchedAt: 1, meta: { counts: { bookmarks: 1, reviews: 0 } } }], chunks: [{ bookId: 'b1', kind: 'bookmark', chunkNo: 0, fetchedAt: 1, payload: '[]' }] }
    },
    moduleStatus: { study: { status: 'complete', count: 1 }, history: { status: 'complete' }, health: { status: 'complete' }, anki: { status: 'complete' }, weread: { status: 'complete', count: 3 } }
  };
  const meta = buildBackupModuleMeta(state, cloud, 1000);
  assert.equal(meta.version, 2);
  assert.equal(meta.complete, true);
  assert.equal(meta.modules.weread.restorable, true);
  for (const k of ['courses', 'examPlan', 'focus', 'algo', 'mistakes', 'review', 'planner', 'settings']) assert.ok(meta.modules[k], 'include ' + k);
  assert.equal(meta.modules.reports.restorable, false);
  const files = buildBackupFiles(state, cloud, 1000);
  for (const p of ['courses/courses.json', 'exam-plan/exam-logs.json', 'focus/focus-sessions.json', 'algo/problems.json', 'mistakes/mistakes.json', 'review/fsrs.json', 'planner/study-plan.json', 'settings/settings.json', 'weread/bookshelf.json', 'weread/progress.json', 'weread/notes/b1.json']) assert.ok(files[p], 'file ' + p);
  const all = Object.values(files).join('\n');
  assert.ok(!all.includes('SECRET') && !all.includes('"apiKey"') && !all.includes('"token"'));
  assert.deepEqual(JSON.parse(files['courses/courses.json']).map(c => c.id), ['c1']);
  assert.equal(JSON.parse(files['exam-plan/exam-logs.json'])[0].id, 'l1');
  assert.deepEqual(JSON.parse(files['focus/focus-sessions.json'])[0], { id: 'f1', minutes: 25, start: 1, end: 2, day: '2026-12-25' });
  assert.equal(JSON.parse(files['algo/problems.json']).history[0].id, 'h1');
  assert.equal(JSON.parse(files['review/fsrs.json']).settings.requestRetention, 0.9);
  assert.equal(JSON.parse(files['review/fsrs.json']).cards.length, 2);
  assert.deepEqual(JSON.parse(files['planner/study-plan.json']).locks, ['2026-12-25|x']);
  assert.equal(JSON.parse(files['settings/settings.json']).settings.dailyGoal, 30);
  assert.ok(!('apiKey' in JSON.parse(files['settings/settings.json']).settings));
  assert.equal(JSON.parse(files['weread/bookshelf.json']).shelf.books[0].title, '书');
  assert.equal(JSON.parse(files['weread/notes/b1.json']).note.bookId, 'b1');
  assert.equal(JSON.parse(files['weread/notes/b1.json']).chunks.length, 1);
  // mistakes/items 保留统一视图（算法题 + 自定义），兼容旧版 7000 规模测试
  assert.ok(JSON.parse(files['mistakes/mistakes.json']).items.some(x => x.id === 'm1'));
  // 敏感设置正则覆盖常见字段
  for (const k of ['apiKey', 'api_key', 'token', 'accessToken', 'password', 'secret', 'cookie', 'session', 'writerKey', 'authorization']) assert.equal(SENSITIVE_SETTING_RE.test(k), true, k);
  for (const k of ['dailyGoal', 'targetDate', 'fsrs', 'studyPlan']) assert.equal(SENSITIVE_SETTING_RE.test(k), false, k);
});

test('V14-08 大数据备份：分页游标、分块大小、进度回调与取消不产出结果', async () => {
  const entries = Array.from({ length: 105 }, (_, i) => ({ id: i }));
  const p1 = paginateEntries(entries, { cursor: 0, limit: 30 });
  assert.equal(p1.items.length, 30); assert.equal(p1.total, 105); assert.equal(p1.hasMore, true); assert.equal(p1.nextCursor, '30');
  const p2 = paginateEntries(entries, { cursor: p1.nextCursor, limit: 30 });
  assert.equal(p2.items[0].id, 30); assert.equal(p2.offset, 30);
  const last = paginateEntries(entries, { cursor: '90', limit: 30 });
  assert.equal(last.items.length, 15); assert.equal(last.hasMore, false); assert.equal(last.nextCursor, null);
  const big = {}; for (let i = 0; i < 8; i++) big['f' + i + '.json'] = 'x'.repeat(500_000);
  const chunks = splitBackupChunks(big, { chunkBytes: 1_100_000 });
  assert.ok(chunks.length >= 4);
  assert.equal(chunks.reduce((n, c) => n + Object.keys(c.entries).length, 0), 8);
  assert.equal(chunks.every((c, i) => c.index === i && c.total === chunks.length && c.bytes <= 1_100_000), true);
  const progress = [];
  const out = await runPagedBackup({ total: 25, pages: 5, pageSize: 5, onProgress: p => progress.push(p), work: async ({ page }) => { if (page === 2) throw new Error('page-2-fail'); } }).catch(e => e);
  assert.equal(out.message, 'page-2-fail');
  const ok = await runPagedBackup({ total: 25, pageSize: 5, onProgress: p => progress.push(p) });
  assert.equal(ok.pages, 5); assert.equal(ok.processed, 25); assert.equal(ok.percent, 100);
  assert.equal(progress.length >= 2, true); assert.equal(progress.at(-1).percent, 100);
  let checks = 0;
  const cancelled = await runPagedBackup({ total: 40, pageSize: 4, shouldCancel: () => checks >= 3, work: async () => { checks++; } }).catch(e => e);
  assert.equal(cancelled.cancelled, true); assert.equal(cancelled.partial.pagesDone, 3); assert.equal(cancelled.partial.processed, 12);
});

test('V18-03 年度报告导出：1080 长图/1920×1080 横图/分段计划/Markdown/PDF/Obsidian 与隐私组合', () => {
  const state = {
    schema: 2, settings: { targetDate: '2027-01-10' },
    courses: [{ id: 'c1', title: '课程A', archived: true, completedAt: '2026-03-01', episodes: [{ id: 'e1', done: true, doneAt: '2026-03-01' }, { id: 'e2', done: false }] }],
    days: { '2026-03-01': { minutes: 120, episodes: [{ id: 'e1' }], problems: ['p1'] }, '2026-03-02': { minutes: 60, episodes: [], problems: [] } },
    algo: { problems: [{ id: 'p1', title: '反转链表', difficulty: 'easy', status: 'mastered', firstDone: '2026-03-01', training: [{ id: 't1', date: '2026-03-01', minutes: 10, result: '独立完成' }], tags: ['链表'] }], history: [] },
    mistakes: [], resources: [], examLogs: [], tasks: []
  };
  const r = annualReport(state, 2026, { now: Date.parse('2026-12-26T00:00:00Z'), health: [{ day: '2026-03-01', sleep: 28800, score: 80, steps: 6000 }], anki: { decks: [{ path: ['a'], counts: [1, 0, 0, 0, 0, 0], days: [['2026-03-01', 1, 1000, 0, 1, 0, 0]] }] }, weread: null });
  assert.equal(r.year, 2026); assert.equal(r.leap, false); assert.equal(r.overview.totalMinutes, 180);
  // 分段计划：长图 1080×2100，每段 1250 → 2 段；横图仅 1 段
  const longSeg = segmentPlan(1080, 2100, { segmentHeight: 1250 });
  assert.deepEqual(longSeg.map(x => [x.index, x.y, x.height]), [[0, 0, 1250], [1, 1250, 850]]);
  assert.equal(segmentPlan(1920, 1080, { segmentHeight: 1250 }).length, 1);
  assert.equal(segmentPlan(1080, 300, { segmentHeight: 1250 }).length, 1);
  // Markdown 隐私：健康/课程明细可隐藏
  const md = annualMarkdown(r, {});
  assert.ok(md.includes('2026 年度学习报告') && md.includes('累计 180 分钟'));
  assert.ok(md.includes('平均睡眠 8.0 小时') && md.includes('课程A'));
  const mdPrivate = annualMarkdown(r, { health: true, course: true });
  assert.ok(mdPrivate.includes('已按隐私选项隐藏健康信息') && !mdPrivate.includes('平均睡眠'));
  assert.ok(mdPrivate.includes('已按隐私选项隐藏课程与课时明细') && !mdPrivate.includes('课程A'));
  assert.ok(mdPrivate.includes('年度完成课时：已隐藏（隐私选项）'));
  const half = annualMarkdown(r, { health: true, course: false });
  assert.ok(half.includes('课程A') && !half.includes('平均睡眠'));
  // PDF：最小 PDF 嵌入 JPEG，页宽 595.28 等比缩放，xref 偏移有效
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
  const pdf = buildAnnualPdf(jpeg, 1080, 2100);
  const text = new TextDecoder('latin1').decode(pdf);
  assert.ok(text.startsWith('%PDF-1.4'));
  assert.ok(text.includes('/DCTDecode') && text.includes('/Width 1080 /Height 2100'));
  assert.ok(text.includes('/MediaBox [0 0 595.28 1157.49]'));
  assert.ok(text.includes('xref\n0 6\n'));
  const startxref = Number(text.match(/startxref\n(\d+)/)[1]);
  assert.equal(text.slice(startxref, startxref + 4), 'xref');
  assert.equal(text.endsWith('%%EOF\n'), true);
  // 原始 JPEG 字节必须原封不动嵌入（逐字节查找）
  let found = false;
  for (let i = 0; i <= pdf.length - jpeg.length; i++) { let ok = true; for (let j = 0; j < jpeg.length; j++) if (pdf[i + j] !== jpeg[j]) { ok = false; break; } if (ok) { found = true; break; } }
  assert.equal(found, true, 'JPEG bytes embedded');
  // Obsidian 笔记：YAML front matter、隐私标记、附件嵌入
  const imgName = annualObsidianImageName(2026);
  assert.equal(imgName, '年度学习报告-2026-长图.png');
  const note = annualObsidianNote(r, { privacy: { health: true, course: true }, imageName: imgName, now: Date.UTC(2026, 11, 26) });
  assert.equal(note.filename, '年度学习报告-2026.md');
  assert.ok(note.content.startsWith('---\ntitle: "2026 年度学习报告"'));
  assert.ok(note.content.includes('health: hidden') && note.content.includes('course: hidden'));
  assert.ok(note.content.includes('![[attachments/年度学习报告-2026-长图.png]]'));
  assert.ok(!note.content.includes('平均睡眠') && !note.content.includes('课程A'));
  assert.equal(note.attachmentPath, 'attachments/年度学习报告-2026-长图.png');
});

test('V16-02 微信读书批量/增量导出编排：逐书增量时间、失败收集、跳过、取消与报告', async () => {
  const books = [{ id: 'b1', title: '书一' }, { id: 'b2', title: '书二' }, { id: 'b3', title: '书三' }, { id: 'b4', title: '书四' }];
  const times = { b1: 500 };
  const seen = [];
  const progress = [];
  const result = await runWereadBatchExport(books, async (book, opts) => {
    seen.push([book.id, opts.since]);
    if (book.id === 'b2') throw new Error('网络中断');
    if (book.id === 'b3') return { skipped: true, reason: '自上次导出后无新笔记' };
    return { filename: book.id + '.md', bookmarks: 2, reviews: 1 };
  }, { since: b => times[b.id] || 0, onProgress: p => progress.push(p) });
  assert.deepEqual(seen, [['b1', 500], ['b2', 0], ['b3', 0], ['b4', 0]]);
  assert.equal(result.total, 4); assert.equal(result.done, 4); assert.equal(result.succeeded, 2);
  assert.deepEqual(result.failed.map(x => [x.bookId, x.error]), [['b2', '网络中断']]);
  assert.deepEqual(result.skipped.map(x => x.bookId), ['b3']);
  assert.equal(result.results.length, 2);
  assert.deepEqual(progress.map(p => p.percent), [25, 50, 75, 100]);
  const report = buildWereadBatchReport(result, { mode: 'incremental', kind: 'md', at: Date.UTC(2026, 11, 26, 4, 0) });
  assert.ok(report.includes('增量导出') && report.includes('成功：2') && report.includes('失败：1') && report.includes('书二：网络中断') && report.includes('书三：自上次导出后无新笔记'));
  // 取消：第 3 本开始前取消，已完成结果保留
  let calls = 0;
  const cancelled = await runWereadBatchExport(books, async (book) => { calls++; return { filename: book.id + '.md', bookmarks: 1, reviews: 0 }; }, { shouldCancel: () => calls >= 2 });
  assert.equal(cancelled.cancelled, true); assert.equal(cancelled.done, 2); assert.equal(cancelled.succeeded, 2); assert.equal(cancelled.total, 4);
  assert.ok(buildWereadBatchReport(cancelled, { mode: 'full' }).includes('是否取消：是'));
  // 导出内容本身支持 since 过滤并保留缓存截断说明
  const book = { id: 'b1', title: '书一', author: '作者', notes: { counts: { bookmarks: 2, reviews: 1 }, bookmarks: [{ id: 'm1', text: '旧', createTime: 100 }, { id: 'm2', text: '新', createTime: 300 }], reviews: [{ id: 'r1', content: '想法', createTime: 400 }] } };
  const out = buildWereadMarkdown(book, { fullExport: true, since: 200 });
  assert.ok(out.text.includes('新') && !out.text.includes('> 旧') && out.text.includes('想法'));
  assert.equal(out.bookmarks, 1); assert.equal(out.reviews, 1);
});

test('V17-01/P1-04 智能计划：全周不超可用时间、锁定/排序/完成率、延期与跨年', () => {
  const plan = normalizePlan({ examDate: '2027-01-10', weekdayMinutes: 90, weekendMinutes: 180, dailyMax: 100, weights: { math: 50, english: 20, java: 10, algo: 20, anki: 0, reading: 0, politics: 0, '408': 0 } });
  assert.equal(availableMinutes(plan, '2026-12-26'), 100, '周末 180 但受 dailyMax 100 限制');
  assert.equal(availableMinutes(plan, '2026-12-28'), 90);
  const state = {
    schema: 2,
    courses: [{ id: 'c1', examSubject: 'math', episodes: Array.from({ length: 20 }, (_, i) => ({ id: 'e' + i, done: false })) }, { id: 'c2', examSubject: 'english', episodes: Array.from({ length: 10 }, (_, i) => ({ id: 'en' + i, done: false })) }],
    tasks: Array.from({ length: 12 }, (_, i) => ({ id: 't' + i, title: '任务' + i, subject: ['math', 'english', 'java'][i % 3], date: '2026-12-20', done: false })),
    algo: { problems: Array.from({ length: 30 }, (_, i) => ({ id: 'p' + i, title: '题' + i, status: 'review', lastAt: '2026-12-20', training: [] })), history: [] },
    days: {}, studyPlan: { done: {}, order: {}, locks: [] }
  };
  const week = weekPlan(state, plan, '2026-12-21');
  assert.equal(week.length, 7);
  for (const d of week) {
    assert.ok(d.used <= d.available, d.date + ' used ' + d.used + ' > ' + d.available);
    assert.equal(d.tasks.reduce((n, t) => n + t.minutes, 0), d.used);
    assert.equal(d.slack, d.available - d.used);
    assert.ok(d.tasks.every(t => t.minutes > 0));
    assert.equal(d.date >= '2026-12-21' && d.date <= '2026-12-27', true);
  }
  const day = generateDayPlan(state, plan, '2026-12-22');
  assert.equal(day.available, 90);
  // 锁定、排序、完成状态回显
  lockPlanTask(state, '2026-12-22', day.tasks[0].id, true);
  orderPlanTasks(state, '2026-12-22', [day.tasks.at(-1).id, day.tasks[0].id]);
  togglePlanTask(state, '2026-12-22', day.tasks[0].id, true);
  const day2 = generateDayPlan(state, plan, '2026-12-22');
  const lockedTask = day2.tasks.find(t => t.id === day.tasks[0].id);
  assert.equal(lockedTask.locked, true);
  assert.equal(lockedTask.done, true);
  assert.equal(day2.tasks[0].id, day.tasks.at(-1).id, '排序结果按指定顺序在前');
  const completion = planCompletion(day2);
  assert.equal(completion.total, day2.tasks.length); assert.ok(completion.done >= 1); assert.equal(completion.pct, Math.round(completion.done * 100 / completion.total));
  // 休息日/特殊日/跨年
  const rest = normalizePlan({ ...plan, restDays: [2] });
  assert.equal(availableMinutes(rest, '2026-12-22'), 0);
  assert.equal(generateDayPlan(state, rest, '2026-12-22').tasks.length, 0);
  const special = normalizePlan({ ...plan, specialDays: { '2026-12-31': 45 } });
  assert.equal(availableMinutes(special, '2026-12-31'), 45);
  const cross = generateDayPlan(state, { ...plan, examDate: '2027-01-02' }, '2026-12-31');
  assert.equal(cross.examDaysLeft, 2);
  assert.ok(cross.projection && cross.projection.examDate === '2027-01-02');
  // 需求极小时不超需求
  const smallState = { ...state, tasks: [], algo: { problems: [], history: [] }, courses: [{ id: 'c', examSubject: 'math', episodes: [{ id: 'e', done: false }] }] };
  const small = generateDayPlan(smallState, plan, '2026-12-22');
  assert.ok(small.used <= 25, '仅 1 个剩余课时（25 分钟）不应分配 90 分钟：' + small.used);
});

test('V17-03 学习分析统一时间引擎：周期边界、手动+专注不重复、自动总结日/周/月', () => {
  const state = {
    schema: 2,
    days: {
      '2026-12-21': { minutes: 60, episodes: [{ id: 'e1' }], problems: ['p1'], focusSessions: [{ id: 'f1', minutes: 30, start: Date.parse('2026-12-21T09:00:00+08:00'), end: Date.parse('2026-12-21T09:30:00+08:00') }] },
      '2026-12-22': { minutes: 30, episodes: [], problems: [], focusSessions: [] },
      '2026-12-20': { minutes: 40, episodes: [], problems: [], focusSessions: [] }
    },
    tasks: [{ id: 't1', title: 'A', date: '2026-12-21', done: true, subject: 'math' }, { id: 't2', title: 'B', date: '2026-12-22', done: false, subject: 'math' }],
    algo: { problems: [{ id: 'p1', title: '题', firstDone: '2026-12-21', status: 'mastered', training: [{ id: 'tr1', date: '2026-12-21', minutes: 20, result: '独立完成', reason: '' }], tags: ['链表'] }], history: [] },
    mistakes: [{ id: 'm1', title: '错题', createdAt: Date.UTC(2026, 11, 21), mastery: 'mastered', updatedAt: Date.UTC(2026, 11, 21) }]
  };
  assert.deepEqual(periodRange('today', '2026-12-24'), { start: '2026-12-24', end: '2026-12-24', label: '今天' });
  assert.deepEqual(periodRange('yesterday', '2026-12-24').start, '2026-12-23');
  assert.deepEqual(periodRange('7d', '2026-12-24'), { start: '2026-12-18', end: '2026-12-24', label: '最近 7 天' });
  assert.deepEqual(periodRange('30d', '2026-12-24').start, '2026-11-25');
  assert.deepEqual(periodRange('week', '2026-12-24'), { start: '2026-12-21', end: '2026-12-27', label: '本周' });
  assert.deepEqual(periodRange('month', '2026-12-24'), { start: '2026-12-01', end: '2026-12-24', label: '本月' });
  assert.deepEqual(periodRange('year', '2026-12-24'), { start: '2026-01-01', end: '2026-12-24', label: '本年' });
  assert.deepEqual(periodRange('custom', '2026-12-24', { start: '2026-12-20', end: '2026-12-22' }), { start: '2026-12-20', end: '2026-12-22', label: '自定义' });
  assert.deepEqual(periodRange('custom', '2026-12-24', { start: '2026-12-22', end: '2026-12-20' }).label, '最近 7 天', '非法区间回落默认');
  const r = reportAnalytics(state, { kind: '7d', today: '2026-12-24' });
  const range = rangeStats(state, '2026-12-18', '2026-12-24');
  assert.equal(r.overview.minutes, range.minutes, '分析中心与统一时间引擎一致');
  assert.equal(r.overview.focus, range.focusMinutes);
  assert.equal(r.overview.days, range.days);
  assert.equal(r.tasks.done, 1); assert.equal(r.tasks.rate, 50);
  assert.equal(r.completion.episodes, 1); assert.equal(r.completion.algorithms, 1);
  assert.equal(r.completion.mistakesAdded, 1); assert.equal(r.completion.mistakesMastered, 1);
  assert.equal(r.algo.topReasons.length, 0);
  const daily = autoSummary(state, 'daily', { today: '2026-12-24' });
  const weekly = autoSummary(state, 'weekly', { today: '2026-12-24' });
  const monthly = autoSummary(state, 'monthly', { today: '2026-12-24' });
  assert.ok(daily.text.includes('每日学习总结') && daily.text.includes('2026-12-24'));
  assert.ok(weekly.text.includes('每周学习总结') && weekly.text.includes('最近 7 天'));
  assert.ok(monthly.text.includes('每月学习总结') && monthly.text.includes('本月'));
  assert.equal(weekly.report.overview.minutes, r.overview.minutes);
});

test('V16-05/P0-04 账号级本地隔离键：不同账号的搜索历史、索引元数据、同步租约与安全快照库互不复用', () => {
  const a = scopeAccount('alice'), b = scopeAccount('bob'), anon = scopeAccount('');
  assert.notEqual(a, b); assert.equal(anon, 'anonymous');
  assert.equal(scopeAccount('alice'), a, '同账号稳定');
  assert.notEqual(safetyDbName('alice'), safetyDbName('bob'));
  assert.notEqual(searchRecentKey('alice'), searchRecentKey('bob'));
  assert.notEqual(searchIndexMetaKey('alice'), searchIndexMetaKey('bob'));
  assert.notEqual(syncLeaderKey('alice'), syncLeaderKey('bob'));
  assert.notEqual(syncCachePrefix('alice', 'base'), syncCachePrefix('bob', 'base'));
  assert.equal(safetyDbName('a/b?c'), 'study-tracker-safety-' + scopeAccount('a/b?c'));
  const weird = scopeAccount('../../etc/passwd');
  assert.equal(weird.includes('/'), false); assert.equal(weird.includes('\\'), false); assert.equal(/^[A-Za-z0-9._~%-]+$/.test(weird), true);
});
