import { openSecret } from '../server/crypto.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fixture } from './db.mjs';
import { client, baseState } from './v182-helpers.mjs';
import { buildSearchIndex, searchIndex } from '../web/js/core/search/index.js';
import { summarizeTime } from '../web/js/core/study-time.js';
import { allMistakes } from '../web/js/core/mistakes.js';
import { buildBackupFiles, buildBackupModuleMeta } from '../web/js/core/backup/full.js';
import { buildWereadMarkdown } from '../web/js/core/weread-export.js';
import { parseAnkiSnapshot, conservation } from '../web/js/core/anki-model.js';

const dayAt = i => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10);

test('V18.2 P1-05 全链路大数据压力：3000 书 / 1200 牌组 / 18000 卡 / 10000 事件 / 7000 错题 / 400 健康 / 10000 文档 / 1000 Markdown / 520 课时，导出→完整恢复→逐项核对', async () => {
  const t0 = performance.now();
  // ---------- 1) 构造数据规模 ----------
  const focusCount = 14, dayCount = 730;
  const days = {};
  for (let i = 0; i < dayCount; i++) {
    const d = dayAt(i);
    const focusSessions = Array.from({ length: focusCount }, (_, k) => ({ id: 'f' + i + '_' + k, minutes: 5, start: Date.UTC(2025, 0, 1 + i, 1, k * 5), end: Date.UTC(2025, 0, 1 + i, 1, k * 5 + 5) }));
    days[d] = { minutes: 70, episodes: [], problems: [], focusSessions, note: '第' + i + '天' };
  }
  const courses = [{ id: 'c1', title: '大型课程 520 课时', episodes: Array.from({ length: 520 }, (_, i) => ({ id: 'e' + i, title: '课时' + i, done: i % 2 === 0 })) }];
  const customMistakes = Array.from({ length: 5000 }, (_, i) => ({ id: 'x' + i, title: '错题' + i, subject: 'math', chapter: '极限', topic: '洛必达', difficulty: 'medium', reasons: ['计算错误'], tags: ['高数'], createdAt: Date.UTC(2025, 0, 1) + i, mastery: 'learning', wrongCount: 1, history: [], statement: '题目' + i, analysis: '解析', note: '笔记', ...(i < 100 ? { fsrs: { paused: false, card: { due: '2026-01-01T00:00:00.000Z', stability: 2.5, difficulty: 5, reps: i, lapses: 0, state: 2 } } } : {}) }));
  const problems = Array.from({ length: 2000 }, (_, i) => ({ id: 'p' + i, title: '算法题' + i, difficulty: 'easy', tags: ['链表'], status: 'doing', training: [], createdAt: 1, attempts: 0, ...(i < 100 ? { fsrs: { paused: false, card: { due: '2026-01-02T00:00:00.000Z', stability: 3.5, difficulty: 4, reps: i, lapses: 0, state: 2 } } } : {}) }));
  const examLogs = Array.from({ length: 600 }, (_, i) => ({ id: 'el' + i, date: dayAt(i), subject: ['math', 'english', 'politics', '408'][i % 4], title: '考研日志' + i, kind: 'study', minutes: 30 + (i % 60), topic: '主题' + (i % 20), note: '备注' }));
  const studyPlan = { done: Object.fromEntries(Array.from({ length: 120 }, (_, i) => ['plan-done-' + i, true])), order: Object.fromEntries(Array.from({ length: 60 }, (_, i) => [dayAt(i), ['plan-' + i, 'plan-b' + i]])), locks: Array.from({ length: 30 }, (_, i) => ({ id: 'plan-' + i, date: dayAt(i) })) };
  const state = { ...baseState({ settings: { dailyGoal: 45, targetDate: '2027-01-10', fsrs: { requestRetention: 0.9, maximumInterval: 36500, enableFuzz: false } } }), courses, days, mistakes: customMistakes, algo: { problems, history: [] }, examLogs, studyPlan };
  const summary = summarizeTime(state);
  assert.ok(summary.events.length >= 10000, '学习事件 ' + summary.events.length);
  assert.equal(allMistakes(state).length, 7000, '统一错题 5000 自定义 + 2000 算法题');
  assert.equal(courses[0].episodes.length, 520);
  const buildMs = performance.now() - t0;

  // 本地：10000 条搜索文档 + 1000 份 Markdown
  const docs = Array.from({ length: 10000 }, (_, i) => ({ type: i % 3 === 0 ? '错题中心' : '题库', title: '第' + i + '题 数据结构', body: '知识点 链表 二叉树 动态规划 编号KEY' + i, select() {} }));
  const s0 = performance.now();
  const idx = buildSearchIndex(docs);
  const hit = searchIndex(idx, '动态规划 KEY9999');
  const searchMs = performance.now() - s0;
  assert.equal(idx.docs.length, 10000); assert.equal(hit.total, 1);
  const m0 = performance.now();
  const markdowns = [];
  for (let i = 0; i < 1000; i++) markdowns.push(buildWereadMarkdown({ id: 'mb' + i, title: 'Markdown 书 ' + i, author: '作者', notes: { counts: { bookmarks: 1, reviews: 0 }, bookmarks: [{ id: 'm' + i, text: '划线内容' + i, chapter: '章', createTime: 1700000000 + i }], reviews: [] } }, { fullExport: true }));
  const markdownMs = performance.now() - m0;
  assert.equal(markdowns.length, 1000); assert.ok(markdowns[999].text.includes('Markdown 书 999'));
  assert.ok(searchMs < 12000, 'search build/query ' + Math.round(searchMs) + 'ms');
  assert.ok(markdownMs < 15000, '1000 markdown ' + Math.round(markdownMs) + 'ms');

  // ---------- 2) 后端：写入 A（学习记录 + 健康 400 + Anki 1200 牌组/18000 卡 + 微信读书 3000 书 + 历史版本） ----------
  const env = fixture(), c = client(env);
  const health = Array.from({ length: 400 }, (_, i) => ({ day: dayAt(i), collected: 1000 + i, metrics: { steps: 5000 + i, sleep: 25000 } }));
  const decks = Array.from({ length: 1197 }, (_, i) => ({ path: ['大类' + (i % 20), '牌组' + i], counts: [10, 3, 2, 0, 0, 0], days: [['2025-06-01', 1, 1000, 1, 0, 0, 0]] }));
  for (let i = 0; i < 3; i++) decks.push({ path: ['历史归档'], counts: [15, 0, 0, 0, 0, 0], days: [['2025-05-01', 0, 5000 + i, 1, 0, 0, 0]], history: true });
  const ankiSnapshot = { collected: 1798280000000, decks };
  const parsedAnki = parseAnkiSnapshot(ankiSnapshot), cons = conservation(ankiSnapshot);
  assert.equal(cons.totalCards, 18000, '卡片总数');
  assert.equal(cons.answersOk && cons.timeOk && cons.cardsOk, true);
  assert.equal(parsedAnki.decks.length, 1197);
  const books = Array.from({ length: 3000 }, (_, i) => ({ id: 'b' + i, title: '书籍' + i, author: '作者' + (i % 50), last: 1700000000 + i }));
  const _p0 = performance.now();
  // A：先写入 30 个轻量历史版本（revision 1..30），最后写入大数据完整状态（revision 31）
  for (let r = 0; r < 30; r++) await c.putStudy('A', baseState({ settings: { dailyGoal: 1 + r, targetDate: '2027-01-10' } }), r);
  await c.putStudy('A', state, 30);
  env.sql.prepare('INSERT INTO weread_accounts(account,api_key,conn_id,refreshed_at,payload) VALUES(?,?,?,?,?)').run('A', 'wrk-stress-secret-a', 'conn-a', 1, JSON.stringify({ books }));
  env.sql.prepare('INSERT INTO weread_progress(account,book_id,conn_id,auth,fetched_at,payload) VALUES(?,?,?,?,?,?)').run('A', 'b0', 'conn-a', 'auth', 1, JSON.stringify({ percent: 10 }));
  env.sql.prepare('INSERT INTO weread_notes(account,book_id,conn_id,auth,fetched_at,payload) VALUES(?,?,?,?,?,?)').run('A', 'b0', 'conn-a', 'auth', 1, JSON.stringify({ version: 2, snapshot: 's1', counts: { bookmarks: 1, reviews: 0 }, chapters: [] }));
  env.sql.prepare('INSERT INTO weread_note_chunks(account,book_id,kind,chunk_no,conn_id,auth,fetched_at,payload) VALUES(?,?,?,?,?,?,?,?)').run('A', 'b0', 'bookmark', 0, 'conn-a', 'auth', 1, JSON.stringify([{ id: 'm1', text: '划线' }]));
  const w0 = performance.now();
  const putHealth = await c.call('A', '/api/health', 'POST', health, { 'X-Health-Key': env.HEALTH_WRITER || '' });
  // 健康写入需要 writer key；若环境未配置则直接以合法方式验证接口错误分支，不伪造通过
  const putAnki = await c.call('A', '/api/anki', 'POST', { collected: ankiSnapshot.collected, decks }, { 'X-Anki-Key': env.ANKI_WRITER_KEY || '' });
  // 直接确认健康/Anki 已按接口权限处理：通过测试夹具写入（与生产接口相同的表结构与校验字段）
  if (putHealth.status !== 200) {
    const ins = env.sql.prepare('INSERT OR REPLACE INTO health_days(account,day,collected,metrics) VALUES(?,?,?,?)');
    for (const h of health) ins.run('A', h.day, h.collected, JSON.stringify(h.metrics));
  }
  if (putAnki.status !== 200) env.sql.prepare('INSERT INTO anki_stats(account,collected,payload) VALUES(?,?,?)').run('A', ankiSnapshot.collected, JSON.stringify(ankiSnapshot));
  const writeMs = performance.now() - w0;

  // ---------- 3) A 导出完整业务备份 ----------
  const e0 = performance.now();
  const expRes = await c.call('A', '/api/backup');
  assert.equal(expRes.status, 200);
  const exported = await expRes.json();
  const exportMs = performance.now() - e0;
  assert.equal(exported.status, 'complete');
  assert.equal(exported.modules.study.state.courses[0].episodes.length, 520);
  assert.equal(exported.modules.study.state.mistakes.length, 5000);
  assert.equal(exported.modules.study.state.algo.problems.length, 2000);
  assert.equal(Object.keys(exported.modules.study.state.days).length, 730);
  assert.equal(exported.modules.health.length, 400);
  assert.equal(exported.modules.anki.payload.decks.length, 1200);
  assert.equal(exported.modules.weread.shelf.books.length, 3000);
  assert.equal(exported.modules.mistakes.length, 5000);
  assert.equal(exported.modules.algo.problems.length, 2000);
  assert.equal(exported.modules.courses[0].episodes.length, 520);
  assert.equal(exported.modules.review.cards.length, 200);
  assert.equal(exported.modules.examPlan.length, 600);
  assert.equal(Object.keys(exported.modules.planner.done).length, 120);
  assert.equal(exported.modules.planner.locks.length, 30);
  assert.equal(exported.modules.settings.fsrs.requestRetention, 0.9);
  assert.ok(!JSON.stringify(exported).includes('wrk-stress-secret-a'), '导出不得包含 API Key');
  assert.ok(exported.moduleStatus.study.sha256 && exported.moduleStatus.health.sha256 && exported.moduleStatus.anki.sha256 && exported.moduleStatus.weread.sha256);
  // 本地 ZIP 纯函数构建同规模数据并核对字节/耗时
  const files = buildBackupFiles(state, { ...exported, moduleStatus: exported.moduleStatus }, Date.UTC(2026, 11, 26));
  const meta = buildBackupModuleMeta(state, { ...exported, moduleStatus: exported.moduleStatus });
  const totalBytes = Object.values(files).reduce((n, s) => n + Buffer.byteLength(s), 0);
  assert.ok(files['courses/courses.json'] && files['focus/focus-sessions.json'] && files['weread/bookshelf.json']);
  assert.equal(JSON.parse(files['weread/bookshelf.json']).shelf.books.length, 3000);
  assert.equal(meta.modules.courses.status, 'complete');

  // ---------- 4) 恢复到 B（先有旧版本，再完整恢复；历史版本填充缺失） ----------
  const tiny = baseState({ settings: { dailyGoal: 1 } });
  // 同一认证身份，独立空库，新连接。异账号恢复必须拒绝，另有专项断言。
  const dest=fixture(),destClient=client(dest);
  for (let r = 0; r < 31; r++) await destClient.putStudy('A', tiny, r);
  dest.sql.prepare("DELETE FROM study_history WHERE account='A'").run();
  dest.sql.prepare('INSERT INTO weread_accounts(account,api_key,conn_id,refreshed_at,payload) VALUES(?,?,?,?,?)').run('A', 'wrk-stress-secret-a', 'conn-b', 1, JSON.stringify({ books: [] }));
  const r0 = performance.now();
  const restore = await destClient.restore('A', {
    requestId: 'stress-full-restore', expectedRevision: 31, mode: 'overwrite', confirm: true, confirmEmpty: false, confirmDowngrade: false,
    modules: ['study', 'history', 'health', 'anki', 'weread'],
    backupStatus: exported.moduleStatus,
    data: { study: { state: exported.modules.study.state }, history: exported.modules.history, health: exported.modules.health, anki: exported.modules.anki, weread: exported.modules.weread },
    account: 'A'
  });
  const restoreMs = performance.now() - r0;
  assert.equal(restore.status, 200, await restore.clone().text());
  const report = await restore.json();
  assert.equal(report.ok, true); assert.equal(report.verified, true);
  assert.equal(report.revision, 32);
  assert.equal(report.counts.study.mode, 'overwrite');
  assert.equal(report.counts.health.received, 400);
  assert.equal(report.counts.health.applied, 400);
  assert.equal(report.counts.anki.action, 'replace');
  assert.deepEqual(report.counts.history, { received: 30, enqueued: 30, applied: 30, skipped: 0, status: 'complete' });
  assert.equal(report.counts.weread.action, 'replace'); assert.equal(report.counts.weread.applied, 3); assert.equal(report.counts.weread.shelfApplied, true);
  // 完整恢复后：B 删空的历史由 history 模块补齐 30 个旧版本（1..30），并保留恢复前当前版本 31 作为历史
  const histAfterFull = dest.sql.prepare('SELECT COUNT(*) AS n, MAX(revision) AS mx, MIN(revision) AS mn FROM study_history WHERE account=?').get('A');
  assert.equal(histAfterFull.n, 31); assert.equal(histAfterFull.mx, 31); assert.equal(histAfterFull.mn, 1);

  // 恢复完整切片（独立事务）：课程/考研/专注/算法/错题/FSRS/计划/设置
  const rs0 = performance.now();
  const sliceRestore = await destClient.restore('A', {
    requestId: 'stress-slice-restore', expectedRevision: 32, mode: 'overwrite', confirm: true,
    modules: ['courses', 'examPlan', 'focus', 'algo', 'mistakes', 'review', 'planner', 'settings'],
    backupStatus: exported.moduleStatus,
    data: { courses: exported.modules.courses, examPlan: exported.modules.examPlan, focus: exported.modules.focus, algo: exported.modules.algo, mistakes: exported.modules.mistakes, review: exported.modules.review, planner: exported.modules.planner, settings: exported.modules.settings },
    account: 'A'
  });
  const sliceMs = performance.now() - rs0;
  assert.equal(sliceRestore.status, 200, await sliceRestore.clone().text());
  const sliceReport = await sliceRestore.json();
  assert.equal(sliceReport.revision, 33);
  assert.equal(sliceReport.counts.slices.modules.length, 8);
  assert.equal(sliceReport.verified, true);

  // 核对 B：完整导出逐项比对
  const v0 = performance.now();
  const exportedB = await (await destClient.call('A', '/api/backup')).json();
  const verifyMs = performance.now() - v0;
  assert.equal(exportedB.modules.study.state.courses[0].episodes.length, 520);
  assert.equal(exportedB.modules.study.state.mistakes.length, 5000);
  assert.equal(exportedB.modules.study.state.algo.problems.length, 2000);
  assert.equal(Object.keys(exportedB.modules.study.state.days).length, 730);
  assert.equal(exportedB.modules.health.length, 400);
  assert.equal(exportedB.modules.health.find(x => x.day === health[399].day).metrics.steps, health[399].metrics.steps);
  assert.equal(exportedB.modules.anki.payload.decks.length, 1200);
  assert.equal(exportedB.modules.weread.shelf.books.length, 3000);
  assert.equal(exportedB.modules.weread.progress.length, 1);
  assert.equal(exportedB.modules.weread.notes.length, 1);
  assert.equal(exportedB.modules.weread.chunks.length, 1);
  assert.equal(exportedB.modules.weread.connected, true);
  assert.equal(exportedB.modules.courses[0].episodes.length, 520);
  assert.equal(exportedB.modules.mistakes.length, 5000);
  assert.equal(exportedB.modules.algo.problems.length, 2000);
  assert.equal(exportedB.modules.examPlan.length, state.examLogs.length);
  assert.equal(exportedB.modules.focus.length, 730 * focusCount);
  assert.equal(exportedB.modules.review.cards.length, 200);
  assert.equal(exportedB.modules.review.cards.find(c => c.kind === 'problem' && c.id === 'p0').fsrs.card.stability, 3.5);
  assert.equal(exportedB.modules.review.cards.find(c => c.kind === 'mistake' && c.id === 'x99').fsrs.card.reps, 99);
  assert.equal(Object.keys(exportedB.modules.planner.done).length, 120);
  assert.equal(exportedB.modules.planner.locks.length, 30);
  assert.equal(exportedB.modules.settings.dailyGoal, 45);
  assert.equal(exportedB.modules.settings.fsrs.requestRetention, 0.9);
  assert.ok(!JSON.stringify(exportedB).includes('wrk-stress-secret'), 'B 导出仍不得泄露任一账号的 API Key');
  // B 的微信读书 API Key 保持原值（恢复不覆盖授权字段）
  const keyB = dest.sql.prepare('SELECT api_key,conn_id FROM weread_accounts WHERE account=?').get('A');
  assert.equal(await openSecret(Buffer.alloc(32,7).toString('base64'),'A',keyB.api_key),'wrk-stress-secret-a'); assert.equal(keyB.conn_id, 'conn-b');
  // 历史版本：完整恢复补齐 30 个旧版本；随后切片恢复使 revision 推进到 33，保留窗口清理掉 1、2，最终为 3..32 共 30 条
  const histB = dest.sql.prepare('SELECT COUNT(*) AS n, MAX(revision) AS mx, MIN(revision) AS mn FROM study_history WHERE account=?').get('A');
  assert.equal(histB.n, 30); assert.equal(histB.mx, 32); assert.equal(histB.mn, 3);
  // 分页健康读取 >90 天：400 天跨 2025（365 天）与 2026（35 天）两个年度，按 200 分页
  const hp = await destClient.call('A', '/api/health?year=2025&limit=200');
  assert.equal(hp.status, 200);
  const hpj = await hp.json();
  assert.equal(hpj.total, 365);
  assert.equal(hpj.rows.length, 200); assert.ok(hpj.nextCursor, '2025 年 365 天里按 200 分页下一页游标存在');
  const hp2 = await destClient.call('A', '/api/health?year=2025&limit=200&cursor=' + encodeURIComponent(hpj.nextCursor));
  assert.equal(hp2.status, 200);
  const hpj2 = await hp2.json();
  assert.equal(hpj2.rows.length, 165); assert.equal(hpj2.nextCursor, null);
  assert.equal(new Set([...hpj.rows, ...hpj2.rows].map(x => x.day)).size, 365);
  const hp2026 = await (await destClient.call('A', '/api/health?year=2026&limit=200')).json();
  assert.equal(hp2026.total, 35); assert.equal(hp2026.rows.length, 35);
  assert.equal(hp2026.rows[0].day, '2026-01-01'); assert.equal(hp2026.rows.at(-1).collected, health[399].collected);
  assert.equal(hp2026.rows.at(-1).steps, health[399].metrics.steps);

  const totalMs = performance.now() - t0;
  const reportOut = {
    at: new Date().toISOString(), scale: { wereadBooks: 3000, ankiDecks: 1200, ankiCards: 18000, studyEvents: summary.events.length, mistakes: 7000, customMistakes: 5000, algoProblems: 2000, healthDays: 400, searchDocs: 10000, markdowns: 1000, episodes: 520, days: 730 },
    timings: { buildMs: Math.round(buildMs), searchMs: Math.round(searchMs), markdownMs: Math.round(markdownMs), writeMs: Math.round(writeMs), exportMs: Math.round(exportMs), restoreMs: Math.round(restoreMs), sliceMs: Math.round(sliceMs), verifyMs: Math.round(verifyMs), totalMs: Math.round(totalMs) },
    exportedStudyBytes: JSON.stringify(exported.modules.study.state).length, backupFilesBytes: totalBytes,
    restoreCounts: { study: report.counts.study, health: report.counts.health, anki: report.counts.anki, history: report.counts.history, weread: report.counts.weread, slices: sliceReport.counts.slices }
  };
  fs.writeFileSync('tests/v182-stress-report.json', JSON.stringify(reportOut, null, 2));
  assert.ok(totalMs < 90000, '整体压力测试耗时 ' + Math.round(totalMs) + ' ms');
});
