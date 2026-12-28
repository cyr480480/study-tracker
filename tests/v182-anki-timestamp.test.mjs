// V18.2 P1-01：Anki 双时间戳 anki.collected 与 anki.payload.collected 一致性校验（安全整数/一致/防提升/旧版兼容）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './db.mjs';
import { client, baseState } from './v182-helpers.mjs';

const snap = (collected, n = 10) => ({ collected, decks: [{ path: ['A'], counts: [n, 0, 0, 0, 0, 0], days: [] }] });
async function setup() {
  const env = fixture();
  const c = client(env);
  await c.putStudy('u', baseState());
  env.sql.prepare('INSERT INTO anki_stats VALUES(?,?,?)').run('u', 5000, JSON.stringify(snap(5000)));
  return { env, c };
}
const ankiBody = (collected, bakCollected = collected, extra = {}) => ({
  requestId: 'ts-' + Math.random().toString(36).slice(2, 10), expectedRevision: 1, modules: ['anki'], mode: 'merge',
  backupStatus: { anki: { status: 'complete' } },
  data: { anki: { collected, payload: snap(bakCollected) } }, ...extra
});
const currentAnki = async (c) => (await c.exportBackup('u')).body.modules.anki;

test('V18.2 P1-01 双时间戳一致且合法：bulk 恢复接受并回读一致', async () => {
  const { c } = await setup();
  const res = await c.restore('u', ankiBody(6000, 6000));
  assert.equal(res.status, 200, await res.clone().text());
  const rep = await res.json();
  assert.equal(rep.counts.anki.applied, true);
  const cur = await currentAnki(c);
  assert.equal(cur.collected, 6000);
  assert.equal(cur.payload.collected, 6000);
});

test('V18.2 P1-01 外层与内层不一致：预览与恢复均 400 anki_timestamp_mismatch，绝不按外层值提升/降级', async () => {
  const { c } = await setup();
  // 外层较新（试图把旧内层快照提升优先级）
  let res = await c.preview('u', ankiBody(6000, 5500));
  assert.equal(res.status, 400);
  let j = await res.json();
  assert.equal(j.error, 'anki_timestamp_mismatch');
  assert.equal(j.outer, 6000);
  assert.equal(j.inner, 5500);
  res = await c.restore('u', ankiBody(6000, 5500));
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'anki_timestamp_mismatch');
  // 外层较旧（内层较新，防止静默降级外层）
  res = await c.restore('u', ankiBody(4500, 6000));
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'anki_timestamp_mismatch');
  // 覆盖模式同样拒绝，且即使 confirmDowngrade 也不放行不一致快照
  res = await c.restore('u', ankiBody(6000, 5500, { mode: 'overwrite', confirm: true, confirmDowngrade: true }));
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'anki_timestamp_mismatch');
  const cur = await currentAnki(c);
  assert.equal(cur.collected, 5000, '当前快照未被改动');
  assert.equal(cur.payload.collected, 5000);
});

test('V18.2 P1-01 非法时间戳：负数/浮点/字符串/null/缺失/NaN 均 400 anki_timestamp_invalid', async () => {
  const { c } = await setup();
  const bad = [undefined, null, '6000', 6000.5, -1, -6000, Number.MAX_SAFE_INTEGER + 2, Number.NaN, true, {}, []];
  for (const outer of bad) {
    const res = await c.preview('u', ankiBody(outer, 6000));
    assert.equal(res.status, 400, 'outer=' + String(outer));
    assert.equal((await res.json()).error, 'anki_timestamp_invalid', 'outer=' + String(outer));
  }
  for (const inner of [undefined, null, '6000', 6000.5, -1, Number.MAX_SAFE_INTEGER + 2, true]) {
    const res = await c.preview('u', { requestId: 'ts-inner-' + Math.random().toString(36).slice(2, 8), expectedRevision: 1, modules: ['anki'], mode: 'merge', backupStatus: { anki: { status: 'complete' } }, data: { anki: { collected: 6000, payload: snap(inner) } } });
    assert.equal(res.status, 400, 'inner=' + String(inner));
    assert.equal((await res.json()).error, 'anki_timestamp_invalid', 'inner=' + String(inner));
  }
  assert.equal((await currentAnki(c)).collected, 5000);
});

test('V18.2 P1-01 未来时间边界：超过当前时间 +10 分钟的任一快照拒绝，10 分钟内允许', async () => {
  const { c } = await setup();
  const now = Date.now();
  let res = await c.preview('u', ankiBody(now + 650000, now + 650000));
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'anki_timestamp_invalid');
  res = await c.preview('u', ankiBody(now + 500000, now + 500000));
  assert.equal(res.status, 200, await res.clone().text());
  // 0 是合法安全整数（时间戳下限），旧快照在合并模式被安全跳过而非报 400
  res = await c.restore('u', ankiBody(0, 0));
  assert.equal(res.status, 200, await res.clone().text());
  const rep = await res.json();
  assert.equal(rep.counts.anki.action, 'skip');
  assert.equal(rep.skipped.anki, 'current_newer');
  assert.equal((await currentAnki(c)).collected, 5000);
});

test('V18.2 P1-01 旧版无 backupStatus 备份：一致时间戳可安全合并，不一致时间戳仍明确拒绝（不默认信任外层）', async () => {
  const { c } = await setup();
  const legacyOk = { requestId: 'ts-legacy-ok', expectedRevision: 1, modules: ['anki'], mode: 'merge', data: { anki: { collected: 5600, payload: snap(5600) } } };
  const ok = await c.restore('u', legacyOk);
  assert.equal(ok.status, 200, await ok.clone().text());
  assert.equal((await currentAnki(c)).collected, 5600);
  const legacyBad = { requestId: 'ts-legacy-bad', expectedRevision: 1, modules: ['anki'], mode: 'merge', data: { anki: { collected: 5700, payload: snap(5600) } } };
  const bad = await c.restore('u', legacyBad);
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error, 'anki_timestamp_mismatch');
  // 旧版覆盖仍需 confirmLegacy；即便确认，不一致时间戳仍被拒绝
  const legacyOw = { requestId: 'ts-legacy-ow', expectedRevision: 1, modules: ['anki'], mode: 'overwrite', confirm: true, confirmLegacy: true, data: { anki: { collected: 5700, payload: snap(5600) } } };
  const ow = await c.restore('u', legacyOw);
  assert.equal(ow.status, 400);
  assert.equal((await ow.json()).error, 'anki_timestamp_mismatch');
  assert.equal((await currentAnki(c)).collected, 5600);
});

test('V18.2 P1-01 导出遇到库内双时间戳不一致的旧数据：如实导出，恢复时按一致性校验拒绝，不静默改写', async () => {
  const { env, c } = await setup();
  env.sql.prepare('UPDATE anki_stats SET collected=?, payload=? WHERE account=?').run(5000, JSON.stringify(snap(4000)), 'u');
  const exp = (await c.exportBackup('u')).body;
  assert.equal(exp.modules.anki.collected, 5000);
  assert.equal(exp.modules.anki.payload.collected, 4000);
  const res = await c.restore('u', { requestId: 'ts-db-mismatch', expectedRevision: 1, modules: ['anki'], mode: 'merge', backupStatus: exp.moduleStatus, data: { anki: exp.modules.anki } });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'anki_timestamp_mismatch');
  const cur = await currentAnki(c);
  assert.equal(cur.collected, 5000);
  assert.equal(cur.payload.collected, 4000, '未擅自覆盖库内原始快照');
});

test('V18.2 P1-01 新快照更新 / 同时间戳同内容跳过 / 同时间戳不同内容冲突', async () => {
  const { c } = await setup();
  // 同时间戳同内容 → skip unchanged
  let res = await c.restore('u', ankiBody(5000, 5000));
  assert.equal(res.status, 200);
  let rep = await res.json();
  assert.equal(rep.counts.anki.action, 'skip');
  assert.equal(rep.skipped.anki, 'unchanged');
  // 较旧快照 → skip current_newer
  res = await c.restore('u', ankiBody(4000, 4000));
  rep = await res.json();
  assert.equal(rep.skipped.anki, 'current_newer');
  // 较新快照 → update
  res = await c.restore('u', ankiBody(6000, 6000));
  rep = await res.json();
  assert.equal(rep.counts.anki.action, 'update');
  assert.equal(rep.counts.anki.applied, true);
  // 同时间戳不同内容 → 409 anki_conflict（未选择）/选择当前跳过 / 选择备份更新
  const diff = await c.restore('u', ankiBody(6000, 6000, { data: { anki: { collected: 6000, payload: snap(6000, 88) } } }));
  assert.equal(diff.status, 409);
  assert.equal((await diff.json()).error, 'anki_conflict');
  const chooseCur = await c.restore('u', ankiBody(6000, 6000, { data: { anki: { collected: 6000, payload: snap(6000, 88) } }, ankiChoice: 'current' }));
  assert.equal(chooseCur.status, 200);
  rep = await chooseCur.json();
  assert.equal(rep.skipped.anki, 'conflict_keep_current');
  assert.equal((await currentAnki(c)).payload.decks[0].counts[0], 10);
  const chooseBak = await c.restore('u', ankiBody(6000, 6000, { data: { anki: { collected: 6000, payload: snap(6000, 88) } }, ankiChoice: 'backup' }));
  assert.equal(chooseBak.status, 200);
  rep = await chooseBak.json();
  assert.equal(rep.counts.anki.action, 'update_equal_choice');
  assert.equal(rep.counts.anki.applied, true);
  assert.equal((await currentAnki(c)).payload.decks[0].counts[0], 88);
});

test('V18.2 P1-01 覆盖模式：时间戳变旧或卡片/作答/用时下降均需 confirmDowngrade；升级无需确认', async () => {
  const { c } = await setup();
  const ow = (collected, n, extra = {}) => ({ requestId: 'ts-ow-' + Math.random().toString(36).slice(2, 8), expectedRevision: 1, modules: ['anki'], mode: 'overwrite', confirm: true, backupStatus: { anki: { status: 'complete' } }, data: { anki: { collected, payload: snap(collected, n) } }, ...extra });
  // 时间戳更旧
  let res = await c.restore('u', ow(4500, 20));
  assert.equal(res.status, 409);
  let j = await res.json();
  assert.equal(j.error, 'downgrade_requires_confirmation');
  assert.equal(j.downgrade, true);
  assert.ok(j.currentSummary && j.backupSummary);
  // 时间戳相同但卡片数减少
  res = await c.restore('u', ow(5000, 3));
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'downgrade_requires_confirmation');
  // 确认降级后成功
  res = await c.restore('u', ow(5000, 3, { confirmDowngrade: true }));
  assert.equal(res.status, 200, await res.clone().text());
  const cur = await currentAnki(c);
  assert.equal(cur.collected, 5000);
  assert.equal(cur.payload.decks[0].counts[0], 3);
  // 时间戳更新且卡片更多 → 无需降级确认
  res = await c.restore('u', ow(5200, 12));
  assert.equal(res.status, 200, await res.clone().text());
  assert.equal((await currentAnki(c)).payload.decks[0].counts[0], 12);
});

test('V18.2 P1-01 时间戳类型严格：数值字符串、浮点、超大整数、布尔均不当作安全整数', async () => {
  const { c } = await setup();
  for (const v of ['5000', '0x1388', ' 5000 ', 5000.0000001, 1e20, 2 ** 53, false]) {
    const res = await c.preview('u', { requestId: 'ts-strict', expectedRevision: 1, modules: ['anki'], mode: 'merge', backupStatus: { anki: { status: 'complete' } }, data: { anki: { collected: v, payload: snap(5000) } } });
    assert.equal(res.status, 400, 'value=' + String(v));
    assert.equal((await res.json()).error, 'anki_timestamp_invalid', 'value=' + String(v));
  }
});

test('V18.2 P1-01 结构损坏：时间戳一致但 payload 不是合法 Anki 快照 → anki_format，不写入', async () => {
  const { c } = await setup();
  const res = await c.restore('u', { requestId: 'ts-fmt', expectedRevision: 1, modules: ['anki'], mode: 'merge', backupStatus: { anki: { status: 'complete' } }, data: { anki: { collected: 6000, payload: { collected: 6000, decks: 'bad' } } } });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'anki_format');
  assert.equal((await currentAnki(c)).collected, 5000);
});

test('V18.2 P1-01 摘要校验与双时间戳同时生效：内容正确但摘要不符仍拒绝，双时间戳一致也不能绕过完整性', async () => {
  const { c } = await setup();
  const res = await c.restore('u', {
    requestId: 'ts-hash', expectedRevision: 1, modules: ['anki'], mode: 'merge',
    backupStatus: { anki: { status: 'complete', count: 1, sha256: 'a'.repeat(64) } },
    data: { anki: { collected: 6000, payload: snap(6000) } }
  });
  assert.equal(res.status, 409);
  const j = await res.json();
  assert.equal(j.error, 'module_integrity');
  assert.equal(j.reason, 'sha256_mismatch');
  assert.equal((await currentAnki(c)).collected, 5000);
});
