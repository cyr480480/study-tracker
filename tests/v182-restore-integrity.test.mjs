// V18.2 P0-03：统一所有备份模块完整性检查（状态 + 数量 + SHA-256 + legacy 兼容）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './db.mjs';
import { client, baseState, backupStatusAll } from './v182-helpers.mjs';

const ankiSnap = (collected, extra = {}) => ({ collected, decks: [{ path: ['A'], counts: [10, 5, 0, 0, 0, 0], days: [['2026-12-26', 5, 100, 1, 2, 1, 1]] }], ...extra });

async function setup() {
  const env = fixture();
  const c = client(env);
  await c.putStudy('u', baseState({ settings: { dailyGoal: 4 } }));
  env.sql.prepare('INSERT INTO health_days VALUES(?,?,?,?)').run('u', '2026-12-24', 1000, JSON.stringify({ steps: 100 }));
  env.sql.prepare('INSERT INTO health_days VALUES(?,?,?,?)').run('u', '2026-12-25', 2000, JSON.stringify({ steps: 200 }));
  env.sql.prepare('INSERT INTO anki_stats VALUES(?,?,?)').run('u', 5000, JSON.stringify(ankiSnap(5000)));
  return { env, c };
}
const healthRows = (n = 2) => Array.from({ length: n }, (_, i) => ({ day: new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10), collected: 1000 + i, metrics: { steps: 100 + i } }));

test('V18.2 P0-03 备份导出：全部模块带明确状态/数量/SHA-256，不完整时标记 partial', async () => {
  const { c } = await setup();
  const { status, body } = await c.exportBackup('u');
  assert.equal(status, 200);
  assert.equal(body.status, 'complete');
  const expected = ['study', 'history', 'health', 'anki', 'weread', 'courses', 'examPlan', 'focus', 'algo', 'mistakes', 'review', 'planner', 'settings'];
  for (const m of expected) {
    assert.ok(body.moduleStatus[m], '缺少模块状态 ' + m);
    assert.ok(['complete', 'empty'].includes(body.moduleStatus[m].status), m + ' 状态应为 complete/empty');
    assert.match(body.moduleStatus[m].sha256 || body.moduleStatus[m].checksum || '', /^[0-9a-f]{64}$/);
  }
  assert.equal(body.moduleStatus.study.status, 'complete');
  assert.equal(body.moduleStatus.study.count, 1);
  assert.equal(body.moduleStatus.health.count, 2);
  assert.equal(body.moduleStatus.anki.count, 1);
  assert.equal(body.moduleStatus.history.status, 'empty');
  assert.equal(body.moduleStatus.weread.status, 'empty');
  assert.equal(body.modules.onlyBusinessData, true);
});

test('V18.2 P0-03 导出摘要可直接通过校验恢复（数量 + SHA-256 一致），且仅触碰所选模块', async () => {
  const { env, c } = await setup();
  await c.putStudy('b', baseState({ settings: { dailyGoal: 1 } }));
  const exp = (await c.exportBackup('u')).body;
  const payload = { requestId: 'int-ok-1', expectedRevision: 1, modules: ['health', 'anki'], mode: 'merge', backupStatus: exp.moduleStatus, data: { health: exp.modules.health, anki: exp.modules.anki } };
  const pv = await c.preview('b', payload);
  assert.equal(pv.status, 200, await pv.clone().text());
  const res = await c.restore('b', payload);
  assert.equal(res.status, 200, await res.clone().text());
  const rep = await res.json();
  assert.equal(rep.counts.health.received, 2);
  assert.equal(rep.counts.health.applied, 2);
  assert.equal(rep.counts.anki.applied, true);
  assert.equal(rep.studyTouched, false);
  const b = (await c.exportBackup('b')).body;
  assert.equal(b.moduleStatus.study.revision, undefined);
  assert.equal(b.modules.study.revision, 1);
  assert.equal(b.modules.health.length, 2);
  assert.equal(b.modules.anki.collected, 5000);
  void env;
});

test('V18.2 P0-03 状态枚举：failed/missing/corrupted/unsupported/unknown 一律 409 拒绝（预览与恢复）', async () => {
  const { c } = await setup();
  const data = { health: healthRows(1) };
  for (const st of ['failed', 'missing', 'corrupted', 'unsupported', 'unknown', 'bogus']) {
    const body = { requestId: 'st-' + st, expectedRevision: 1, modules: ['health'], mode: 'merge', backupStatus: { health: { status: st, count: 1 } }, data };
    const pv = await c.preview('u', body);
    assert.equal(pv.status, 409, st + ' preview');
    const pj = await pv.json();
    assert.equal(pj.error, 'module_incomplete', st);
    const res = await c.restore('u', body);
    assert.equal(res.status, 409, st + ' restore');
    assert.equal((await res.json()).error, 'module_incomplete', st);
  }
  // 显式缺少模块键 → missing；显式空状态对象 → unknown。
  for (const [bs, expect] of [[{ study: { status: 'complete' } }, 'missing'], [{ health: {} }, 'unknown'], [{ health: null }, 'missing']]) {
    const res = await c.preview('u', { requestId: 'st-x', expectedRevision: 1, modules: ['health'], data, backupStatus: bs });
    assert.equal(res.status, 409);
    const j = await res.json();
    assert.equal(j.error, 'module_incomplete');
    assert.ok(j.moduleStatus === expect || bs.health === undefined && j.moduleStatus === 'missing');
  }
});

test('V18.2 P0-03 legacy 旧版备份：默认只能安全合并，覆盖必须显式确认；不默认完整', async () => {
  const { c } = await setup();
  const legacyBody = (extra = {}) => ({ requestId: 'legacy-1', expectedRevision: 1, modules: ['health'], mode: 'merge', data: { health: healthRows(1) }, ...extra });
  // 无 backupStatus 的旧备份：合并允许。
  const merge = await c.restore('u', legacyBody());
  assert.equal(merge.status, 200, await merge.clone().text());
  const rep = await merge.json();
  assert.equal(rep.counts.health.applied, 1);
  // 覆盖模式：未确认 → 409 legacy_overwrite_forbidden。
  const ow = await c.restore('u', legacyBody({ requestId: 'legacy-2', mode: 'overwrite', confirm: true }));
  assert.equal(ow.status, 409);
  assert.equal((await ow.json()).error, 'legacy_overwrite_forbidden');
  // 显式确认旧版覆盖后允许。
  const ow2 = await c.restore('u', legacyBody({ requestId: 'legacy-3', mode: 'overwrite', confirm: true, confirmLegacy: true }));
  assert.equal(ow2.status, 200, await ow2.clone().text());
  // legacy 无清单但状态为 legacy 的模块在 preview 中也如实返回 status=legacy。
  const pv = await c.preview('u', legacyBody({ expectedRevision: 1 }));
  assert.equal(pv.status, 200);
  const pj = await pv.json();
  assert.equal(pj.health.status, 'legacy');
});

test('V18.2 P0-03 partial 部分备份：可安全合并补充，禁止覆盖；合并报告如实标明', async () => {
  const { c } = await setup();
  const body = (extra = {}) => ({ requestId: 'part-1', expectedRevision: 1, modules: ['health'], backupStatus: { health: { status: 'partial', count: 1 } }, data: { health: healthRows(1) }, ...extra });
  const pv = await c.preview('u', body({ mode: 'overwrite', confirm: true }));
  assert.equal(pv.status, 409);
  assert.equal((await pv.json()).error, 'partial_overwrite_forbidden');
  const ow = await c.restore('u', body({ mode: 'overwrite', confirm: true }));
  assert.equal(ow.status, 409);
  assert.equal((await ow.json()).error, 'partial_overwrite_forbidden');
  const merge = await c.restore('u', body());
  assert.equal(merge.status, 200, await merge.clone().text());
  const rep = await merge.json();
  assert.equal(rep.counts.health.status, 'partial');
  assert.equal(rep.counts.health.applied, 1);
});

test('V18.2 P0-03 empty 空模块：必须显式确认；空状态携带数据或完整状态无数据都属完整性失败', async () => {
  const { c } = await setup();
  const base = { requestId: 'empty-1', expectedRevision: 1, modules: ['health'], mode: 'merge' };
  // empty 数据为空但未确认 → 409
  let res = await c.restore('u', { ...base, backupStatus: { health: { status: 'empty', count: 0 } }, data: { health: [] } });
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'empty_requires_confirmation');
  // 确认后允许
  res = await c.restore('u', { ...base, requestId: 'empty-2', backupStatus: { health: { status: 'empty', count: 0 } }, data: { health: [] }, confirmEmpty: true });
  assert.equal(res.status, 200, await res.clone().text());
  // empty 但带数据 → module_integrity
  res = await c.restore('u', { ...base, requestId: 'empty-3', backupStatus: { health: { status: 'empty', count: 0 } }, data: { health: healthRows(1) }, confirmEmpty: true });
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'module_integrity');
  // complete 但数据为空 → module_integrity
  res = await c.restore('u', { ...base, requestId: 'empty-4', backupStatus: { health: { status: 'complete', count: 0 } }, data: { health: [] } });
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'module_integrity');
  // 空健康模块即使确认也不删除现有 2 天数据；被拒绝的空状态携带数据请求同样未写入
  const exp = (await c.exportBackup('u')).body;
  assert.equal(exp.modules.health.length, 2, '原有 2 天数据完整保留，未因空模块被清空');
  assert.deepEqual(exp.modules.health.map(r => r.day), ['2026-12-24', '2026-12-25']);
});

test('V18.2 P0-03 数量不符 / SHA-256 不符 / 摘要截断：拒绝并返回明确原因', async () => {
  const { c } = await setup();
  const rows = healthRows(2);
  const mk = (meta, extra = {}) => ({ requestId: 'integ-1', expectedRevision: 1, modules: ['health'], backupStatus: { health: { status: 'complete', ...meta } }, data: { health: rows }, ...extra });
  // 数量不符
  let res = await c.preview('u', mk({ count: 3 }));
  assert.equal(res.status, 409);
  let j = await res.json();
  assert.equal(j.error, 'module_integrity');
  assert.equal(j.reason, 'count_mismatch');
  // SHA-256 不符
  res = await c.preview('u', mk({ count: 2, sha256: '0'.repeat(64) }));
  assert.equal(res.status, 409);
  j = await res.json();
  assert.equal(j.error, 'module_integrity');
  assert.equal(j.reason, 'sha256_mismatch');
  // checksum 字段同样校验
  res = await c.preview('u', mk({ count: 2, checksum: 'f'.repeat(64) }));
  assert.equal(res.status, 409);
  assert.equal((await res.json()).reason, 'sha256_mismatch');
  // 截断为 1 条但声明 2 条 → 数量不符
  res = await c.preview('u', { requestId: 'integ-2', expectedRevision: 1, modules: ['health'], backupStatus: { health: { status: 'complete', count: 2 } }, data: { health: rows.slice(0, 1) } });
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'module_integrity');
  // 恢复同样拒绝且不写入
  res = await c.restore('u', mk({ count: 2, sha256: '0'.repeat(64) }));
  assert.equal(res.status, 409);
  const health = (await c.exportBackup('u')).body.modules.health;
  assert.equal(health.length, 2);
});

test('V18.2 P0-03 格式与边界：非法日期/超大数量/重复状态声明均拒绝', async () => {
  const { c } = await setup();
  const badDay = await c.preview('u', { requestId: 'fmt-1', expectedRevision: 1, modules: ['health'], backupStatus: { health: { status: 'complete' } }, data: { health: [{ day: '2026-02-30', collected: 1, metrics: {} }] } });
  assert.equal(badDay.status, 400);
  assert.equal((await badDay.json()).error, 'health_format');
  const badMetrics = await c.preview('u', { requestId: 'fmt-2', expectedRevision: 1, modules: ['health'], backupStatus: { health: { status: 'complete' } }, data: { health: [{ day: '2026-12-01', collected: 1, metrics: [] }] } });
  assert.equal(badMetrics.status, 400);
  const tooMany = await c.preview('u', { requestId: 'fmt-3', expectedRevision: 1, modules: ['health'], backupStatus: { health: { status: 'complete' } }, data: { health: Array.from({ length: 4001 }, (_, i) => ({ day: '2026-12-01', collected: i, metrics: {} })) } });
  assert.equal(tooMany.status, 400);
  assert.equal((await tooMany.json()).error, 'health_format');
});

test('V18.2 P0-03 超过 90 天健康备份完整导出并逐日恢复，不被分页截断', async () => {
  const { env, c } = await setup();
  const rows = Array.from({ length: 120 }, (_, i) => ({ day: new Date(Date.UTC(2026, 7, 1 + i)).toISOString().slice(0, 10), collected: 5000 + i, metrics: { steps: i } }));
  const exp = (await c.exportBackup('u')).body;
  const body = { requestId: 'big-health-1', expectedRevision: 1, modules: ['health'], mode: 'overwrite', confirm: true, backupStatus: exp.moduleStatus, data: { health: rows } };
  // 用真实导出的摘要校验此次 120 天备份：先重新导出含 120 天的账号
  await c.putStudy('big', baseState());
  // 直接构造带正确摘要的 backupStatus
  const payload = await (await import('../dist/server/index.js')).default.fetch(new Request('https://tracker.test/api/backup', { method: 'GET', headers: { 'oai-authenticated-user-id': 'big' } }), env);
  void payload;
  // 计算摘要的规范方式：导出一份等效备份（用预览只校验数据摘要：此处使用 /api/backup 对源账号写入后导出）
  env.sql.prepare('DELETE FROM health_days WHERE account=?').run('big');
  for (const r of rows) env.sql.prepare('INSERT INTO health_days VALUES(?,?,?,?)').run('big', r.day, r.collected, JSON.stringify(r.metrics));
  const bigExp = (await c.exportBackup('big')).body;
  assert.equal(bigExp.moduleStatus.health.status, 'complete');
  assert.equal(bigExp.moduleStatus.health.count, 120);
  assert.equal(bigExp.modules.health.length, 120);
  const res = await c.restore('u', { requestId: 'big-health-2', expectedRevision: 1, modules: ['health'], mode: 'overwrite', confirm: true, backupStatus: { health: bigExp.moduleStatus.health }, data: { health: bigExp.modules.health } });
  assert.equal(res.status, 200, await res.clone().text());
  const rep = await res.json();
  assert.equal(rep.counts.health.received, 120);
  assert.equal(rep.counts.health.applied, 120);
  const after = (await c.exportBackup('u')).body.modules.health;
  assert.equal(after.length, 120);
  assert.deepEqual(after.map(r => r.day), rows.map(r => r.day));
  void body; void exp;
});

test('V18.2 P0-03 多模块混合：任一模块不完整则整单拒绝，不写入任何模块', async () => {
  const { c } = await setup();
  const res = await c.restore('u', {
    requestId: 'mix-1', expectedRevision: 1, modules: ['study', 'health', 'anki'], mode: 'merge', allowAdditions: true,
    backupStatus: { study: { status: 'complete' }, health: { status: 'corrupted', count: 1 }, anki: { status: 'complete' } },
    data: { study: { state: baseState({ settings: { dailyGoal: 9 } }) }, health: healthRows(1), anki: null }
  });
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'module_incomplete');
  const b = (await c.exportBackup('u')).body;
  assert.equal(b.modules.study.revision, 1);
  assert.equal(b.modules.study.state.settings.dailyGoal, 4);
  assert.equal(b.modules.health.length, 2);
  assert.equal(b.modules.anki.collected, 5000);
});

test('V18.2 P0-03 旧格式 study 无效数据 / 基线格式错误均拒绝', async () => {
  const { c } = await setup();
  const bad = await c.preview('u', { requestId: 's-1', expectedRevision: 1, modules: ['study'], backupStatus: { study: { status: 'complete' } }, data: { study: { state: { schema: 1, courses: [] } } } });
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error, 'study_format');
  const invalid = await c.preview('u', { requestId: 's-2', expectedRevision: 1, modules: ['study'], backupStatus: { study: { status: 'complete' } }, data: { study: { state: baseState({ courses: 'bad' }) } } });
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).error, 'study_invalid');
  const badBase = await c.preview('u', { requestId: 's-3', expectedRevision: 1, modules: ['study'], backupStatus: { study: { status: 'complete' } }, data: { study: { state: baseState() } }, baselineState: [] });
  assert.equal(badBase.status, 400);
  assert.equal((await badBase.json()).error, 'baseline_format');
  void backupStatusAll;
});
