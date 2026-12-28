// V18.2 P0-05：恢复任务状态机（running → committing[与业务同批原子] → verified / failed / needs_recovery）
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './db.mjs';
import { client, baseState, jobRow } from './v182-helpers.mjs';

const healthBody = (rid, extra = {}) => ({
  requestId: rid, expectedRevision: 1, modules: ['health'], mode: 'merge',
  backupStatus: { health: { status: 'complete' } },
  data: { health: [{ day: '2026-12-26', collected: 1200, metrics: { steps: 12 } }] }, ...extra
});
const studyBody = (rid, goal = 7, extra = {}) => ({
  requestId: rid, expectedRevision: 1, modules: ['study'], mode: 'merge', allowAdditions: true,
  backupStatus: { study: { status: 'complete' } }, conflictChoices: { 'settings.dailyGoal': 'backup' },
  data: { study: { state: baseState({ settings: { dailyGoal: goal } }) } }, ...extra
});
async function setup() {
  const env = fixture();
  const c = client(env);
  await c.putStudy('u', baseState({ settings: { dailyGoal: 3 } }));
  env.sql.prepare('INSERT INTO health_days VALUES(?,?,?,?)').run('u', '2026-12-25', 1000, JSON.stringify({ steps: 10 }));
  return { env, c };
}

test('V18.2 P0-05 (1)(2)(12) 恢复完成：任务原子进入 verified，报告持久化，重复请求返回同一报告且不重复写', async () => {
  const { env, c } = await setup();
  const body = healthBody('sm-1');
  const res = await c.restore('u', body);
  assert.equal(res.status, 200, await res.clone().text());
  const report = await res.json();
  assert.equal(report.ok, true);
  assert.equal(report.verified, true);
  assert.equal(report.account, 'u');
  assert.equal(report.requestId, 'sm-1');
  assert.equal(report.mode, 'merge');
  assert.deepEqual(report.restored, ['health']);
  assert.equal(report.studyTouched, false);
  assert.equal(report.revision, 1);
  assert.equal(report.counts.health.applied, 1);
  assert.ok(report.restoredAt > 0);
  const job = jobRow(env, 'u', 'sm-1');
  assert.equal(job.status, 'verified');
  assert.equal(job.mode, 'merge');
  assert.equal(job.modules, 'health');
  assert.equal(job.body_hash.length, 64);
  assert.ok(job.finished_at > 0 && job.updated_at > 0);
  assert.deepEqual(JSON.parse(job.report), report);
  // 重放同一请求：直接返回持久化报告，不再次写入
  const replay = await c.restore('u', body);
  assert.equal(replay.status, 200);
  const again = await replay.json();
  assert.deepEqual(again, report);
  assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM backup_restore_jobs WHERE account=?').get('u').n, 1);
  assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM health_days WHERE account=?').get('u').n, 2);
  // 重放时即使携带不同 previewId 也不重复执行（已验证任务优先返回报告）
  const replay2 = await c.restore('u', healthBody('sm-1', { previewId: 'whatever-not-exist' }));
  assert.equal(replay2.status, 200);
  assert.deepEqual(await replay2.json(), report);
});

test('V18.2 P0-05 (3) 同一 requestId 不同恢复内容 → 409 request_id_conflict，旧成功结果与数据不变', async () => {
  const { env, c } = await setup();
  assert.equal((await c.restore('u', studyBody('sm-conflict', 7))).status, 200);
  const before = (await c.exportBackup('u')).body;
  const changed = await c.restore('u', studyBody('sm-conflict', 9));
  assert.equal(changed.status, 409);
  assert.equal((await changed.json()).error, 'request_id_conflict');
  const after = (await c.exportBackup('u')).body;
  assert.deepEqual(after.modules.study, before.modules.study);
  assert.equal(jobRow(env, 'u', 'sm-conflict').status, 'verified');
});

test('V18.2 P0-05 (4)(5) running 任务在 TTL 内拒绝重复，超时后允许同一 requestId 接管重试', async () => {
  const { env, c } = await setup();
  const now = Date.now();
  env.sql.prepare("INSERT INTO backup_restore_jobs(account,request_id,created_at,updated_at,status,expected_revision,mode,modules,body_hash,report) VALUES(?,?,?,?,?,?,?,?,?,?)")
    .run('u', 'sm-running', now, now, 'running', 1, 'merge', 'health', 'x'.repeat(64), null);
  const blocked = await c.restore('u', healthBody('sm-running'));
  // 注意：内容与占位任务不同，优先报告内容不一致（不是复用旧成功结果）
  assert.equal(blocked.status, 409);
  const bj = await blocked.json();
  assert.ok(['request_id_conflict', 'restore_in_progress'].includes(bj.error));
  // 同内容 running 且未超时 → restore_in_progress
  env.sql.prepare("DELETE FROM backup_restore_jobs WHERE account='u' AND request_id='sm-running'").run();
  env.sql.prepare('DELETE FROM health_days WHERE account=? AND day=?').run('u', '2026-12-26');
  const probeRes = await c.restore('u', healthBody('sm-probe'));
  assert.equal(probeRes.status, 200);
  const probeReport = await probeRes.json();
  // 直接读取当前 body_hash 构造同内容占位任务
  const job = jobRow(env, 'u', 'sm-probe');
  env.sql.prepare('DELETE FROM health_days WHERE account=? AND day=?').run('u', '2026-12-26');
  env.sql.prepare("UPDATE backup_restore_jobs SET status='running',report=NULL,updated_at=?,finished_at=NULL WHERE account='u' AND request_id='sm-probe'").run(now);
  const runningHit = await c.restore('u', healthBody('sm-probe'));
  assert.equal(runningHit.status, 409);
  const runningJson = await runningHit.json();
  assert.equal(runningJson.error, 'restore_in_progress');
  assert.equal(jobRow(env, 'u', 'sm-probe').status, 'running');
  void probeReport; void job;
  // 超过 TTL：允许接管同一请求并成功
  const old = Date.now() - 10 * 60 * 1000;
  env.sql.prepare("UPDATE backup_restore_jobs SET updated_at=?,created_at=? WHERE account='u' AND request_id='sm-probe'").run(old, old);
  const taken = await c.restore('u', healthBody('sm-probe'));
  assert.equal(taken.status, 200, await taken.clone().text());
  const rep = await taken.json();
  assert.equal(rep.ok, true);
  assert.equal(jobRow(env, 'u', 'sm-probe').status, 'verified');
  assert.equal(env.sql.prepare("SELECT COUNT(*) AS n FROM backup_restore_jobs WHERE account='u' AND request_id='sm-probe'").get().n, 1);
});

test('V18.2 P0-05 (6) 批内已置 committing：重试不重新合并/写入，直接回读收尾并返回 finalizedFromCommit 报告', async () => {
  const { env, c } = await setup();
  const put2 = await c.call('u', '/api/study', 'PUT', { state: baseState({ settings: { dailyGoal: 4 } }), revision: 1 });
  assert.equal(put2.status, 200);
  // 先成功恢复一次（版本到 3），得到真实已提交数据；再把任务改回 committing 模拟“提交后响应丢失”。
  const done = await (await c.restore('u', studyBody('sm-commit', 8, { expectedRevision: 2 }))).json();
  assert.equal(done.revision, 3);
  const savedReport = jobRow(env, 'u', 'sm-commit').report;
  const plan = JSON.parse(savedReport);
  // 恢复报告被持久化后任务行改写为 committing，模拟提交已完成但未置 verified
  env.sql.prepare("UPDATE backup_restore_jobs SET status='committing',report=? WHERE account='u' AND request_id='sm-commit'")
    .run(JSON.stringify({ pending: true, plan: { startedAt: plan.restoredAt, expectedRevision: 2, nextRevision: 3, mode: 'merge', modules: ['study'], counts: plan.counts, skipped: plan.skipped, anki: plan.anki } }));
  const retry = await c.restore('u', studyBody('sm-commit', 8, { expectedRevision: 2 }));
  assert.equal(retry.status, 200, await retry.clone().text());
  const rep = await retry.json();
  assert.equal(rep.finalizedFromCommit, true);
  assert.equal(rep.ok, true);
  assert.equal(rep.verified, true);
  assert.equal(rep.revision, 3, '不重复递增版本');
  assert.equal(rep.studyTouched, true);
  assert.equal(rep.counts.study.revision, 3);
  const after = (await c.exportBackup('u')).body;
  assert.equal(after.modules.study.revision, 3);
  assert.equal(after.modules.study.state.settings.dailyGoal, 8, '数据未被二次合并');
  assert.equal(after.modules.history.length, 2, '历史版本未重复写入');
  assert.equal(jobRow(env, 'u', 'sm-commit').status, 'verified');
});

test('V18.2 P0-05 (7) committing 状态但请求内容改变：仍先按 request_id_conflict 拒绝', async () => {
  const { env, c } = await setup();
  assert.equal((await c.restore('u', healthBody('sm-commit2'))).status, 200);
  env.sql.prepare("UPDATE backup_restore_jobs SET status='committing' WHERE account='u' AND request_id='sm-commit2'").run();
  const res = await c.restore('u', healthBody('sm-commit2', { data: { health: [{ day: '2026-12-27', collected: 1500, metrics: { steps: 15 } }] } }));
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'request_id_conflict');
});

test('V18.2 P0-05 (8) 提交前数据库批处理失败：整体回滚、任务标记 failed、同请求号可重试成功', async () => {
  const { env, c } = await setup();
  const orig = env.DB.batch;
  env.DB.batch = async () => { throw new Error('D1_DOWN'); };
  const res = await c.restore('u', studyBody('sm-fail', 6));
  assert.equal(res.status, 502);
  const j = await res.json();
  assert.equal(j.error, 'restore_failed');
  assert.equal(j.rolledBack, true);
  assert.equal(j.justCommitted, false);
  assert.equal(jobRow(env, 'u', 'sm-fail').status, 'failed');
  assert.equal((await c.exportBackup('u')).body.modules.study.revision, 1);
  env.DB.batch = orig;
  const retry = await c.restore('u', studyBody('sm-fail', 6));
  assert.equal(retry.status, 200, await retry.clone().text());
  const rep = await retry.json();
  assert.equal(rep.revision, 2);
  assert.equal(jobRow(env, 'u', 'sm-fail').status, 'verified');
  assert.equal((await c.exportBackup('u')).body.modules.study.state.settings.dailyGoal, 6);
});

test('V18.2 P0-05 (9) 非原子批处理出现部分写入但未置 committing：标记 needs_recovery，不得声称回滚成功', async () => {
  const { env, c } = await setup();
  const orig = env.DB.batch;
  env.DB.batch = async (items) => {
    // 只执行学习记录 UPDATE 与历史写入，不执行提交标记；随后抛错。
    orig.call(env.DB, items.slice(0, 3));
    throw new Error('CRASH_MID_BATCH');
  };
  const res = await c.restore('u', studyBody('sm-needs', 9));
  assert.equal(res.status, 502);
  const j = await res.json();
  assert.equal(j.error, 'restore_failed');
  assert.equal(j.rolledBack, false);
  assert.equal(j.justCommitted, true);
  assert.match(j.message, /安全快照/);
  assert.equal(jobRow(env, 'u', 'sm-needs').status, 'needs_recovery');
  const mid = (await c.exportBackup('u')).body;
  assert.equal(mid.modules.study.revision, 2, '模拟的部分写入确实发生');
  assert.equal(mid.modules.study.state.settings.dailyGoal, 9);
  env.DB.batch = orig;
  // 重试同一请求：因为学习记录版本已推进且任务未处于 committing，不静默重复执行
  const retry = await c.restore('u', studyBody('sm-needs', 9));
  assert.ok([409, 500].includes(retry.status));
  const rj = await retry.json();
  assert.ok(['revision_changed', 'restore_in_progress'].includes(rj.error), JSON.stringify(rj));
  const after = (await c.exportBackup('u')).body;
  assert.equal(after.modules.study.revision, 2, '不重复递增版本');
  assert.equal(after.modules.history.length, 1, '仅保留一次被替换的版本，不重复写入历史');
});

test('V18.2 P0-05 (10) committing 标记与真实数据不一致：回读校验失败，不置 verified', async () => {
  const { env, c } = await setup();
  // 先完成一次真实恢复取得与请求内容一致的 body_hash，再将任务标记与版本字段篡改为与真实数据不一致。
  const first = await c.restore('u', studyBody('sm-tamper', 5));
  assert.equal(first.status, 200);
  env.sql.prepare("UPDATE backup_restore_jobs SET status='committing',expected_revision=5 WHERE account='u' AND request_id='sm-tamper'").run();
  env.sql.prepare("DELETE FROM backup_restore_locks WHERE account='u'").run();
  const res = await c.restore('u', studyBody('sm-tamper', 5));
  assert.equal(res.status, 500);
  const j = await res.json();
  assert.equal(j.error, 'restore_verify_failed');
  assert.equal(j.justCommitted, true);
  assert.ok(j.missing.includes('study_committed_state'));
  assert.notEqual(jobRow(env, 'u', 'sm-tamper').status, 'verified');
  const after = (await c.exportBackup('u')).body;
  assert.equal(after.modules.study.revision, 2);
  assert.equal(after.modules.study.state.settings.dailyGoal, 5);
});

test('V18.2 P0-05 (11) 持锁执行期间：同 requestId 与不同 requestId 的并发请求均 409，任务表仅一条', async () => {
  const { env, c } = await setup();
  const orig = env.DB.batch;
  let release;
  const gate = new Promise(r => { release = r; });
  let held = false;
  env.DB.batch = async (items) => { if (!held) { held = true; await gate; } return orig.call(env.DB, items); };
  const firstP = c.restore('u', healthBody('sm-lock'));
  for (let i = 0; i < 60; i++) {
    if (jobRow(env, 'u', 'sm-lock')) break;
    await new Promise(r => setTimeout(r, 2));
  }
  assert.equal(jobRow(env, 'u', 'sm-lock').status, 'running');
  const same = await c.restore('u', healthBody('sm-lock'));
  assert.equal(same.status, 409);
  assert.equal((await same.json()).error, 'restore_in_progress');
  const diff = await c.restore('u', healthBody('sm-lock-2'));
  assert.equal(diff.status, 409);
  assert.equal((await diff.json()).error, 'restore_in_progress');
  release();
  assert.equal((await firstP).status, 200);
  env.DB.batch = orig;
  assert.equal(jobRow(env, 'u', 'sm-lock').status, 'verified');
  assert.equal(jobRow(env, 'u', 'sm-lock-2'), undefined);
});

test('V18.2 P0-05 (12) 非学习模块恢复：任务标记与健康写入同批原子提交，零行更新不得提示成功', async () => {
  const { env, c } = await setup();
  // 模拟批处理前任务状态被外部改变（不再 running）：所有带 jobGuard 的写入影响 0 行。
  const orig = env.DB.batch;
  env.DB.batch = async (items) => {
    env.sql.prepare("UPDATE backup_restore_jobs SET status='aborted' WHERE account='u' AND request_id='sm-guard'").run();
    return orig.call(env.DB, items);
  };
  const res = await c.restore('u', healthBody('sm-guard'));
  assert.equal(res.status, 409);
  const j = await res.json();
  assert.equal(j.error, 'restore_guard_failed');
  assert.equal((await c.exportBackup('u')).body.modules.health.length, 1, '未写入任何健康记录');
  env.DB.batch = orig;
  assert.notEqual(jobRow(env, 'u', 'sm-guard').status, 'verified');
  // 正常路径：成功时同一批里任务进入 verified 前先 committing，最终 verified
  let sawCommitMarker = false;
  env.DB.batch = async (items) => {
    const out = await orig.call(env.DB, items);
    const now = env.sql.prepare("SELECT status FROM backup_restore_jobs WHERE account='u' AND request_id='sm-guard2'").get();
    if (now && now.status === 'committing') sawCommitMarker = true;
    return out;
  };
  const ok = await c.restore('u', healthBody('sm-guard2'));
  assert.equal(ok.status, 200, await ok.clone().text());
  assert.equal(sawCommitMarker, true, '健康写入与 committing 标记在同一批提交');
  assert.equal(jobRow(env, 'u', 'sm-guard2').status, 'verified');
});

test('V18.2 P0-05 (13) 预览在成功后被消费；失败时不删除预览可重试', async () => {
  const { env, c } = await setup();
  const pvBody = { requestId: 'sm-pv', expectedRevision: 1, modules: ['health'], mode: 'merge', backupStatus: { health: { status: 'complete' } }, data: { health: [{ day: '2026-12-26', collected: 1300, metrics: { steps: 13 } }] } };
  const pv = await (await c.preview('u', pvBody)).json();
  assert.ok(pv.previewId);
  assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM backup_restore_previews WHERE preview_id=?').get(pv.previewId).n, 1);
  // 第一次失败（模拟批处理故障）→ 预览仍在
  const orig = env.DB.batch;
  env.DB.batch = async () => { throw new Error('FAIL'); };
  const failed = await c.restore('u', { ...pvBody, previewId: pv.previewId });
  assert.equal(failed.status, 502);
  env.DB.batch = orig;
  assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM backup_restore_previews WHERE preview_id=?').get(pv.previewId).n, 1);
  // 同请求号重试成功 → 预览被删除
  const ok = await c.restore('u', { ...pvBody, previewId: pv.previewId });
  assert.equal(ok.status, 200, await ok.clone().text());
  assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM backup_restore_previews WHERE preview_id=?').get(pv.previewId).n, 0);
});
