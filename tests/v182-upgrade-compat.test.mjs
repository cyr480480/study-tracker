import {openSecret} from '../server/crypto.js';
// V18.2 P1-06：V12 → V18.2 跨版本升级兼容测试。
// 模拟 V12 体量数据（728 本书 / 680 牌组 / 7107 卡 / 533 课时等），验证：
// 1) 0000–0009 → 0010 数据库迁移不破坏旧数据；
// 2) V12/V18 旧客户端无 moduleStatus 的旧备份仍可按 legacy 规则安全合并恢复；
// 3) V18.2 新备份保留旧客户端依赖字段，并可完整恢复到新账号；
// 4) 前端核心函数对无 moduleStatus 的旧云端响应给出兼容摘要，不误判为不完整。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fixture } from './db.mjs';
import { client, baseState, backupStatusAll } from './v182-helpers.mjs';
import { buildBackupModuleMeta, buildBackupFiles } from '../web/js/core/backup/full.js';

const dayAt = i => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10);

test('V18.2 P1-06 迁移升级：0000–0009 旧库数据执行 0010 后保留且获得状态机/锁/预览结构', () => {
  const sql = new DatabaseSync(':memory:');
  const names = fs.readdirSync('drizzle').filter(f => /^\d+_.*\.sql$/.test(f)).sort();
  assert.equal(names.filter(name=>Number(name.slice(0,4))<=11).length,12);
  assert.equal(names.length,19);
  assert.equal(names[18],'0018_anki_dispatch.sql');
  assert.equal(names[14],'0014_weread_sealed.sql');
  assert.equal(names[15],'0015_study_archives.sql');
  assert.equal(names[13],'0013_garmin_session.sql');
  assert.equal(names[12],'0012_health_dispatch.sql');
  for (const f of names.slice(0, 10)) sql.exec(fs.readFileSync('drizzle/' + f, 'utf8'));
  // 旧库（仅 0000–0009）已有恢复任务记录
  sql.prepare("INSERT INTO backup_restore_jobs(account,request_id,created_at,status,expected_revision,report) VALUES(?,?,?,?,?,?)")
    .run('legacy-user', 'legacy-req', 1000, 'verified', 7, '{"ok":true}');
  sql.exec(fs.readFileSync('drizzle/' + names[10], 'utf8'));
  sql.exec(fs.readFileSync('drizzle/' + names[11], 'utf8'));
  sql.exec(fs.readFileSync('drizzle/' + names[12], 'utf8'));
  sql.exec(fs.readFileSync('drizzle/' + names[13], 'utf8'));
  assert.ok(sql.prepare("SELECT name FROM sqlite_master WHERE name='garmin_session'").get());
  assert.ok(sql.prepare("SELECT name FROM sqlite_master WHERE name='health_dispatch'").get());
  assert.ok(sql.prepare("SELECT name FROM sqlite_master WHERE name='restore_parts'").get());
  const row = sql.prepare("SELECT * FROM backup_restore_jobs WHERE account='legacy-user' AND request_id='legacy-req'").get();
  assert.equal(row.status, 'verified', '旧任务记录保留');
  assert.equal(row.expected_revision, 7);
  assert.equal(row.modules, null, '新增列对旧记录为 NULL，不破坏旧行');
  const cols = sql.prepare('PRAGMA table_info(backup_restore_jobs)').all().map(x => x.name);
  for (const c of ['modules', 'mode', 'body_hash', 'updated_at', 'finished_at']) assert.ok(cols.includes(c), '缺少新列 ' + c);
  const tables = sql.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(x => x.name);
  for (const t of ['backup_restore_locks', 'backup_restore_previews']) assert.ok(tables.includes(t), '缺少新表 ' + t);
  for (const t of ['study_records', 'study_history', 'health_days', 'anki_stats', 'weread_accounts', 'weread_notes', 'weread_note_chunks', 'weread_request_versions']) assert.ok(tables.includes(t), '旧表 ' + t + ' 仍在');
  for(const f of names.slice(14))sql.exec(fs.readFileSync('drizzle/'+f,'utf8'));
  assert.deepEqual(sql.prepare('PRAGMA table_info(anki_dispatch)').all().map(c=>c.name),['account','sealed','started','run_id']);
  assert.deepEqual(sql.prepare("SELECT * FROM backup_restore_jobs WHERE account='legacy-user' AND request_id='legacy-req'").get(),row);
  sql.close();
});

test('V18.2 P1-06 跨版本大数据：V12 旧体量导出→旧客户端字段兼容→V18.2 完整恢复到新账号→逐项核对', async () => {
  const env = fixture(), c = client(env);
  const episodes = Array.from({ length: 533 }, (_, i) => ({ id: 'ep' + i, title: '第' + (i + 1) + '讲 课时', done: i % 3 === 0 }));
  const mistakes = Array.from({ length: 600 }, (_, i) => ({ id: 'm' + i, title: '错题' + i, subject: 'math', chapter: '极限', topic: '洛必达', difficulty: 'medium', reasons: ['计算错误'], tags: ['高数'], createdAt: Date.UTC(2025, 0, 1) + i, mastery: 'learning', wrongCount: 1, history: [], statement: '题目' + i, analysis: '解析', note: '笔记' }));
  const problems = Array.from({ length: 2000 }, (_, i) => ({ id: 'p' + i, title: '算法题' + i, difficulty: 'easy', tags: ['链表'], status: 'doing', training: [], createdAt: 1, attempts: 0 }));
  const days = {};
  for (let i = 0; i < 120; i++) days[dayAt(i)] = { minutes: 30, episodes: [], problems: [], focusSessions: [{ id: 'f' + i, minutes: 15, start: 1, end: 2 }], note: '第' + i + '天' };
  const examLogs = Array.from({ length: 50 }, (_, i) => ({ id: 'ex' + i, date: dayAt(i), subject: ['math', 'english', 'politics', '408'][i % 4], title: '考研' + i, kind: 'study', minutes: 20 }));
  // 旧版 V12 数据：schema=2（与 V12 客户端写入结构一致，但缺少后续版本新增的可选字段）
  const legacyState = { ...baseState({ settings: { dailyGoal: 5, targetDate: '2027-01-10' } }), courses: [{ id: 'c533', title: '533 节大型课程', episodes }], days, mistakes, examLogs, algo: { problems, history: [] } };
  await c.putStudy('A', legacyState, 0);
  await c.putStudy('A', { ...legacyState, settings: { ...legacyState.settings, dailyGoal: 6 } }, 1);

  // 微信读书 728 本书 + 进度/笔记/分块
  const books = Array.from({ length: 728 }, (_, i) => ({ id: 'wb' + i, title: '书籍' + i, author: '作者' + (i % 30), last: 1700000000 + i }));
  env.sql.prepare('INSERT INTO weread_accounts(account,api_key,conn_id,refreshed_at,payload) VALUES(?,?,?,?,?)').run('A', 'wrk-compat-secret-a', 'conn-a', 1, JSON.stringify({ books }));
  env.sql.prepare('INSERT INTO weread_progress(account,book_id,conn_id,auth,fetched_at,payload) VALUES(?,?,?,?,?,?)').run('A', 'wb0', 'conn-a', 'auth', 1, JSON.stringify({ percent: 42 }));
  env.sql.prepare('INSERT INTO weread_notes(account,book_id,conn_id,auth,fetched_at,payload) VALUES(?,?,?,?,?,?)').run('A', 'wb0', 'conn-a', 'auth', 1, JSON.stringify({ version: 2, snapshot: 'v1', counts: { bookmarks: 1, reviews: 0 }, chapters: [] }));
  env.sql.prepare('INSERT INTO weread_note_chunks(account,book_id,kind,chunk_no,conn_id,auth,fetched_at,payload) VALUES(?,?,?,?,?,?,?,?)').run('A', 'wb0', 'bookmark', 0, 'conn-a', 'auth', 1, JSON.stringify([{ id: 'n1', text: '划线' }]));
  // Anki 680 牌组 / 7107 卡 / 53 次作答
  const ankiSnapshot = { collected: 1790000000000, decks: [{ path: ['算法'], counts: [6428, 0, 0, 0, 0, 0], days: [['2026-12-26', 53, 6390, 13, 13, 13, 14]] }, ...Array.from({ length: 679 }, (_, i) => ({ path: ['牌组' + i], counts: [1, 0, 0, 0, 0, 0], days: [] }))] };
  env.sql.prepare('INSERT INTO anki_stats(account,collected,payload) VALUES(?,?,?)').run('A', ankiSnapshot.collected, JSON.stringify(ankiSnapshot));
  // 健康 120 天
  const health = Array.from({ length: 120 }, (_, i) => ({ day: dayAt(i), collected: 1000 + i, metrics: { steps: 3000 + i, sleep: 24000 } }));
  const insH = env.sql.prepare('INSERT INTO health_days(account,day,collected,metrics) VALUES(?,?,?,?)');
  for (const h of health) insH.run('A', h.day, h.collected, JSON.stringify(h.metrics));

  // 导出 V18.2 备份
  const expRes = await c.call('A', '/api/backup');
  assert.equal(expRes.status, 200);
  const exported = await expRes.json();
  assert.equal(exported.status, 'complete');
  assert.equal(exported.modules.study.state.courses[0].episodes.length, 533);
  assert.equal(exported.modules.weread.shelf.books.length, 728);
  assert.equal(exported.modules.anki.payload.decks.length, 680);
  assert.equal(exported.modules.anki.payload.decks.reduce((n, d) => n + d.counts[0], 0), 7107);
  assert.equal(exported.modules.health.length, 120);
  assert.equal(exported.modules.mistakes.length, 600);
  assert.equal(exported.modules.algo.problems.length, 2000);
  assert.equal(exported.modules.examPlan.length, 50);
  assert.equal(exported.modules.history.length, 1);
  assert.ok(!JSON.stringify(exported).includes('wrk-compat-secret-a'), '导出不得包含 API Key');
  // 旧客户端依赖的顶层字段仍然存在
  assert.equal(exported.modules.study.state.schema, 2, '旧客户端结构数据保持原样');
  assert.ok(Array.isArray(exported.modules.history));
  assert.ok(Array.isArray(exported.modules.health));
  assert.ok(exported.modules.anki && exported.modules.anki.payload);
  assert.equal(exported.sourceRevision, 2);
  // 新 moduleStatus 覆盖 14 个业务模块且全部完整
  const statusKeys = Object.keys(exported.moduleStatus).filter(k => k !== 'reports');
  assert.equal(statusKeys.length, 15);
  for (const k of statusKeys) assert.equal(exported.moduleStatus[k].status, ['review', 'planner','archives','attachments'].includes(k) ? 'empty' : 'complete', k + ' 状态');
  assert.equal(exported.moduleStatus.courses.count, 1);
  assert.equal(exported.moduleStatus.examPlan.count, 50);
  assert.equal(exported.moduleStatus.review.count, 0);
  assert.equal(exported.moduleStatus.planner.count, 0);

  // 旧客户端（无 moduleStatus）响应 → 新前端工具兼容摘要
  const legacyCloud = { ...exported, moduleStatus: undefined };
  const meta = buildBackupModuleMeta(legacyState, legacyCloud, Date.UTC(2026, 11, 26));
  assert.equal(meta.version, 2);
  for (const k of statusKeys) assert.equal(meta.modules[k].status, k==='attachments'?'empty':'complete', '旧云端响应兼容 ' + k);
  assert.equal(meta.complete, true);
  assert.equal(meta.modules.weread.restorable, true, '微信读书缓存可恢复且不含 Key');
  assert.equal(meta.modules.reports.restorable, false, '报告模块仅展示不可恢复');
  const files = buildBackupFiles(legacyState, legacyCloud, Date.UTC(2026, 11, 26));
  assert.equal(JSON.parse(files['courses/courses.json'])[0].episodes.length, 533);
  assert.equal(JSON.parse(files['weread/bookshelf.json']).shelf.books.length, 728);
  assert.equal(JSON.parse(files['anki/stats.json']).payload.decks.length, 680);
  assert.equal(JSON.parse(files['mistakes/mistakes.json']).items.length, 2600, '自定义 600 + 算法 2000 统一视图');

  // 恢复到新账号 B（先建基础记录并连接微信读书，恢复不得覆盖 B 的授权字段）
  // 同一认证身份，独立空库，新连接。异账号恢复必须拒绝，另有专项断言。
  const dest=fixture(),destClient=client(dest);
  await destClient.putStudy('A', baseState(), 0);
  dest.sql.prepare('INSERT INTO weread_accounts(account,api_key,conn_id,refreshed_at,payload) VALUES(?,?,?,?,?)').run('A', 'wrk-compat-secret-a', 'conn-b', 1, JSON.stringify({ books: [] }));
  const _fullModules = ['study', 'history', 'health', 'anki', 'weread', 'courses', 'examPlan', 'focus', 'algo', 'mistakes', 'review', 'planner', 'settings'];
  const restoreRes = await destClient.restore('A', {
    requestId: 'compat-full-restore', expectedRevision: 1, mode: 'merge', confirm: true, allowAdditions: true,
    modules: ['study', 'history', 'health', 'anki', 'weread'],
    conflictChoices: { 'settings.dailyGoal': 'backup', 'settings.targetDate': 'backup' },
    backupStatus: exported.moduleStatus,
    data: { study: { state: exported.modules.study.state }, history: exported.modules.history, health: exported.modules.health, anki: exported.modules.anki, weread: exported.modules.weread }
  });
  assert.equal(restoreRes.status, 200, await restoreRes.clone().text());
  const rep = await restoreRes.json();
  assert.equal(rep.verified, true);
  assert.equal(rep.revision, 2);
  // B 当前版本为 1，备份历史中的 revision 1 不早于当前版本，按契约跳过不改写
  assert.deepEqual(rep.counts.history, { received: 1, enqueued: 0, applied: 0, skipped: 1, status: 'complete' });
  assert.equal(rep.counts.health.received, 120);
  assert.equal(rep.counts.health.applied, 120);
  assert.equal(rep.counts.anki.action, 'insert');
  assert.equal(rep.counts.weread.shelfApplied, true);
  // 切片模块单独恢复
  const sliceRes = await destClient.restore('A', {
    requestId: 'compat-slice-restore', expectedRevision: 2, mode: 'merge', confirm: true, confirmEmpty: true, allowAdditions: true,
    modules: ['courses', 'examPlan', 'focus', 'algo', 'mistakes', 'review', 'planner', 'settings'],
    backupStatus: exported.moduleStatus,
    data: { courses: exported.modules.courses, examPlan: exported.modules.examPlan, focus: exported.modules.focus, algo: exported.modules.algo, mistakes: exported.modules.mistakes, review: exported.modules.review, planner: exported.modules.planner, settings: exported.modules.settings }
  });
  assert.equal(sliceRes.status, 200, await sliceRes.clone().text());
  const sliceRep = await sliceRes.json();
  assert.equal(sliceRep.verified, true);
  assert.deepEqual([...sliceRep.counts.slices.modules].sort(), ['algo', 'courses', 'examPlan', 'focus', 'mistakes', 'settings'], '空切片 review/planner 在合并模式跳过，其余 6 个模块生效');
  // 核对 B 导出
  const b = await (await destClient.call('A', '/api/backup')).json();
  assert.equal(b.status, 'complete');
  assert.equal(b.modules.study.state.courses[0].episodes.length, 533);
  assert.equal(b.modules.study.state.mistakes.length, 600);
  assert.equal(b.modules.study.state.algo.problems.length, 2000);
  assert.equal(b.modules.study.state.examLogs.length, 50);
  assert.equal(Object.keys(b.modules.study.state.days).length, 120);
  assert.equal(b.modules.study.state.days[dayAt(5)].focusSessions[0].minutes, 15);
  assert.equal(b.modules.weread.shelf.books.length, 728);
  assert.equal(b.modules.weread.progress.length, 1);
  assert.equal(b.modules.weread.notes.length, 1);
  assert.equal(b.modules.weread.chunks.length, 1);
  assert.equal(b.modules.anki.payload.decks.length, 680);
  assert.equal(b.modules.anki.payload.decks.reduce((n, d) => n + d.counts[0], 0), 7107);
  assert.equal(b.modules.health.length, 120);
  assert.equal(b.modules.health.find(x => x.day === dayAt(119)).metrics.steps, 3119);
  assert.equal(b.modules.history.length, 2, '恢复产生的 rev1 与切片恢复产生的 rev2 历史均保留');
  // B 的 API Key 不被恢复覆盖
  const keyB = dest.sql.prepare('SELECT api_key,conn_id FROM weread_accounts WHERE account=?').get('A');
  assert.equal(await openSecret(dest.WEREAD_CONFIG_KEY,'A',keyB.api_key), 'wrk-compat-secret-a');
  assert.equal(keyB.conn_id, 'conn-b');
  assert.ok(!JSON.stringify(b).includes('wrk-compat-secret'), 'B 导出不得泄露任一账号 Key');

  // V12 旧客户端备份（无 backupStatus/moduleStatus、无新切片字段）→ legacy 安全合并到 C
  await destClient.putStudy('C', baseState({ settings: { dailyGoal: 2, targetDate: '2027-01-10' } }), 0);
  const legacyBackup = {
    requestId: 'legacy-v12-merge', expectedRevision: 1, modules: ['study', 'health', 'anki'], mode: 'merge', allowAdditions: true,
    conflictChoices: { 'settings.dailyGoal': 'backup', 'settings.targetDate': 'backup' },
    data: {
      study: { state: legacyState },
      health: health.slice(0, 10),
      anki: { collected: ankiSnapshot.collected, payload: ankiSnapshot }
    }
  };
  const lr = await destClient.restore('C', legacyBackup);
  assert.equal(lr.status, 200, await lr.clone().text());
  const lrep = await lr.json();
  assert.equal(lrep.verified, true);
  assert.equal(lrep.counts.study.mode, 'merge');
  const cExp = await (await destClient.call('C', '/api/backup')).json();
  assert.equal(cExp.modules.study.state.courses[0].episodes.length, 533);
  assert.equal(cExp.modules.health.length, 10);
  assert.equal(cExp.modules.anki.payload.decks.length, 680);
  // 旧备份缺少 manifest 状态做覆盖恢复必须被拒绝（不能默认信任旧客户端数据）
  const legacyOw = await destClient.restore('C', { ...legacyBackup, requestId: 'legacy-v12-overwrite', expectedRevision: 2, mode: 'overwrite', confirm: true });
  assert.equal(legacyOw.status, 409, await legacyOw.clone().text());
  const legacyData = { ...legacyBackup.data, history: [{ revision: 1, updatedAt: 1, state: legacyState }] };
  // 旧备份未声明历史模块状态：history 状态为 missing，按统一完整性规则明确拒绝而不是猜测恢复
  const legacyHist = await destClient.restore('C', { requestId: 'legacy-history-no-status', expectedRevision: 2, modules: ['study', 'history'], mode: 'merge', backupStatus: { study: { status: 'complete' } }, data: { study: legacyBackup.data.study, history: legacyData.history } });
  assert.equal(legacyHist.status, 409);
  const lh = await legacyHist.json();
  assert.equal(lh.error, 'module_incomplete'); assert.equal(lh.module, 'history'); assert.equal(lh.moduleStatus, 'missing');
  // 显式旧状态模块覆盖仍需 confirmLegacy（这里 study 为 legacy complete，overwrite 且 confirmLegacy 才允许）
  await destClient.putStudy('D', baseState(), 0);
  const legacyOw2 = await destClient.restore('D', { requestId: 'legacy-study-overwrite', expectedRevision: 1, modules: ['study'], mode: 'overwrite', confirm: true, data: { study: { state: legacyState } }, allowAdditions: true });
  assert.equal(legacyOw2.status, 409, await legacyOw2.clone().text());
  const legacyOwOk = await destClient.restore('D', { requestId: 'legacy-study-overwrite-ok', expectedRevision: 1, modules: ['study'], mode: 'overwrite', confirm: true, confirmLegacy: true, data: { study: { state: legacyState } }, allowAdditions: true });
  assert.equal(legacyOwOk.status, 200, await legacyOwOk.clone().text());
  void backupStatusAll;
});

