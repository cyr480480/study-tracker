// V18.2 P0-06：多模块单批事务、异常回滚、并发新数据保护与禁止重复执行。
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './db.mjs';
import { client, baseState, jobRow } from './v182-helpers.mjs';

const snap = (collected, n = 10) => ({ collected, decks: [{ path: ['A'], counts: [n, 0, 0, 0, 0, 0], days: [] }] });
const _ankiRow = (collected, n = 10) => ({ collected, payload: snap(collected, n) });
async function setup() {
  const env = fixture();
  const c = client(env);
  await c.putStudy('u', baseState({ settings: { dailyGoal: 3 } }));
  env.sql.prepare('INSERT INTO health_days VALUES(?,?,?,?)').run('u', '2026-12-24', 1000, JSON.stringify({ steps: 100 }));
  env.sql.prepare('INSERT INTO health_days VALUES(?,?,?,?)').run('u', '2026-12-25', 2000, JSON.stringify({ steps: 200 }));
  env.sql.prepare('INSERT INTO anki_stats VALUES(?,?,?)').run('u', 5000, JSON.stringify(snap(5000)));
  return { env, c };
}
const snapshotOf = async (c) => {
  const b = (await c.exportBackup('u')).body;
  return { rev: b.modules.study.revision, goal: b.modules.study.state.settings.dailyGoal, history: b.modules.history.length, health: b.modules.health, anki: b.modules.anki };
};
const multiBody = (rid, extra = {}) => ({
  requestId: rid, expectedRevision: 1, modules: ['study', 'health', 'anki'], mode: 'merge', allowAdditions: true,
  conflictChoices: { 'settings.dailyGoal': 'backup' },
  backupStatus: { study: { status: 'complete' }, health: { status: 'complete' }, anki: { status: 'complete' } },
  data: {
    study: { state: baseState({ settings: { dailyGoal: 9 } }) },
    health: [{ day: '2026-12-26', collected: 3000, metrics: { steps: 300 } }],
    anki: { collected: 6000, payload: snap(6000) }
  }, ...extra
});

test('V18.2 P0-06 多模块单批事务：批处理故障整体回滚，无部分写入；修复后同请求重试成功一次', async () => {
  const { env, c } = await setup();
  const before = await snapshotOf(c);
  const orig = env.DB.batch;
  env.DB.batch = async () => { throw new Error('D1_BATCH_FAILED'); };
  const res = await c.restore('u', multiBody('rb-multi'));
  assert.equal(res.status, 502);
  const j = await res.json();
  assert.equal(j.error, 'restore_failed');
  assert.equal(j.rolledBack, true);
  assert.equal(j.justCommitted, false);
  assert.match(j.message, /整体回滚/);
  assert.deepEqual(await snapshotOf(c), before, '学习记录/历史/健康/Anki 全部未变');
  assert.equal(jobRow(env, 'u', 'rb-multi').status, 'failed');
  env.DB.batch = orig;
  const retry = await c.restore('u', multiBody('rb-multi'));
  assert.equal(retry.status, 200, await retry.clone().text());
  const rep = await retry.json();
  assert.equal(rep.revision, 2);
  assert.equal(rep.studyTouched, true);
  assert.equal(rep.counts.study.changes, 1);
  assert.equal(rep.counts.health.applied, 1);
  assert.equal(rep.counts.anki.applied, true);
  const after = await snapshotOf(c);
  assert.equal(after.rev, 2);
  assert.equal(after.goal, 9);
  assert.equal(after.history, 1);
  assert.equal(after.health.length, 3);
  assert.equal(after.anki.collected, 6000);
  assert.equal(jobRow(env, 'u', 'rb-multi').status, 'verified');
});

test('V18.2 P0-06 CAS 0 行（并发修改学习记录）：整体守卫使其他模块也 0 写入，不提示成功', async () => {
  const { env, c } = await setup();
  const before = await snapshotOf(c);
  const orig = env.DB.batch;
  env.DB.batch = async (items) => {
    // 在真正提交前另一请求推进了学习记录版本 → 所有带 guard 的写入影响 0 行
    env.sql.prepare('UPDATE study_records SET revision=revision+1 WHERE account=?').run('u');
    return orig.call(env.DB, items);
  };
  const res = await c.restore('u', multiBody('rb-cas'));
  assert.equal(res.status, 409);
  const j = await res.json();
  assert.equal(j.error, 'revision_changed');
  assert.equal(j.rolledBack, true);
  const after = await snapshotOf(c);
  assert.equal(after.rev, before.rev + 1, '外部并发写入保留');
  assert.equal(after.goal, before.goal, '恢复未覆盖学习记录内容');
  assert.equal(after.history, before.history, '未写入历史版本');
  assert.equal(after.health.length, before.health.length, '健康模块因守卫 0 行写入');
  assert.equal(after.anki.collected, before.anki.collected, 'Anki 因守卫 0 行写入');
  assert.notEqual(jobRow(env, 'u', 'rb-cas').status, 'verified');
  env.DB.batch = orig;
});

test('V18.2 P0-06 健康覆盖恢复只替换不晚于备份范围的记录，保留恢复期间其他设备写入的更新天数', async () => {
  const { env, c } = await setup();
  env.sql.prepare('INSERT INTO health_days VALUES(?,?,?,?)').run('u', '2026-12-27', 9000, JSON.stringify({ steps: 9000 }));
  const body = {
    requestId: 'rb-health-ow', expectedRevision: 1, modules: ['health'], mode: 'overwrite', confirm: true,
    backupStatus: { health: { status: 'complete' } },
    data: { health: [{ day: '2026-12-24', collected: 1500, metrics: { steps: 150 } }, { day: '2026-12-25', collected: 2500, metrics: { steps: 250 } }, { day: '2026-12-27', collected: 2500, metrics: { steps: 250 } }] }
  };
  const res = await c.restore('u', body);
  assert.equal(res.status, 200, await res.clone().text());
  const after = (await c.exportBackup('u')).body.modules.health;
  const day = d => after.find(r => r.day === d);
  assert.equal(day('2026-12-24').collected, 1500, '较早记录被覆盖');
  assert.equal(day('2026-12-25').collected, 2500, '较早记录被覆盖');
  assert.equal(day('2026-12-27').collected, 9000, '恢复期间新写入的更新记录不被删除/回退');
  assert.equal(day('2026-12-26'), undefined, '未出现在备份中的旧范围外记录本就不存在');
  assert.equal(after.length, 3);
});

test('V18.2 P0-06 健康合并恢复：同日较新记录不被旧备份降级，新日期正常补充', async () => {
  const { env, c } = await setup();
  env.sql.prepare('INSERT INTO health_days VALUES(?,?,?,?)').run('u', '2026-12-26', 9000, JSON.stringify({ steps: 9000 }));
  const body = {
    requestId: 'rb-health-merge', expectedRevision: 1, modules: ['health'], mode: 'merge',
    backupStatus: { health: { status: 'complete' } },
    data: { health: [{ day: '2026-12-25', collected: 2500, metrics: { steps: 250 } }, { day: '2026-12-26', collected: 100, metrics: { steps: 1 } }, { day: '2026-12-23', collected: 500, metrics: { steps: 50 } }] }
  };
  const res = await c.restore('u', body);
  assert.equal(res.status, 200, await res.clone().text());
  const rep = await res.json();
  assert.equal(rep.counts.health.received, 3);
  assert.equal(rep.counts.health.applied, 2, '保留较新当前值的同日记录不计入覆盖写入');
  assert.equal(rep.studyTouched, false);
  const after = (await c.exportBackup('u')).body.modules.health;
  const byDay = Object.fromEntries(after.map(r => [r.day, r]));
  assert.equal(byDay['2026-12-26'].collected, 9000, '同日较新的当前记录不被旧备份覆盖');
  assert.equal(byDay['2026-12-25'].collected, 2500);
  assert.equal(byDay['2026-12-23'].collected, 500);
  assert.equal(byDay['2026-12-24'].collected, 1000, '当前记录完整保留');
});

test('V18.2 P0-06 Anki 合并恢复条件更新：批内到达更新快照时不回退、不重复执行，报告如实记录跳过', async () => {
  const { env, c } = await setup();
  const pv = await (await c.preview('u', { requestId: 'rb-anki-race', expectedRevision: 1, modules: ['anki'], mode: 'merge', backupStatus: { anki: { status: 'complete' } }, data: { anki: { collected: 6000, payload: snap(6000) } } })).json();
  assert.equal(pv.anki.action, 'update');
  const orig = env.DB.batch;
  env.DB.batch = async (items) => {
    // 恢复执行前，自动同步写入了更新的 Anki 快照（7000）
    env.sql.prepare('INSERT OR REPLACE INTO anki_stats(account,collected,payload) VALUES(?,?,?)').run('u', 7000, JSON.stringify(snap(7000)));
    return orig.call(env.DB, items);
  };
  const res = await c.restore('u', { requestId: 'rb-anki-race', expectedRevision: 1, modules: ['anki'], mode: 'merge', backupStatus: { anki: { status: 'complete' } }, data: { anki: { collected: 6000, payload: snap(6000) } } });
  assert.equal(res.status, 200, await res.clone().text());
  const rep = await res.json();
  assert.equal(rep.counts.anki.action, 'update');
  assert.equal(rep.counts.anki.changes, 0);
  assert.equal(rep.counts.anki.applied, false);
  assert.equal(rep.skipped.anki, 'newer_snapshot_arrived');
  const after = (await c.exportBackup('u')).body.modules.anki;
  assert.equal(after.collected, 7000, '更新快照未被旧恢复回退');
  env.DB.batch = orig;
  assert.equal(jobRow(env, 'u', 'rb-anki-race').status, 'verified');
});

test('V18.2 P0-06 Anki 同时间戳不同内容：拒绝静默覆盖，要求显式选择当前或备份', async () => {
  const { c } = await setup();
  const base = { requestId: 'rb-anki-eq', expectedRevision: 1, modules: ['anki'], mode: 'merge', backupStatus: { anki: { status: 'complete' } }, data: { anki: { collected: 5000, payload: snap(5000, 99) } } };
  const pv = await (await c.preview('u', base)).json();
  assert.equal(pv.anki.action, 'conflict');
  const noChoice = await c.restore('u', base);
  assert.equal(noChoice.status, 409);
  assert.equal((await noChoice.json()).error, 'anki_conflict');
  assert.equal((await c.exportBackup('u')).body.modules.anki.payload.decks[0].counts[0], 10, '未写入');
  const keep = await c.restore('u', { ...base, requestId: 'rb-anki-eq-1', ankiChoice: 'current' });
  assert.equal(keep.status, 200, await keep.clone().text());
  const keepRep = await keep.json();
  assert.equal(keepRep.counts.anki.action, 'skip');
  assert.equal(keepRep.skipped.anki, 'conflict_keep_current');
  assert.equal((await c.exportBackup('u')).body.modules.anki.payload.decks[0].counts[0], 10);
  const useBak = await c.restore('u', { ...base, requestId: 'rb-anki-eq-2', ankiChoice: 'backup' });
  assert.equal(useBak.status, 200, await useBak.clone().text());
  const bakRep = await useBak.json();
  assert.equal(bakRep.counts.anki.action, 'update_equal_choice');
  assert.equal(bakRep.counts.anki.applied, true);
  assert.equal((await c.exportBackup('u')).body.modules.anki.payload.decks[0].counts[0], 99);
});

test('V18.2 P0-06 Anki 覆盖降级必须显式确认；确认后替换并回读校验', async () => {
  const { c } = await setup();
  const body = { requestId: 'rb-anki-dg', expectedRevision: 1, modules: ['anki'], mode: 'overwrite', confirm: true, backupStatus: { anki: { status: 'complete' } }, data: { anki: { collected: 4000, payload: snap(4000, 3) } } };
  const pv = await (await c.preview('u', body)).json();
  assert.equal(pv.anki.downgrade, true);
  const no = await c.restore('u', body);
  assert.equal(no.status, 409);
  assert.equal((await no.json()).error, 'downgrade_requires_confirmation');
  assert.equal((await c.exportBackup('u')).body.modules.anki.collected, 5000);
  const ok = await c.restore('u', { ...body, requestId: 'rb-anki-dg2', confirmDowngrade: true });
  assert.equal(ok.status, 200, await ok.clone().text());
  const rep = await ok.json();
  assert.equal(rep.counts.anki.action, 'replace');
  assert.equal(rep.counts.anki.applied, true);
  assert.equal((await c.exportBackup('u')).body.modules.anki.collected, 4000);
});

test('V18.2 P0-06 提交后回读校验失败：不置 verified，不用同一请求重复写入，任务保留待恢复状态', async () => {
  const { env, c } = await setup();
  const orig = env.DB.batch;
  let tamper = true;
  env.DB.batch = async (items) => {
    const out = await orig.call(env.DB, items);
    if (tamper) {
      tamper = false;
      // 模拟提交后存储内容被破坏：同 revision/token 但 payload 不同
      const deflated = new Uint8Array(await new Response(new Response(JSON.stringify(baseState({ settings: { dailyGoal: 999 } }))).body.pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
      env.sql.prepare('UPDATE study_records SET payload=? WHERE account=?').run(deflated, 'u');
    }
    return out;
  };
  const body = { requestId: 'rb-verify', expectedRevision: 1, modules: ['study'], mode: 'merge', conflictChoices: { 'settings.dailyGoal': 'backup' }, backupStatus: { study: { status: 'complete' } }, data: { study: { state: baseState({ settings: { dailyGoal: 6 } }) } } };
  const res = await c.restore('u', body);
  assert.equal(res.status, 500);
  const j = await res.json();
  assert.equal(j.error, 'restore_verify_failed');
  assert.ok(j.missing.includes('study_payload') || j.missing.includes('study_state_hash'));
  let job = jobRow(env, 'u', 'rb-verify');
  assert.equal(job.status, 'committing');
  assert.equal(JSON.parse(job.report).pending, true, '任务仅保留待收尾计划，不含成功报告');
  assert.notEqual(JSON.parse(job.report).ok, true);
  assert.equal(JSON.parse(job.report).plan.counts.study.changes, 1);
  // 重试同一请求：任务处于 committing，只做回读校验；状态哈希不符 → 继续拒绝，不重复写入
  const retry = await c.restore('u', body);
  assert.equal(retry.status, 500);
  const rj = await retry.json();
  assert.equal(rj.error, 'restore_verify_failed');
  job = jobRow(env, 'u', 'rb-verify');
  assert.notEqual(job.status, 'verified');
  env.DB.batch = orig;
  const after = (await c.exportBackup('u')).body;
  assert.equal(after.modules.study.revision, 2, '版本只提升一次，未重复执行');
  assert.equal(after.modules.history.length, 1, '历史未重复写入');
});

test('V18.2 P0-06 提交标记与业务数据同批：健康恢复成功时 committing 与数据同时可见，重试收尾不重复写入', async () => {
  const { env, c } = await setup();
  let observed = null;
  const orig = env.DB.batch;
  env.DB.batch = async (items) => {
    const out = await orig.call(env.DB, items);
    observed = {
      job: env.sql.prepare("SELECT status FROM backup_restore_jobs WHERE account='u' AND request_id='rb-commit-health'").get().status,
      row: env.sql.prepare("SELECT collected FROM health_days WHERE account='u' AND day='2026-12-26'").get()
    };
    return out;
  };
  const body = { requestId: 'rb-commit-health', expectedRevision: 1, modules: ['health'], mode: 'merge', backupStatus: { health: { status: 'complete' } }, data: { health: [{ day: '2026-12-26', collected: 3600, metrics: { steps: 360 } }] } };
  const ok = await c.restore('u', body);
  assert.equal(ok.status, 200, await ok.clone().text());
  assert.equal(observed.job, 'committing', '批处理内数据与 committing 标记同时落地');
  assert.ok(observed.row && observed.row.collected === 3600);
  // 模拟响应丢失后重试：先改为 committing（批内已提交），再重放应只收尾
  env.sql.prepare("UPDATE backup_restore_jobs SET status='committing',report=? WHERE account='u' AND request_id='rb-commit-health'")
    .run(JSON.stringify({ pending: true, plan: { startedAt: Date.now(), counts: { health: { received: 1, applied: 1 } }, skipped: {} } }));
  env.DB.batch = orig;
  const replay = await c.restore('u', body);
  assert.equal(replay.status, 200, await replay.clone().text());
  const rep = await replay.json();
  assert.equal(rep.finalizedFromCommit, true);
  assert.equal(rep.counts.health.applied, 1);
  const after = (await c.exportBackup('u')).body.modules.health;
  assert.equal(after.length, 3);
  assert.equal(after.find(r => r.day === '2026-12-26').collected, 3600);
});
