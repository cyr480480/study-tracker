import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import { fixture } from './db.mjs';

const root = 'https://tracker.test';
const baseState = (extra = {}) => ({ schema: 2, settings: { dailyGoal: 3 }, courses: [], days: {}, resources: [], examLogs: [], tasks: [], mistakes: [], studyPlan: { done: {}, order: {}, locks: [] }, algo: { problems: [], history: [] }, ...extra });
const call = (env, user, path, method = 'GET', body) => worker.fetch(new Request(root + path, { method, headers: { 'oai-authenticated-user-id': user,'X-Study-Account':encodeURIComponent(user), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }), env);
const putStudy = (env, user, st, rev = 0) => worker.fetch(new Request(root + '/api/study', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Study-Account': user, 'oai-authenticated-user-id': user }, body: JSON.stringify({ revision: rev, state: st }) }), env);
const ankiSnapshot = (collected, extra = {}) => ({ collected, decks: [{ path: ['A'], counts: [10, 5, 0, 0, 0, 0], days: [['2026-12-26', 5, 100, 1, 2, 1, 1]] }], ...extra });

async function setup() {
  const env = fixture();
  assert.equal((await putStudy(env, 'u', baseState({ settings: { dailyGoal: 4 } }))).status, 200);
  env.sql.prepare('INSERT INTO health_days VALUES(?,?,?,?)').run('u', '2026-12-24', 1000, JSON.stringify({ steps: 100 }));
  env.sql.prepare('INSERT INTO health_days VALUES(?,?,?,?)').run('u', '2026-12-25', 2000, JSON.stringify({ steps: 200 }));
  env.sql.prepare('INSERT INTO anki_stats VALUES(?,?,?)').run('u', 5000, JSON.stringify(ankiSnapshot(5000)));
  return env;
}
const payload = () => ({
  requestId: 'rollback-1', expectedRevision: 1, modules: ['study', 'health', 'anki'], mode: 'merge', allowAdditions: true, conflictChoices: { 'settings.dailyGoal': 'backup' },
  backupStatus: { study: { status: 'complete' }, health: { status: 'complete' }, anki: { status: 'complete' } },
  data: {
    study: { state: baseState({ settings: { dailyGoal: 9 } }) },
    health: [{ day: '2026-12-26', collected: 3000, metrics: { steps: 300 } }],
    anki: { collected: 6000, payload: ankiSnapshot(6000) }
  }
});
async function snapshotOf(env) {
  const b = await (await call(env, 'u', '/api/backup')).json();
  return { revision: b.modules.study.revision, settings: b.modules.study.state.settings, health: b.modules.health.length, healthRows: b.modules.health.map(r => r.day), anki: b.modules.anki && b.modules.anki.collected };
}

test('V18.1 P0 多模块单批事务：数据库异常时无部分写入、任务标记失败、可重试', async () => {
  const env = await setup();
  const before = await snapshotOf(env);
  const orig = env.DB.batch;
  env.DB.batch = async () => { throw new Error('D1_BATCH_FAILED'); };
  const res = await call(env, 'u', '/api/backup/restore', 'POST', payload());
  assert.equal(res.status, 502);
  const out = await res.json();
  assert.equal(out.error, 'restore_failed');
  assert.equal(out.rolledBack, true);
  assert.equal(out.justCommitted, false);
  const after = await snapshotOf(env);
  assert.deepEqual(after, before, '学习记录、健康、Anki 全部未被部分写入');
  const job = env.sql.prepare("SELECT status FROM backup_restore_jobs WHERE account='u' AND request_id='rollback-1'").get();
  assert.equal(job.status, 'failed');
  env.DB.batch = orig;
  const retry = await call(env, 'u', '/api/backup/restore', 'POST', payload());
  assert.equal(retry.status, 200, '失败后可重试（不重复写入）');
  const done = await snapshotOf(env);
  assert.equal(done.revision, 2);
  assert.equal(done.health, 3);
  assert.equal(done.anki, 6000);
});

test('V18.1 P0 检测到部分写入时如实报告，不提示回滚成功', async () => {
  const env = await setup();
  const orig = env.DB.batch;
  let calls = 0;
  env.DB.batch = async (items) => {
    calls++;
    if (calls === 1) {
      // 模拟非原子批处理：只执行前两条语句后抛错
      await orig.call(env.DB, items.slice(0, 2));
      throw new Error('PARTIAL_COMMIT');
    }
    return orig.call(env.DB, items);
  };
  const res = await call(env, 'u', '/api/backup/restore', 'POST', { ...payload(), requestId: 'rollback-partial' });
  assert.equal(res.status, 502);
  const out = await res.json();
  assert.equal(out.rolledBack, false);
  assert.equal(out.justCommitted, true);
  assert.match(out.message, /恢复前安全快照/);
  const after = await snapshotOf(env);
  assert.equal(after.revision, 2, '模拟确实产生了部分写入');
  assert.ok(!out.ok, '不得提示恢复成功');
});

test('V18.1 P0 响应丢失后用同一 requestId 重试返回同一报告且不重复写入', async () => {
  const env = await setup();
  const p = { ...payload(), requestId: 'rollback-idempotent' };
  const first = await (await call(env, 'u', '/api/backup/restore', 'POST', p)).json();
  assert.equal(first.ok, true);
  const afterFirst = await snapshotOf(env);
  const second = await (await call(env, 'u', '/api/backup/restore', 'POST', p)).json();
  assert.equal(second.ok, true);
  assert.equal(second.revision, first.revision);
  assert.equal(second.requestId, p.requestId);
  assert.deepEqual(await snapshotOf(env), afterFirst, '重复恢复幂等');
  assert.equal(env.sql.prepare("SELECT COUNT(*) AS n FROM backup_restore_jobs WHERE account='u'").get().n, 1);
});
