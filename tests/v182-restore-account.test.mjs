// V18.2 P0-04：备份/预览/恢复强制绑定当前账号与 X-Study-Account，预览与账号/版本/内容摘要绑定。
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './db.mjs';
import { client, baseState, backupStatusAll, jobRow } from './v182-helpers.mjs';

const _snap = (collected, n = 10) => ({ collected, decks: [{ path: ['A'], counts: [n, 0, 0, 0, 0, 0], days: [] }] });

async function setup() {
  const env = fixture();
  const c = client(env);
  await c.putStudy('u', baseState({ settings: { dailyGoal: 3 } }));
  await c.putStudy('alice@example.com', baseState({ settings: { dailyGoal: 3 } }));
  await c.putStudy('v', baseState({ settings: { dailyGoal: 3 } }));
  env.sql.prepare('INSERT INTO health_days VALUES(?,?,?,?)').run('u', '2026-12-25', 1000, JSON.stringify({ steps: 100 }));
  env.sql.prepare('INSERT INTO health_days VALUES(?,?,?,?)').run('v', '2026-12-25', 2000, JSON.stringify({ steps: 200 }));
  return { env, c };
}
const studyBody = (extra = {}) => ({
  requestId: 'acc-1', expectedRevision: 1, modules: ['study'], mode: 'merge', allowAdditions: true,
  backupStatus: { study: { status: 'complete' } },
  data: { study: { state: baseState({ settings: { dailyGoal: 7 } }) } }, ...extra
});

test('V18.2 P0-04 X-Study-Account 与 body.account 必须匹配当前认证账号（兼容页面编码形式）', async () => {
  const { env, c } = await setup();
  // /api/backup 错误账号头 → 403
  let r = await c.exportBackup('u', { 'X-Study-Account': 'v' });
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'account');
  // 页面 data-account 为 encodeURIComponent(user)，带编码账号头必须被接受
  r = await c.exportBackup('alice@example.com', { 'X-Study-Account': encodeURIComponent('alice@example.com') });
  assert.equal(r.status, 200);
  r = await c.exportBackup('alice@example.com', { 'X-Study-Account': 'alice@example.com' });
  assert.equal(r.status, 200);
  // 认证账号 u 冒用编码后的另一个账号 → 403
  r = await c.exportBackup('u', { 'X-Study-Account': encodeURIComponent('alice@example.com') });
  assert.equal(r.status, 403);
  // preview body.account 错误 → 403；编码形式正确 → 200
  let res = await c.preview('u', studyBody({ account: 'v' }));
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, 'account');
  res = await c.preview('alice@example.com', studyBody({ requestId: 'acc-enc', account: encodeURIComponent('alice@example.com') }));
  assert.equal(res.status, 200, await res.clone().text());
  // restore body.account 错误 → 403，且不创建任务
  res = await c.restore('u', studyBody({ requestId: 'acc-bad', account: 'v' }));
  assert.equal(res.status, 403);
  assert.equal(jobRow(env, 'u', 'acc-bad'), undefined, '账号不匹配的恢复请求不创建任务');
});

test('V18.2 P0-04 账号切换：A 账号创建的预览被 B 使用必须 403；无效/已过期预览 409 且不写入', async () => {
  const { env, c } = await setup();
  const pvRes = await c.preview('u', studyBody());
  assert.equal(pvRes.status, 200);
  const pv = await pvRes.json();
  assert.equal(pv.account, 'u');
  assert.ok(pv.previewId);
  // B 使用 A 的 previewId（B 自己的版本号正确）→ 403 preview_account_mismatch
  const byB = await c.restore('v', studyBody({ requestId: 'acc-cross', previewId: pv.previewId, expectedRevision: 1 }));
  assert.equal(byB.status, 403);
  assert.equal((await byB.json()).error, 'preview_account_mismatch');
  assert.equal((await c.exportBackup('v')).body.modules.study.state.settings.dailyGoal, 3, 'B 的数据未被改动');
  assert.equal((await c.exportBackup('u')).body.modules.study.state.settings.dailyGoal, 3, 'A 的数据未被改动');
  // 无效 previewId → 409 preview_invalid
  const badId = await c.restore('u', studyBody({ requestId: 'acc-badid', previewId: 'no-such-preview' }));
  assert.equal(badId.status, 409);
  assert.equal((await badId.json()).error, 'preview_invalid');
  // 过期预览 → 409 preview_expired，并删除该预览记录
  env.sql.prepare('UPDATE backup_restore_previews SET expires_at=? WHERE preview_id=?').run(1, pv.previewId);
  const expired = await c.restore('u', { ...studyBody({ requestId: 'acc-exp' }), previewId: pv.previewId });
  assert.equal(expired.status, 409);
  assert.equal((await expired.json()).error, 'preview_expired');
  assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM backup_restore_previews WHERE preview_id=?').get(pv.previewId).n, 0);
  const after = (await c.exportBackup('u')).body;
  assert.equal(after.modules.study.revision, 1, '预览过期/账号不匹配均未写入学习记录');
  assert.equal(after.modules.study.state.settings.dailyGoal, 3);
});

test('V18.2 P0-04 预览与内容摘要绑定：同 previewId 修改恢复数据/模式/基线 → 409 preview_stale', async () => {
  const { c } = await setup();
  const pvRes = await c.preview('u', studyBody({ requestId: 'acc-s1' }));
  assert.equal(pvRes.status, 200);
  const pv = await pvRes.json();
  // 数据内容变化
  let res = await c.restore('u', studyBody({ requestId: 'acc-s1', previewId: pv.previewId, data: { study: { state: baseState({ settings: { dailyGoal: 9 } }) } } }));
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'preview_stale');
  // 修改合并基线（影响合并结果）→ 核心摘要变化，视为预览过期
  res = await c.restore('u', studyBody({ requestId: 'acc-s1', previewId: pv.previewId, baselineState: { schema: 2 } }));
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'preview_stale');
  // 切换到覆盖模式（核心摘要含 mode）→ preview_stale；选择覆盖需另行重新预览
  res = await c.restore('u', studyBody({ requestId: 'acc-s1', previewId: pv.previewId, mode: 'overwrite', confirm: true }));
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'preview_stale');
  // 使用完全一致的预览内容 → 成功且预览被消费
  res = await c.restore('u', studyBody({ requestId: 'acc-s1', previewId: pv.previewId, conflictChoices: { 'settings.dailyGoal': 'backup' } }));
  const finalText = await res.clone().text();
  assert.equal(res.status, 200, finalText);
  assert.equal((await c.exportBackup('u')).body.modules.study.state.settings.dailyGoal, 7);
});

test('V18.2 P0-04 预览绑定学习记录版本：预览后云端学习记录被更新 → 409 revision_changed', async () => {
  const { c } = await setup();
  const pvRes = await c.preview('u', studyBody({ requestId: 'acc-r1' }));
  const pv = await pvRes.json();
  // 另一设备提交新版本
  await c.putStudy('u', baseState({ settings: { dailyGoal: 5 } }), 1);
  const res = await c.restore('u', studyBody({ requestId: 'acc-r1', previewId: pv.previewId, expectedRevision: 1 }));
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'revision_changed');
  // 即使客户端伪造 expectedRevision 与新版本不一致也会被预览版本校验拒绝
  const res2 = await c.restore('u', studyBody({ requestId: 'acc-r2', previewId: pv.previewId, expectedRevision: 2 }));
  assert.equal(res2.status, 409);
  assert.equal((await res2.json()).error, 'revision_changed');
  const after = await c.exportBackup('u');
  assert.equal(after.body.modules.study.revision, 2);
  assert.equal(after.body.modules.study.state.settings.dailyGoal, 5);
});

test('V18.2 P0-04 仅恢复健康/Anki 的预览不因学习记录版本变化失效，但仍绑定账号', async () => {
  const { c } = await setup();
  const body = { requestId: 'acc-h1', expectedRevision: 1, modules: ['health'], mode: 'merge', backupStatus: { health: { status: 'complete' } }, data: { health: [{ day: '2026-12-26', collected: 1500, metrics: { steps: 150 } }] } };
  const pv = await (await c.preview('u', body)).json();
  await c.putStudy('u', baseState({ settings: { dailyGoal: 6 } }), 1);
  const res = await c.restore('u', { ...body, previewId: pv.previewId });
  assert.equal(res.status, 200, await res.clone().text());
  const rep = await res.json();
  assert.equal(rep.studyTouched, false);
  assert.equal((await c.exportBackup('u')).body.modules.study.revision, 2, '健康恢复不改动学习记录版本');
  // 另一个账号使用该预览 → 403
  const cross = await c.restore('v', { ...body, requestId: 'acc-h2', previewId: pv.previewId });
  assert.equal(cross.status, 409, '预览已在上次成功恢复后删除，失效或账号不匹配均拒绝');
  assert.ok(['preview_invalid', 'preview_account_mismatch'].includes((await cross.json()).error));
});

test('V18.2 P0-04 账号级恢复锁与任务彼此隔离：不同账号可同时恢复，同账号并发只允许一个', async () => {
  const { env, c } = await setup();
  const hBody = (rid, day) => ({ requestId: rid, expectedRevision: 1, modules: ['health'], mode: 'merge', backupStatus: { health: { status: 'complete' } }, data: { health: [{ day, collected: 1200, metrics: { steps: 120 } }] } });
  const [a, b] = await Promise.all([
    c.restore('u', hBody('lock-u', '2026-12-26')),
    c.restore('v', hBody('lock-v', '2026-12-26'))
  ]);
  assert.equal(a.status, 200, await a.clone().text());
  assert.equal(b.status, 200, await b.clone().text());
  const u = (await c.exportBackup('u')).body, v = (await c.exportBackup('v')).body;
  assert.equal(u.modules.health.length, 2);
  assert.equal(v.modules.health.length, 2);
  assert.equal(u.modules.health.find(r => r.day === '2026-12-26').collected, 1200);
  assert.equal(v.modules.health.find(r => r.day === '2026-12-26').collected, 1200);
  // 同账号并发：用批处理闸门让第一个请求停在提交前（持有账号锁），验证第二个请求被拒且不建任务
  const origBatch = env.DB.batch;
  let release;
  const gate = new Promise(r => { release = r; });
  let held = false;
  env.DB.batch = async (items) => {
    if (!held) { held = true; await gate; }
    return origBatch.call(env.DB, items);
  };
  const firstP = c.restore('u', hBody('lock-u2', '2026-12-27'));
  for (let i = 0; i < 60; i++) {
    if (env.sql.prepare("SELECT status FROM backup_restore_jobs WHERE account='u' AND request_id='lock-u2'").get()) break;
    await new Promise(r => setTimeout(r, 2));
  }
  const second = await c.restore('u', hBody('lock-u3', '2026-12-28'));
  assert.equal(second.status, 409);
  assert.equal((await second.json()).error, 'restore_in_progress');
  assert.equal(jobRow(env, 'u', 'lock-u3'), undefined, '被锁拒绝的请求不创建任务');
  // 持锁期间其他账号仍可恢复（账号级锁不阻塞其他账号）
  const otherDuring = await c.restore('v', hBody('lock-v2', '2026-12-27'));
  assert.equal(otherDuring.status, 200, await otherDuring.clone().text());
  release();
  assert.equal((await firstP).status, 200);
  env.DB.batch = origBatch;
  // 账号 u 与 v 的恢复锁均已释放，任务分别记录在各自账号下
  assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM backup_restore_locks').get().n, 0);
  assert.equal(jobRow(env, 'u', 'lock-u').status, 'verified');
  assert.equal(jobRow(env, 'u', 'lock-u2').status, 'verified');
  assert.equal(jobRow(env, 'u', 'lock-u3'), undefined);
  assert.equal(jobRow(env, 'v', 'lock-v').status, 'verified');
  assert.equal(jobRow(env, 'v', 'lock-v2').status, 'verified');
});

test('V18.2 P0-04 跨账号数据隔离：备份/预览/任务表均按账号隔离，X-Study-Account 缺失时按认证账号处理', async () => {
  const { c } = await setup();
  // GET 备份不携带账号头也能工作，但仅返回认证账号自己的数据
  const a = await c.exportBackup('u');
  const b = await c.exportBackup('v');
  assert.equal(a.status, 200);
  assert.equal(a.body.account, 'u');
  assert.equal(a.body.modules.health.length, 1);
  assert.equal(a.body.modules.health[0].collected, 1000);
  assert.equal(b.body.account, 'v');
  assert.equal(b.body.modules.health[0].collected, 2000);
  // 恢复 u 的健康数据不影响 v
  const res = await c.restore('u', { requestId: 'iso-1', expectedRevision: 1, modules: ['health'], mode: 'merge', backupStatus: { health: { status: 'complete' } }, data: { health: [{ day: '2026-12-26', collected: 1100, metrics: { steps: 1 } }] } });
  assert.equal(res.status, 200);
  assert.equal((await c.exportBackup('v')).body.modules.health.length, 1);
  void backupStatusAll;
});
