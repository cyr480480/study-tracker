import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import { fixture } from './db.mjs';

const root = 'https://tracker.test';
const st = (extra = {}) => ({ schema: 2, settings: { dailyGoal: 3 }, courses: [], days: {}, resources: [], examLogs: [], tasks: [], mistakes: [], studyPlan: { done: {}, order: {}, locks: [] }, algo: { problems: [], history: [] }, ...extra });
const call = (env, path, method = 'GET', body, user = 'u') => worker.fetch(new Request(root + path, { method, headers: { 'oai-authenticated-user-id': user,'X-Study-Account':encodeURIComponent(user), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }), env);
const req = (extra = {}) => ({ requestId: 'h-' + Math.random().toString(36).slice(2), expectedRevision: 1, modules: ['health'], mode: 'merge', backupStatus: { health: { status: 'complete' } }, data: { health: [] }, ...extra });
async function setup(days = 3) {
  const env = fixture();
  assert.equal((await worker.fetch(new Request(root + '/api/study', { method: 'PUT', headers: { 'oai-authenticated-user-id': 'u', 'X-Study-Account': 'u', 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: 0, state: st() }) }), env)).status, 200);
  for (let i = 0; i < days; i++) {
    const d = new Date(Date.UTC(2026, 11, 20 + i)).toISOString().slice(0, 10);
    env.sql.prepare('INSERT INTO health_days VALUES(?,?,?,?)').run('u', d, 1000 + i, JSON.stringify({ steps: 100 + i }));
  }
  return env;
}
const healthOf = async env => (await (await call(env, '/api/backup')).json()).modules.health;

test('V18.1 P0 健康恢复：默认安全合并不删除、旧 collected 不覆盖新指标', async () => {
  const env = await setup(3);
  const rows = [
    { day: '2026-12-20', collected: 500, metrics: { steps: 1 } },  // 更旧，不能覆盖
    { day: '2026-12-26', collected: 5000, metrics: { steps: 999 } } // 新增
  ];
  const r = await call(env, '/api/backup/restore', 'POST', req({ requestId: 'h-merge', data: { health: rows } }));
  assert.equal(r.status, 200);
  const after = await healthOf(env);
  assert.equal(after.length, 4, '原有 3 天保留 + 1 天新增');
  assert.equal(after.find(x => x.day === '2026-12-20').metrics.steps, 100, '旧备份不覆盖较新记录');
  assert.equal(after.find(x => x.day === '2026-12-26').metrics.steps, 999);
  const invalid = await call(env, '/api/backup/restore', 'POST', req({ requestId: 'h-invalid', data: { health: [{ day: '2026-13-40', collected: 1, metrics: { steps: 1 } }] } }));
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).error, 'health_format');
});

test('V18.1 P0 健康恢复：不完整备份禁止、空模块二次确认、完整覆盖才允许删除', async () => {
  const env = await setup(3);
  for (const status of ['failed', 'missing', 'corrupted', 'unsupported']) {
    const r = await call(env, '/api/backup/restore', 'POST', req({ requestId: 'h-' + status, backupStatus: { health: { status } }, data: { health: [{ day: '2026-12-26', collected: 5000, metrics: { steps: 9 } }] } }));
    assert.equal(r.status, 409);
    assert.equal((await r.json()).error, 'module_incomplete');
  }
  const partialOverwrite = await call(env, '/api/backup/restore', 'POST', req({ requestId: 'h-partial', mode: 'overwrite', confirm: true, backupStatus: { health: { status: 'partial' } } }));
  assert.equal(partialOverwrite.status, 409);
  assert.equal((await partialOverwrite.json()).error, 'partial_overwrite_forbidden');
  // V18.2 P0-03：complete 却无数据（或 empty 却带数据）均为状态失配，必须拒绝。
  const mismatch = await call(env, '/api/backup/restore', 'POST', req({ requestId: 'h-mismatch' }));
  assert.equal(mismatch.status, 409);
  assert.equal((await mismatch.json()).error, 'module_integrity');
  const emptyMismatch = await call(env, '/api/backup/restore', 'POST', req({ requestId: 'h-empty-data', confirmEmpty: true, backupStatus: { health: { status: 'empty' } }, data: { health: [{ day: '2026-12-26', collected: 5000, metrics: { steps: 9 } }] } }));
  assert.equal(emptyMismatch.status, 409);
  assert.equal((await emptyMismatch.json()).error, 'module_integrity');
  const empty = await call(env, '/api/backup/restore', 'POST', req({ requestId: 'h-empty', backupStatus: { health: { status: 'empty' } } }));
  assert.equal(empty.status, 409);
  assert.equal((await empty.json()).error, 'empty_requires_confirmation');
  const emptyOk = await call(env, '/api/backup/restore', 'POST', req({ requestId: 'h-empty-ok', confirmEmpty: true, backupStatus: { health: { status: 'empty' } } }));
  assert.equal(emptyOk.status, 200);
  assert.equal((await healthOf(env)).length, 3, '空模块即使二次确认也不删除当前记录');
  const overwrite = await call(env, '/api/backup/restore', 'POST', req({ requestId: 'h-overwrite', expectedRevision: 2, mode: 'overwrite', confirm: true, confirmEmpty: true, data: { health: [{ day: '2026-12-26', collected: 6000, metrics: { steps: 7 } }] } }));
  assert.equal(overwrite.status, 200);
  const after = await healthOf(env);
  assert.equal(after.length, 1, '只有显式完整覆盖才替换');
  assert.equal(after[0].day, '2026-12-26');
});

test('V18.1 P0/V17 健康历史 > 90 天：按年分页、账号隔离、覆盖天数明确', async () => {
  const env = fixture();
  assert.equal((await worker.fetch(new Request(root + '/api/study', { method: 'PUT', headers: { 'oai-authenticated-user-id': 'u', 'X-Study-Account': 'u', 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: 0, state: st() }) }), env)).status, 200);
  // 跨两个自然年共 400 天，不删除旧记录
  for (let i = 0; i < 400; i++) {
    const d = new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10);
    env.sql.prepare('INSERT INTO health_days VALUES(?,?,?,?)').run('u', d, 1000 + i, JSON.stringify({ steps: i }));
    env.sql.prepare('INSERT OR IGNORE INTO health_days VALUES(?,?,?,?)').run('v', d, 1000 + i, JSON.stringify({ steps: -1 }));
  }
  const p1 = await (await call(env, '/api/health?year=2025&limit=150')).json();
  assert.equal(p1.total, 365);
  assert.equal(p1.count, 150);
  assert.equal(p1.firstDay, '2025-01-01');
  assert.equal(p1.lastDay, '2025-12-31');
  const p2 = await (await call(env, '/api/health?year=2025&limit=150&cursor=' + p1.nextCursor)).json();
  const p3 = await (await call(env, '/api/health?year=2025&limit=150&cursor=' + p2.nextCursor)).json();
  const days = new Set([...p1.rows, ...p2.rows, ...p3.rows].map(x => x.day));
  assert.equal(days.size, 365, '游标分页不漏不重');
  assert.equal(p3.nextCursor, null);
  const y2026 = await (await call(env, '/api/health?year=2026')).json();
  assert.equal(y2026.total, 35);
  assert.equal((await call(env, '/api/health?year=20xx')).status, 400);
  const other = await (await call(env, '/api/health?year=2025', 'GET', null, 'w')).json();
  assert.equal(other.total, 0, '账号隔离');
  const legacy = await (await call(env, '/api/health')).json();
  assert.ok(Array.isArray(legacy) && legacy.length === 90, '默认 90 天接口保持兼容');
});

test('V18.1 P0 恢复目标数据完整性：其他账号/其他模块不受健康恢复影响', async () => {
  const env = await setup(2);
  env.sql.prepare('INSERT INTO anki_stats VALUES(?,?,?)').run('u', 5000, JSON.stringify({ collected: 5000, decks: [{ path: ['A'], counts: [1, 0, 0, 0, 0, 0], days: [] }] }));
  env.sql.prepare('INSERT INTO health_days VALUES(?,?,?,?)').run('v', '2026-12-20', 1000, JSON.stringify({ steps: 42 }));
  const r = await call(env, '/api/backup/restore', 'POST', req({ requestId: 'h-isolation', modules: ['health'], data: { health: [{ day: '2026-12-26', collected: 5000, metrics: { steps: 8 } }] } }));
  assert.equal(r.status, 200);
  const vRow = env.sql.prepare("SELECT metrics FROM health_days WHERE account='v' AND day='2026-12-20'").get();
  assert.equal(JSON.parse(vRow.metrics).steps, 42);
  assert.equal(env.sql.prepare("SELECT collected FROM anki_stats WHERE account='u'").get().collected, 5000);
});
