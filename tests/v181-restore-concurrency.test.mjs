import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import { fixture } from './db.mjs';

const root = 'https://tracker.test';
const baseState = (extra = {}) => ({ schema: 2, settings: { dailyGoal: 3 }, courses: [], days: {}, resources: [], examLogs: [], tasks: [], mistakes: [], studyPlan: { done: {}, order: {}, locks: [] }, algo: { problems: [], history: [] }, ...extra });
const call = (env, user, path, method = 'GET', body) => worker.fetch(new Request(root + path, { method, headers: { 'oai-authenticated-user-id': user,'X-Study-Account':encodeURIComponent(user), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }), env);
const putStudy = (env, user, st, rev = 0) => worker.fetch(new Request(root + '/api/study', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Study-Account': user, 'oai-authenticated-user-id': user }, body: JSON.stringify({ revision: rev, state: st }) }), env);

async function setup() {
  const env = fixture();
  assert.equal((await putStudy(env, 'u', baseState())).status, 200);
  assert.equal((await putStudy(env, 'v', baseState())).status, 200);
  env.sql.prepare('INSERT INTO health_days VALUES(?,?,?,?)').run('u', '2026-12-24', 1000, JSON.stringify({ steps: 100 }));
  env.sql.prepare('INSERT INTO health_days VALUES(?,?,?,?)').run('v', '2026-12-24', 1000, JSON.stringify({ steps: 999 }));
  env.sql.prepare('INSERT INTO anki_stats VALUES(?,?,?)').run('u', 5000, JSON.stringify({ collected: 5000, decks: [{ path: ['A'], counts: [10, 5, 0, 0, 0, 0], days: [] }] }));
  return env;
}
const reqBody = (requestId, extra = {}) => ({
  requestId, expectedRevision: 1, modules: ['study', 'health', 'anki'], mode: 'merge', allowAdditions: true,
  conflictChoices: { 'settings.dailyGoal': 'backup' },
  backupStatus: { study: { status: 'complete' }, health: { status: 'complete' }, anki: { status: 'complete' } },
  data: {
    study: { state: baseState({ settings: { dailyGoal: 7 } }) },
    health: [{ day: '2026-12-26', collected: 3000, metrics: { steps: 300 } }],
    anki: { collected: 6000, payload: { collected: 6000, decks: [{ path: ['A'], counts: [12, 5, 0, 0, 0, 0], days: [] }] } }
  }, ...extra
});

test('V18.1 P0 两个恢复请求并发：只有一个提交，另一个 0 行更新返回冲突且无部分写入', async () => {
  const env = await setup();
  const [a, b] = await Promise.all([
    call(env, 'u', '/api/backup/restore', 'POST', reqBody('cc-1')),
    call(env, 'u', '/api/backup/restore', 'POST', reqBody('cc-2'))
  ]);
  const ja = await a.json(), jb = await b.json();
  const statuses = [a.status, b.status].sort();
  assert.deepEqual(statuses, [200, 409], '一个成功、一个被恢复锁拒绝');
  const loser = ja.error ? ja : jb;
  assert.equal(loser.error, 'restore_in_progress', '同账号并发恢复由账号级恢复锁串行拒绝');
  assert.ok(!loser.ok);
  const cloud = await (await call(env, 'u', '/api/backup')).json();
  assert.equal(cloud.modules.study.revision, 2, '仅提升 1 个 revision');
  assert.equal(cloud.modules.study.state.settings.dailyGoal, 7);
  assert.equal(cloud.modules.health.length, 2, '失败请求没有写入健康记录');
  assert.equal(cloud.modules.anki.collected, 6000, '失败请求没有覆盖 Anki');
  const jobs = env.sql.prepare('SELECT request_id,status FROM backup_restore_jobs ORDER BY request_id').all();
  assert.equal(jobs.length, 1, '被锁拒绝的请求不创建恢复任务');
  assert.equal(jobs[0].status, 'verified', '成功任务原子提交后进入 verified');
});

test('V18.1 P0 预览后其他设备修改学习记录，旧版本恢复失效并提示重新预览', async () => {
  const env = await setup();
  const pv = await call(env, 'u', '/api/backup/preview', 'POST', { ...reqBody('unused'), mode: 'merge', modules: ['study'] });
  assert.equal(pv.status, 200);
  assert.equal((await pv.json()).currentRevision, 1);
  assert.equal((await putStudy(env, 'u', baseState({ settings: { dailyGoal: 11 } }), 1)).status, 200);
  const r = await call(env, 'u', '/api/backup/restore', 'POST', reqBody('cc-stale'));
  assert.equal(r.status, 409);
  const j = await r.json();
  assert.equal(j.error, 'revision_changed');
  assert.equal(j.currentRevision, 2);
  const cloud = await (await call(env, 'u', '/api/backup')).json();
  assert.equal(cloud.modules.study.state.settings.dailyGoal, 11, '其他设备的新修改未被旧恢复覆盖');
});

test('V18.1 P0 恢复中账号切换/账号不一致：拒绝且账号间严格隔离', async () => {
  const env = await setup();
  const mismatch = await call(env, 'u', '/api/backup/restore', 'POST', reqBody('cc-account', { account: 'v' }));
  assert.equal(mismatch.status, 403);
  const other = await call(env, 'v', '/api/backup/restore', 'POST', reqBody('cc-other'));
  assert.equal(other.status, 200);
  const u = await (await call(env, 'u', '/api/backup')).json();
  const v = await (await call(env, 'v', '/api/backup')).json();
  assert.equal(u.modules.study.revision, 1, '账号 u 数据不受账号 v 恢复影响');
  assert.equal(u.modules.health.length, 1);
  assert.equal(v.modules.study.revision, 2);
  assert.equal(v.modules.study.state.settings.dailyGoal, 7);
  assert.equal(v.modules.health.length, 2);
});

test('V18.1 P0 恢复请求重复发送与 running 状态冲突', async () => {
  const env = await setup();
  const orig = env.DB.batch;
  let release;
  const gate = new Promise(r => { release = r; });
  env.DB.batch = async (items) => { await gate; return orig.call(env.DB, items); };
  const first = call(env, 'u', '/api/backup/restore', 'POST', reqBody('cc-dup'));
  // 等待任务进入 running
  for (let i = 0; i < 20; i++) {
    const job = env.sql.prepare("SELECT status FROM backup_restore_jobs WHERE account='u' AND request_id='cc-dup'").get();
    if (job && job.status === 'running') break;
    await new Promise(r => setTimeout(r, 5));
  }
  const second = await call(env, 'u', '/api/backup/restore', 'POST', reqBody('cc-dup'));
  assert.equal(second.status, 409);
  assert.equal((await second.json()).error, 'restore_in_progress');
  release();
  assert.equal((await first).status, 200);
  env.DB.batch = orig;
  const again = await (await call(env, 'u', '/api/backup/restore', 'POST', reqBody('cc-dup'))).json();
  assert.equal(again.ok, true, '响应丢失后同一请求返回已提交报告');
});
