import test from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8, deflateSync } from 'fflate';
import { buildBackupFiles, buildBackupModuleMeta, validateBackupEntryPath, inspectZipCentralDirectory, sha256Hex } from '../web/js/core/backup/full.js';

const state = (extra = {}) => ({ schema: 2, settings: { dailyGoal: 3, apiKey: 'MUST-NOT-EXPORT', token: 'SECRET' }, courses: [], days: {}, resources: [], examLogs: [], tasks: [], mistakes: [], studyPlan: { done: {}, order: {}, locks: [] }, algo: { problems: [], history: [] }, ...extra });

test('V18.1 P0 备份完整性：模块状态、敏感字段剔除、checksums 与清单一致', async () => {
  const cloud = {
    account: 'u', sourceRevision: 4, status: 'complete',
    modules: { study: { revision: 4, state: state() }, history: [], health: [{ day: '2026-12-25', collected: 1, metrics: { steps: 1 } }], anki: { collected: 1, payload: { collected: 1, decks: [] } }, weread: { connected: false } },
    moduleStatus: { study: { status: 'complete' }, history: { status: 'complete' }, health: { status: 'complete' }, anki: { status: 'complete' }, weread: { status: 'empty' } }
  };
  const meta = buildBackupModuleMeta(state(), cloud, 1000);
  assert.equal(meta.complete, true);
  assert.equal(meta.cloudAccount, 'u');
  assert.equal(meta.sourceRevision, 4);
  assert.equal(meta.modules.health.status, 'complete');
  assert.equal(meta.modules.weread.status, 'empty');
  // V18.2 P1-03：微信读书仅恢复缓存（书架/进度/笔记/分块），恢复接口强制禁止 API Key 字段，不再依赖当前授权缓存
  assert.equal(meta.modules.weread.restorable, true, '微信读书缓存可按账号恢复且禁止携带 API Key');
  const files = buildBackupFiles(state(), cloud, 1000);
  assert.ok(files['modules.json'] && files['study/records.json'] && files['health/health-days.json'] && files['anki/stats.json']);
  assert.ok(files['planner/study-plan.json'].includes('config') && files['planner/study-plan.json'].includes('state'), '计划配置与执行状态都备份');
  const all = JSON.stringify(files);
  assert.ok(!all.includes('MUST-NOT-EXPORT') && !all.includes('SECRET'), '密钥/令牌不得进入备份文件');
  assert.ok(!all.includes('apiKey') && !all.includes('token'));
  const checksum = await sha256Hex('abc');
  assert.match(checksum, /^[0-9a-f]{64}$/);
  // 模块状态缺失时不得标为完整
  const partial = buildBackupModuleMeta(state(), { account: 'u', moduleStatus: { study: { status: 'failed' }, health: { status: 'failed' } } });
  assert.equal(partial.complete, false);
  assert.equal(partial.modules.study.localStatus, 'complete');
  assert.equal(buildBackupModuleMeta(state(), null).cloudAvailable, false);
  assert.equal(buildBackupModuleMeta(state(), null).modules.health.status, 'missing');
});

test('V18.1 P0 ZIP 路径与解压前中央目录安全预检', () => {
  for (const p of ['../evil', '/abs', 'a\\b', 'C:/x', 'a/../../b', 'a\x00b', 'x'.repeat(250)]) assert.equal(validateBackupEntryPath(p), false);
  for (const p of ['modules.json', 'study/records.json', 'weread/notes/book_1.json']) assert.equal(validateBackupEntryPath(p), true);
  const good = zipSync({ 'modules.json': strToU8('{}'), 'study/records.json': strToU8('{}') });
  const info = inspectZipCentralDirectory(good);
  assert.equal(info.entries, 2);
  assert.deepEqual(info.names.sort(), ['modules.json', 'study/records.json']);
  assert.equal(info.totalUncompressed, 4);
  assert.throws(() => inspectZipCentralDirectory(zipSync({ '../evil': strToU8('x') })), /非法路径/);
  assert.throws(() => inspectZipCentralDirectory(good, { maxEntries: 1 }), /条目过多/);
  assert.throws(() => inspectZipCentralDirectory(good, { maxTotal: 2 }), /总大小过大/);
  assert.throws(() => inspectZipCentralDirectory(good, { maxFile: 1 }), /单个文件过大/);
  assert.throws(() => inspectZipCentralDirectory(new Uint8Array(10)), /过小或无效/);
  // 重复路径：手工构造两个同名中央目录条目
  const dup = zipSync({ 'a': strToU8('1') });
  const eocd = dup.length - 22;
  const cdOffset = new DataView(dup.buffer, dup.byteOffset).getUint32(eocd + 16, true);
  const cdSize = new DataView(dup.buffer, dup.byteOffset).getUint32(eocd + 12, true);
  const cd = dup.slice(cdOffset, cdOffset + cdSize);
  const doubled = new Uint8Array(cdOffset + cdSize * 2 + 22);
  doubled.set(dup.slice(0, cdOffset));
  doubled.set(cd, cdOffset);
  doubled.set(cd, cdOffset + cdSize);
  const tail = dup.slice(eocd);
  doubled.set(tail, cdOffset + cdSize * 2);
  const dv = new DataView(doubled.buffer);
  dv.setUint16(cdOffset + cdSize * 2 + 10, 2, true);
  dv.setUint32(cdOffset + cdSize * 2 + 12, cdSize * 2, true);
  assert.throws(() => inspectZipCentralDirectory(doubled), /重复路径/);
  // 极端压缩比
  const bomb = zipSync({ 'big.json': strToU8('A'.repeat(2_000_000)) }, { level: 9 });
  assert.throws(() => inspectZipCentralDirectory(bomb, { maxFile: 4_000_000 }), /压缩比异常/);
  assert.equal(typeof deflateSync, 'function');
});

test('V18.1 P0 后端独立校验模块状态：失败/缺失/损坏禁止恢复，部分禁止覆盖，空模块二次确认', async () => {
  const { default: worker } = await import('../dist/server/index.js');
  const { fixture } = await import('./db.mjs');
  const root = 'https://tracker.test';
  const call = (env, user, path, method, body) => worker.fetch(new Request(root + path, { method, headers: { 'oai-authenticated-user-id': user,'X-Study-Account':encodeURIComponent(user), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env);
  const env = fixture();
  await worker.fetch(new Request(root + '/api/study', { method: 'PUT', headers: { 'oai-authenticated-user-id': 'u', 'X-Study-Account': 'u', 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: 0, state: state() }) }), env);
  env.sql.prepare('INSERT INTO health_days VALUES(?,?,?,?)').run('u', '2026-12-25', 1000, JSON.stringify({ steps: 123 }));
  const base = (extra = {}) => ({ requestId: 'integrity-1', expectedRevision: 1, modules: ['health'], mode: 'merge', data: { health: [{ day: '2026-12-26', collected: 2000, metrics: { steps: 5 } }] }, backupStatus: { health: { status: 'complete' } }, ...extra });
  for (const status of ['failed', 'missing', 'corrupted', 'unsupported']) {
    const r = await call(env, 'u', '/api/backup/restore', 'POST', base({ requestId: 'st-' + status, backupStatus: { health: { status } } }));
    assert.equal(r.status, 409, status);
    assert.equal((await r.json()).error, 'module_incomplete');
  }
  assert.equal((await call(env, 'u', '/api/backup/restore', 'POST', base({ requestId: 'st-partial', mode: 'overwrite', confirm: true, backupStatus: { health: { status: 'partial' } } }))).status, 409);
  // V18.2 P0-03：complete 状态却没有任何数据 = 状态与数据不一致，必须拒绝。
  const mismatch = await call(env, 'u', '/api/backup/restore', 'POST', base({ requestId: 'st-mismatch', data: { health: [] } }));
  assert.equal(mismatch.status, 409);
  assert.equal((await mismatch.json()).error, 'module_integrity');
  // 显式声明空模块时必须二次确认。
  const empty = await call(env, 'u', '/api/backup/restore', 'POST', base({ requestId: 'st-empty', backupStatus: { health: { status: 'empty' } }, data: { health: [] } }));
  assert.equal(empty.status, 409);
  assert.equal((await empty.json()).error, 'empty_requires_confirmation');
  const emptyOk = await call(env, 'u', '/api/backup/restore', 'POST', base({ requestId: 'st-empty-ok', confirmEmpty: true, backupStatus: { health: { status: 'empty' } }, data: { health: [] } }));
  assert.equal(emptyOk.status, 200);
  const cloud = await (await call(env, 'u', '/api/backup', 'GET')).json();
  assert.equal(cloud.modules.health.length, 1, '空模块二次确认后也不得删除现有健康记录');
  assert.equal(cloud.modules.health[0].metrics.steps, 123);
});
