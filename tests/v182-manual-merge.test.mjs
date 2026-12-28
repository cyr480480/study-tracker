import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './db.mjs';
import { client, baseState } from './v182-helpers.mjs';

const status = names => Object.fromEntries(names.map(n => [n, { status: 'complete' }]));

test('V14-07 逐字段冲突预览：返回基线/当前/备份三列值，未解决时拒绝恢复', async () => {
  const env = fixture(), c = client(env);
  const rev = await c.putStudy('u', baseState({ settings: { dailyGoal: 3, targetDate: '2027-01-10' }, tasks: [{ id: 't1', title: '当前标题', done: false, subject: 'math', date: '2026-12-25' }] }), 0);
  const baseline = baseState({ settings: { dailyGoal: 1, targetDate: '2027-01-10' }, tasks: [{ id: 't1', title: '基线标题', done: false, subject: 'math', date: '2026-12-25' }] });
  const backup = baseState({ settings: { dailyGoal: 5, targetDate: '2027-01-10' }, tasks: [{ id: 't1', title: '备份标题', done: false, subject: 'math', date: '2026-12-25' }] });
  const payload = { modules: ['study'], mode: 'merge', data: { study: { state: backup } }, backupStatus: status(['study']), baselineState: baseline };
  const pv = await c.preview('u', payload);
  assert.equal(pv.status, 200, await pv.clone().text());
  const body = await pv.json();
  assert.ok(body.previewId && body.currentRevision === rev.revision);
  assert.ok(body.study, 'preview includes study');
  const paths = body.study.conflicts.map(x => x.path);
  assert.ok(paths.includes('settings.dailyGoal'));
  assert.ok(paths.includes('tasks[t1].title'));
  const dg = body.study.conflicts.find(x => x.path === 'settings.dailyGoal');
  assert.equal(dg.kind, 'modified'); assert.equal(dg.base, 1); assert.equal(dg.current, 3); assert.equal(dg.backup, 5);
  const tt = body.study.conflicts.find(x => x.path === 'tasks[t1].title');
  assert.equal(tt.base, '基线标题'); assert.equal(tt.current, '当前标题'); assert.equal(tt.backup, '备份标题');
  assert.equal(body.study.totalConflicts, 2);
  // 未给冲突选择直接恢复：409 conflicts_require_resolution，云端不变
  const r1 = await c.restore('u', { requestId: 'mm-unresolved', expectedRevision: rev.revision, ...payload });
  assert.equal(r1.status, 409);
  const j1 = await r1.json();
  assert.equal(j1.error, 'conflicts_require_resolution');
  assert.equal(j1.conflicts.length, 2);
  assert.equal(j1.conflicts.every(x => x.path && 'base' in x && 'current' in x && 'backup' in x), true);
  const st = await c.getStudy('u');
  assert.equal(st.state.settings.dailyGoal, 3);
});

test('V14-07 手动合并值：标量/对象/已删除记录手动恢复均按 {manual:value} 原子落库', async () => {
  const env = fixture(), c = client(env);
  const current = baseState({
    settings: { dailyGoal: 3, targetDate: '2027-01-10', fsrs: { mode: 'fsrs', requestRetention: 0.9 } },
    tasks: [{ id: 't1', title: '当前标题', done: false, subject: 'math', date: '2026-12-25' }]
  });
  const r0 = await c.putStudy('u', current, 0);
  const baseline = baseState({
    settings: { dailyGoal: 1, targetDate: '2027-01-10', fsrs: { mode: 'fsrs', requestRetention: 0.8 } },
    tasks: [{ id: 't1', title: '基线标题', done: false, subject: 'math', date: '2026-12-25' }, { id: 't2', title: '基线被删任务', done: false, subject: 'java', date: '2026-12-25' }]
  });
  const backup = baseState({
    settings: { dailyGoal: 5, targetDate: '2027-01-10', fsrs: { mode: 'sm2', requestRetention: 0.85 } },
    tasks: [{ id: 't1', title: '备份标题', done: false, subject: 'math', date: '2026-12-25' }, { id: 't2', title: '备份里的任务', done: false, subject: 'java', date: '2026-12-25' }]
  });
  const basePayload = { modules: ['study'], mode: 'merge', data: { study: { state: backup } }, backupStatus: status(['study']), baselineState: baseline };
  // 预览：已删除记录以 deleted_in_current 冲突出现并带基线/备份
  const pv = await (await c.preview('u', basePayload)).json();
  const del = pv.study.conflicts.find(x => x.path === 'tasks[t2]');
  assert.equal(del.kind, 'deleted_in_current'); assert.equal(del.current, null); assert.equal(del.backup.title, '备份里的任务'); assert.equal(del.base.title, '基线被删任务');
  assert.ok(pv.study.conflicts.some(x => x.path === 'settings.fsrs.requestRetention'));
  // 手动值：标量数字、对象、已删除记录对象
  const manualT2 = { id: 't2', title: '手动恢复的任务', done: false, subject: 'java', date: '2026-12-25' };
  const conflictChoices = {
    'settings.dailyGoal': { manual: 7 },
    'settings.fsrs.requestRetention': { manual: 0.92 },
    'tasks[t1].title': { manual: '手动合并标题' },
    'tasks[t2]': { manual: manualT2 }
  };
  const res = await c.restore('u', { requestId: 'mm-manual-1', expectedRevision: r0.revision, ...basePayload, conflictChoices, allowAdditions: true });
  assert.equal(res.status, 200, await res.clone().text());
  const report = await res.json();
  assert.equal(report.ok, true); assert.equal(report.verified, true); assert.equal(report.revision, r0.revision + 1);
  assert.equal(report.counts.study.conflictsResolved, Object.keys(conflictChoices).length);
  const after = await c.getStudy('u');
  assert.equal(after.state.settings.dailyGoal, 7);
  assert.equal(after.state.settings.fsrs.requestRetention, 0.92);
  assert.equal(after.state.settings.fsrs.mode, 'sm2', '当前未改、仅备份修改的字段自动采用备份值');
  assert.equal(after.state.tasks.find(t => t.id === 't1').title, '手动合并标题');
  assert.equal(after.state.tasks.find(t => t.id === 't2').title, '手动恢复的任务');
  assert.equal(after.state.schema, 2);
  // manual 值为空字符串 / false 同样视为已解决（不得因 falsy 被当成未选择）
  const env3 = fixture(), c3 = client(env3);
  const mk3 = (note, title) => baseState({ tasks: [{ id: 't1', title, done: false, subject: 'math', date: '2026-12-25', note }] });
  const r3 = await c3.putStudy('u', mk3('当前备注', '任务'), 0);
  const p3 = await (await c3.preview('u', { modules: ['study'], mode: 'merge', backupStatus: status(['study']), data: { study: { state: mk3('备份备注', '任务') } }, baselineState: mk3('基线备注', '任务') })).json();
  assert.ok(p3.study.conflicts.some(x => x.path === 'tasks[t1].note'));
  const res3 = await c3.restore('u', {
    requestId: 'mm-manual-falsy', expectedRevision: r3.revision, modules: ['study'], mode: 'merge',
    data: { study: { state: mk3('备份备注', '任务') } }, backupStatus: status(['study']), baselineState: mk3('基线备注', '任务'),
    conflictChoices: { 'tasks[t1].note': { manual: '' } }
  });
  assert.equal(res3.status, 200, await res3.clone().text());
  const s3 = await c3.getStudy('u');
  assert.equal(s3.state.tasks[0].note, '');
  // 非法手动值不会跳过 schema 校验：0 岁每日目标被 validateData 拒绝，云端不变
  const env4 = fixture(), c4 = client(env4);
  const r4 = await c4.putStudy('u', baseState({ settings: { dailyGoal: 3 } }), 0);
  const bad = await c4.restore('u', {
    requestId: 'mm-manual-invalid', expectedRevision: r4.revision, modules: ['study'], mode: 'merge',
    data: { study: { state: baseState({ settings: { dailyGoal: 5 } }) } }, backupStatus: status(['study']),
    baselineState: baseState({ settings: { dailyGoal: 1 } }), conflictChoices: { 'settings.dailyGoal': { manual: 0 } }
  });
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error, 'study_merge_invalid');
  assert.equal((await c4.getStudy('u')).state.settings.dailyGoal, 3);
});

test('V14-07 子模块手动合并：设置切片按冲突选择 {manual} 写入并保持其他设置不变', async () => {
  const env = fixture(), c = client(env);
  const current = baseState({ settings: { dailyGoal: 3, targetDate: '2027-01-10' }, courses: [{ id: 'c1', title: '课程', episodes: [] }] });
  const r = await c.putStudy('u', current, 0);
  const baseline = baseState({ settings: { dailyGoal: 1, targetDate: '2027-01-01' } });
  const backupSettings = { dailyGoal: 5, targetDate: '2027-02-01' };
  const preview = await c.preview('u', {
    modules: ['settings'], mode: 'merge', data: { settings: backupSettings }, backupStatus: status(['settings']), baselineState: baseline
  });
  assert.equal(preview.status, 200, await preview.clone().text());
  const pv = await preview.json();
  assert.ok(pv.slices, 'slices preview');
  const paths = pv.slices.conflicts.map(x => x.path);
  assert.ok(paths.includes('settings.dailyGoal'));
  assert.ok(paths.includes('settings.targetDate'));
  const dg = pv.slices.conflicts.find(x => x.path === 'settings.dailyGoal');
  assert.equal(dg.base, 1); assert.equal(dg.current, 3); assert.equal(dg.backup, 5);
  const conflictChoices = { 'settings.dailyGoal': 'backup', 'settings.targetDate': { manual: '2027-03-15' } };
  const res = await c.restore('u', {
    requestId: 'mm-slice-1', expectedRevision: r.revision, modules: ['settings'], mode: 'merge', data: { settings: backupSettings },
    backupStatus: status(['settings']), baselineState: baseline, conflictChoices
  });
  assert.equal(res.status, 200, await res.clone().text());
  const report = await res.json();
  assert.equal(report.counts.slices.conflictsResolved, 2);
  const after = await c.getStudy('u');
  assert.equal(after.state.settings.dailyGoal, 5);
  assert.equal(after.state.settings.targetDate, '2027-03-15');
  assert.deepEqual(after.state.courses.map(x => x.id), ['c1'], '其他子模块不受设置切片影响');
  // 未解决冲突恢复被拒且不改 revision
  const env2 = fixture(), c2 = client(env2);
  const r2 = await c2.putStudy('u', baseState({ settings: { dailyGoal: 3 } }), 0);
  const denied = await c2.restore('u', {
    requestId: 'mm-slice-denied', expectedRevision: r2.revision, modules: ['settings'], mode: 'merge', data: { settings: { dailyGoal: 8 } },
    backupStatus: status(['settings']), baselineState: baseState({ settings: { dailyGoal: 1 } })
  });
  assert.equal(denied.status, 409);
  assert.equal((await denied.json()).error, 'conflicts_require_resolution');
  assert.equal((await c2.getStudy('u')).revision, r2.revision);
});
