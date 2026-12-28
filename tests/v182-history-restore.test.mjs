// V18.2 P0-02 / P1-03：历史版本模块恢复只补充缺失且早于当前版本的快照，不推进 revision。
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { fixture } from './db.mjs';
import { client, baseState } from './v182-helpers.mjs';

const st = (goal) => baseState({ settings: { dailyGoal: goal, targetDate: '' } });
const sha = async v => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
async function seed(c, user, goals) {
  let rev = 0;
  for (const g of goals) {
    const r = await c.putStudy(user, st(g), rev);
    rev = r.revision;
  }
  return rev;
}

test('V18.2 历史版本导出：按版本倒序含每版状态，摘要与状态完整', async () => {
  const env = fixture();
  const c = client(env);
  const lastRev = await seed(c, 'a', [1, 2, 3]);
  assert.equal(lastRev, 3);
  const exp = (await c.exportBackup('a')).body;
  assert.equal(exp.moduleStatus.history.status, 'complete');
  assert.equal(exp.moduleStatus.history.count, 2, 'revision 3 是当前记录，历史里为 1 和 2');
  assert.deepEqual(exp.modules.history.map(x => x.revision), [2, 1]);
  assert.equal(exp.modules.history[0].state.settings.dailyGoal, 2);
  assert.equal(exp.modules.history[1].state.settings.dailyGoal, 1);
  assert.equal(exp.modules.study.revision, 3);
  assert.equal(await sha(exp.modules.history), exp.moduleStatus.history.sha256);
});

test('V18.2 历史版本恢复：仅补充早于当前且缺失的版本，不推进学习记录版本或历史计数', async () => {
  const env = fixture();
  const c = client(env);
  await seed(c, 'a', [1, 2, 3, 4]); // a 历史 1,2,3；当前 4
  const exp = (await c.exportBackup('a')).body;
  await seed(c, 'b', [10, 20]);

  // b 当前 revision=2，历史 1（target 10）。a 的版本 1,2,3 中: 1 已存在跳过；2>=当前跳过；3>=当前跳过 → 全跳过。
  let revBefore = (await c.exportBackup('b')).body.modules.study.revision;
  let res = await c.restore('b', {
    requestId: 'hist-1', expectedRevision: revBefore, modules: ['history'], mode: 'merge',
    backupStatus: { history: exp.moduleStatus.history }, data: { history: exp.modules.history }
  });
  assert.equal(res.status, 200, await res.clone().text());
  let rep = await res.json();
  assert.equal(rep.studyTouched, false);
  assert.equal(rep.revision, revBefore);
  assert.deepEqual(rep.counts.history, { received: 3, enqueued: 0, applied: 0, skipped: 3, status: 'complete' });
  let b = (await c.exportBackup('b')).body;
  assert.equal(b.modules.study.revision, revBefore);
  assert.deepEqual(b.modules.history.map(x => x.revision), [1]);
  assert.equal(b.modules.history[0].state.settings.dailyGoal, 10, '已有历史版本不得覆盖');

  // 把 b 推到 revision=6（历史上应有 1..5），再模拟历史 2 缺失：仅补缺失版本 2，其余 1/3 已存在跳过。
  for (let i = 3; i <= 6; i++) await c.putStudy('b', st(10 + i), i - 1);
  env.sql.prepare('DELETE FROM study_history WHERE account=? AND revision=?').run('b', 2);
  b = (await c.exportBackup('b')).body;
  assert.deepEqual(b.modules.history.map(x => x.revision), [5, 4, 3, 1]);
  // a 的历史 [3,2,1]：3 已存在跳过、2 缺失且 <6 补充、1 已存在跳过。
  revBefore = b.modules.study.revision;
  res = await c.restore('b', {
    requestId: 'hist-2', expectedRevision: revBefore, modules: ['history'], mode: 'merge',
    backupStatus: { history: exp.moduleStatus.history }, data: { history: exp.modules.history }
  });
  assert.equal(res.status, 200, await res.clone().text());
  rep = await res.json();
  assert.equal(rep.revision, revBefore);
  assert.equal(rep.counts.history.enqueued, 1);
  assert.equal(rep.counts.history.applied, 1);
  assert.equal(rep.counts.history.skipped, 2);
  b = (await c.exportBackup('b')).body;
  const rev2 = b.modules.history.find(x => x.revision === 2);
  assert.ok(rev2, '缺失历史版本应被补充');
  assert.equal(rev2.state.settings.dailyGoal, 2, '补充的是备份版本内容');
  assert.equal(b.modules.history.find(x => x.revision === 1).state.settings.dailyGoal, 10, '已有历史保留');
  assert.equal(b.modules.study.revision, revBefore);
});

test('V18.2 历史版本恢复：合并其他模块时原子生效，失败不写入；结构非法/摘要不符拒绝', async () => {
  const env = fixture();
  const c = client(env);
  await seed(c, 'a', [1, 2, 3, 4]);
  const exp = (await c.exportBackup('a')).body;
  await seed(c, 'b', [9, 8, 7, 6]);
  env.sql.prepare('DELETE FROM study_history WHERE account=? AND revision=?').run('b', 2);
  // 结构非法：state 缺 schema、重复 revision
  const bad1 = [{ revision: 1, updatedAt: 1, state: { schema: 1 } }];
  let res = await c.restore('b', { requestId: 'hist-bad1', expectedRevision: 2, modules: ['history'], mode: 'merge', backupStatus: { history: { status: 'complete' } }, data: { history: bad1 } });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'history_format');
  const bad2 = [{ revision: 1, updatedAt: 1, state: st(5) }, { revision: 1, updatedAt: 2, state: st(6) }];
  res = await c.restore('b', { requestId: 'hist-bad2', expectedRevision: 2, modules: ['history'], mode: 'merge', backupStatus: { history: { status: 'complete' } }, data: { history: bad2 } });
  assert.equal(res.status, 400);
  // 摘要不符
  res = await c.restore('b', { requestId: 'hist-digest', expectedRevision: 2, modules: ['history'], mode: 'merge', backupStatus: { history: exp.moduleStatus.history }, data: { history: [{ revision: 1, updatedAt: 1, state: st(5) }] } });
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'module_integrity');
  // 与 study 同时恢复时，历史补充随学习记录批一起原子提交，revision+1
  const merged = await c.restore('b', {
    requestId: 'hist-with-study', expectedRevision: 4, modules: ['study', 'history'], mode: 'merge', allowAdditions: true, conflictChoices: { 'settings.dailyGoal': 'current', 'settings.targetDate': 'current' },
    backupStatus: { study: exp.moduleStatus.study, history: exp.moduleStatus.history },
    data: { study: { state: exp.modules.study.state }, history: exp.modules.history }
  });
  assert.equal(merged.status, 200, await merged.clone().text());
  const rep = await merged.json();
  assert.equal(rep.revision, 5);
  assert.equal(rep.studyTouched, true);
  assert.deepEqual(rep.counts.history, { received: 3, enqueued: 1, applied: 1, skipped: 2, status: 'complete' });
  void env;
});
