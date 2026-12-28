import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import worker from '../dist/server/index.js';
import { fixture } from './db.mjs';

// V18.2 P0-01 / P0-02 专项：恢复其他模块不覆盖本机/云端学习记录，不增加学习版本与历史。
const root = 'https://tracker.test';
const state = (extra = {}) => ({ schema: 2, settings: { dailyGoal: 3, targetDate: '' }, courses: [], days: {}, resources: [], examLogs: [], tasks: [], mistakes: [], studyPlan: { done: {}, order: {}, locks: [] }, algo: { problems: [], history: [] }, ...extra });
const call = (env, user, path, method = 'GET', body, extraHeaders = {}) => worker.fetch(new Request(root + path, { method, headers: { 'oai-authenticated-user-id': user,'X-Study-Account':encodeURIComponent(user), ...(body ? { 'Content-Type': 'application/json' } : {}), ...extraHeaders }, body: body ? JSON.stringify(body) : undefined }), env);
const ankiSnap = (collected, cards = 7107, answers = 53) => ({ collected, decks: [{ path: ['算法'], counts: [cards, 0, 0, 0, 0, 0], days: [['2026-12-26', answers, 639, Math.floor(answers / 4), Math.floor(answers / 4), Math.floor(answers / 4), answers - 3 * Math.floor(answers / 4)]] }] });
const ankiData = (collected, cards, answers) => ({ anki: { collected, payload: ankiSnap(collected, cards, answers) } });
const healthStatus = { health: { status: 'complete' } };
const ankiStatus = { anki: { status: 'complete' } };
const studyStatus = { study: { status: 'complete', count: 1 } };

async function setupV12Like() {
  const env = fixture();
  const current = state({ settings: { dailyGoal: 3, targetDate: '2027-01-01' } });
  env.sql.prepare('INSERT INTO study_records(account,revision,payload,updated_at) VALUES(?,?,?,?)').run('u', 9, gzipSync(JSON.stringify(current)), 1000);
  for (let i = 1; i <= 7; i++) env.sql.prepare('INSERT INTO study_history(account,revision,payload,updated_at) VALUES(?,?,?,?)').run('u', i, gzipSync(JSON.stringify(state({ settings: { dailyGoal: i } }))), i);
  return env;
}

test('V18.2 P0-02 仅恢复健康/Anki 10 轮：学习记录版本 9、历史 7、正文完全一致，不新增历史', async () => {
  const env = await setupV12Like();
  const beforeRaw = env.sql.prepare("SELECT revision,payload FROM study_records WHERE account='u'").get();
  const beforeState = JSON.parse(await new Response(new Blob([beforeRaw.payload]).stream().pipeThrough(new DecompressionStream('gzip'))).text());

  // 10 次健康恢复
  for (let i = 0; i < 10; i++) {
    const r = await call(env, 'u', '/api/backup/restore', 'POST', { requestId: 'h-' + i, expectedRevision: 9, modules: ['health'], mode: 'merge', backupStatus: healthStatus, data: { health: [{ day: '2026-12-' + String(10 + i), collected: 1000 + i, metrics: { steps: i } }] } });
    assert.equal(r.status, 200, await r.clone().text());
    const j = await r.json();
    assert.equal(j.studyTouched, false);
    assert.equal(j.revision, 9, '仅健康恢复返回的 revision 仍为 9');
    assert.equal(j.counts.study, undefined);
  }
  // 10 次 Anki 恢复
  for (let i = 0; i < 10; i++) {
    const r = await call(env, 'u', '/api/backup/restore', 'POST', { requestId: 'a-' + i, expectedRevision: 9, modules: ['anki'], mode: 'merge', backupStatus: ankiStatus, data: ankiData(4000 + i, 7100 + i, 50 + i) });
    assert.equal(r.status, 200, await r.clone().text());
    const j = await r.json();
    assert.equal(j.studyTouched, false);
    assert.equal(j.revision, 9);
  }
  // 10 次预览
  for (let i = 0; i < 10; i++) {
    const r = await call(env, 'u', '/api/backup/preview', 'POST', { modules: ['health'], mode: 'merge', backupStatus: healthStatus, data: { health: [{ day: '2026-12-25', collected: 1, metrics: { steps: 1 } }] } });
    assert.equal(r.status, 200);
    const pv = await r.json();
    assert.ok(typeof pv.previewId === 'string' && pv.previewId.length > 8);
    assert.equal(pv.currentRevision, 9);
  }
  // 相同请求重复 10 次：幂等返回同一报告
  const repeatBody = { requestId: 'repeat-h', expectedRevision: 9, modules: ['health'], mode: 'merge', backupStatus: healthStatus, data: { health: [{ day: '2026-12-24', collected: 500, metrics: { steps: 7 } }] } };
  const first = await (await call(env, 'u', '/api/backup/restore', 'POST', repeatBody)).json();
  for (let i = 0; i < 9; i++) {
    const r = await call(env, 'u', '/api/backup/restore', 'POST', repeatBody);
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.restoredAt, first.restoredAt);
    assert.equal(j.revision, 9);
  }
  // 最终核对：study 完全未变
  const cloud = await (await call(env, 'u', '/api/backup')).json();
  assert.equal(cloud.modules.study.revision, 9);
  assert.equal(cloud.modules.history.length, 7);
  assert.deepEqual(cloud.modules.study.state, beforeState);
  const afterRaw = env.sql.prepare("SELECT payload FROM study_records WHERE account='u'").get();
  assert.deepEqual(Buffer.from(afterRaw.payload), Buffer.from(beforeRaw.payload), 'study_records payload 字节级未变');
  // 健康/Anki 已生效
  assert.equal(cloud.modules.health.length, 11);
  assert.equal(cloud.modules.anki.collected, 4009);
  const jobs = env.sql.prepare("SELECT status FROM backup_restore_jobs WHERE account='u'").all();
  assert.equal(jobs.length, 21, '10 健康 + 10 Anki + 1 重复请求');
  assert.equal(jobs.every(j => j.status === 'verified'), true);
  assert.equal(env.sql.prepare("SELECT COUNT(*) AS n FROM backup_restore_locks").get().n, 0, '恢复锁全部释放');
});

test('V18.2 P0-02 实际合并一条新学习记录才合理增加版本与历史', async () => {
  const env = await setupV12Like();
  const next = state({ settings: { dailyGoal: 3, targetDate: '2027-01-01' }, days: { '2026-12-30': { minutes: 45, note: '新的学习记录', episodes: [], problems: [] } } });
  const r = await call(env, 'u', '/api/backup/restore', 'POST', { requestId: 'study-new', expectedRevision: 9, modules: ['study'], mode: 'merge', backupStatus: studyStatus, data: { study: { state: next } }, allowAdditions: true });
  assert.equal(r.status, 200, await r.clone().text());
  const j = await r.json();
  assert.equal(j.studyTouched, true);
  assert.equal(j.revision, 10);
  assert.equal(j.verified, true);
  const cloud = await (await call(env, 'u', '/api/backup')).json();
  assert.equal(cloud.modules.study.revision, 10);
  assert.equal(cloud.modules.history.length, 8);
  assert.equal(cloud.modules.study.state.days['2026-12-30'].minutes, 45);
  assert.equal(cloud.modules.study.state.settings.dailyGoal, 3);
});

test('V18.2 P0-02 无学习记录的账号可独立恢复健康/Anki，且账号间严格隔离', async () => {
  const env = fixture();
  const h = await call(env, 'n', '/api/backup/restore', 'POST', { requestId: 'n-h1', expectedRevision: 0, modules: ['health'], mode: 'merge', backupStatus: healthStatus, data: { health: [{ day: '2026-12-26', collected: 2000, metrics: { steps: 88 } }] } });
  assert.equal(h.status, 200, await h.clone().text());
  const hj = await h.json();
  assert.equal(hj.revision, 0);
  assert.equal(hj.studyTouched, false);
  const a = await call(env, 'n', '/api/backup/restore', 'POST', { requestId: 'n-a1', expectedRevision: 0, modules: ['anki'], mode: 'merge', backupStatus: ankiStatus, data: { anki: { collected: 3000, payload: ankiSnap(3000, 100, 5) } } });
  assert.equal(a.status, 200, await a.clone().text());
  // 没有生成任何 study_records / study_history
  assert.equal(env.sql.prepare("SELECT COUNT(*) AS n FROM study_records WHERE account='n'").get().n, 0);
  assert.equal(env.sql.prepare("SELECT COUNT(*) AS n FROM study_history WHERE account='n'").get().n, 0);
  const backup = await (await call(env, 'n', '/api/backup')).json();
  assert.equal(backup.modules.study, null);
  assert.equal(backup.modules.health.length, 1);
  assert.equal(backup.modules.anki.collected, 3000);
  // 其他账号不受影响
  assert.equal(env.sql.prepare("SELECT COUNT(*) AS n FROM health_days WHERE account<>'n'").get().n, 0);
  assert.equal(env.sql.prepare("SELECT COUNT(*) AS n FROM anki_stats WHERE account<>'n'").get().n, 0);
});

test('V18.2 P0-01 仅恢复健康/Anki 不改动 study、也不影响其他模块与账号', async () => {
  const env = fixture();
  assert.equal((await call(env, 'u', '/api/study', 'PUT', { revision: 0, state: state({ settings: { dailyGoal: 6 } }) }, { 'X-Study-Account': 'u' })).status, 200);
  env.sql.prepare('INSERT INTO health_days(account,day,collected,metrics) VALUES(?,?,?,?)').run('u', '2026-12-26', 1000, JSON.stringify({ steps: 100 }));
  env.sql.prepare('INSERT INTO anki_stats(account,collected,payload) VALUES(?,?,?)').run('u', 5000, JSON.stringify(ankiSnap(5000, 7107, 53)));
  // 仅恢复健康
  const h = await call(env, 'u', '/api/backup/restore', 'POST', { requestId: 'iso-h', expectedRevision: 1, modules: ['health'], mode: 'merge', backupStatus: healthStatus, data: { health: [{ day: '2026-12-27', collected: 2000, metrics: { steps: 222 } }] } });
  assert.equal(h.status, 200, await h.clone().text());
  let cloud = await (await call(env, 'u', '/api/backup')).json();
  assert.equal(cloud.modules.study.revision, 1, '学习记录 revision 不变');
  assert.equal(cloud.modules.study.state.settings.dailyGoal, 6, '学习内容不变');
  assert.equal(cloud.modules.anki.collected, 5000, 'Anki 未被健康恢复影响');
  assert.equal(cloud.modules.health.length, 2);
  // 仅恢复 Anki
  const a = await call(env, 'u', '/api/backup/restore', 'POST', { requestId: 'iso-a', expectedRevision: 1, modules: ['anki'], mode: 'merge', backupStatus: ankiStatus, data: ankiData(6000, 7108, 54) });
  assert.equal(a.status, 200, await a.clone().text());
  cloud = await (await call(env, 'u', '/api/backup')).json();
  assert.equal(cloud.modules.study.revision, 1);
  assert.equal(cloud.modules.study.state.settings.dailyGoal, 6);
  assert.equal(cloud.modules.health.length, 2, '健康记录未被 Anki 恢复影响');
  assert.equal(cloud.modules.anki.collected, 6000);
});
