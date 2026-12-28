// V18.2 P1-03：全模块备份恢复矩阵（课程与课时/考研计划/专注/算法/错题/FSRS/学习计划/非敏感设置），隔离与关联 ID 检查。
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './db.mjs';
import { client, baseState, jobRow } from './v182-helpers.mjs';

const richState = (extra = {}) => baseState({
  settings: { dailyGoal: 5, targetDate: '2027-01-10', fsrs: { mode: 'fsrs', requestRetention: 0.9, maximumInterval: 36500 }, theme: 'dark', apiKey: 'SHOULD-NOT-EXPORT' },
  courses: [{
    id: 'c1', title: '课程一', platform: 'bilibili', url: '', note: '', color: 'blue', mastery: '', doneAt: '', lastStudied: '', archived: false, completedAt: '', localRes: ['r1'],
    episodes: [
      { id: 'e1', title: '课时1', done: true, doneAt: '2026-12-01', time: '', url: '', note: '', mastery: '', updatedAt: 0 },
      { id: 'e2', title: '课时2', done: false, doneAt: '', time: '', url: '', note: '', mastery: '', updatedAt: 0 }
    ]
  }],
  resources: [{ id: 'r1', title: '资料1', url: 'https://example.com/r1', cat: 'doc', note: '', createdAt: 1, fileName: '', folderName: '', fileCount: 0, fileSize: 0, fileType: '' }],
  examLogs: [{ id: 'x1', date: '2026-12-01', subject: 'math', title: '高数练习', kind: '刷题', minutes: 30, topic: '极限', note: '', stage: '', retries: 0, fixed: false }],
  days: {
    '2026-12-20': { minutes: 30, note: '专注日', episodes: [], problems: ['p1'], focusSessions: [{ id: 'f1', minutes: 25, note: '番茄1' }, { id: 'f2', minutes: 40, task: '算法' }] },
    '2026-12-21': { minutes: 0, note: '空日', episodes: [], problems: [] }
  },
  algo: {
    problems: [
      { id: 'p1', title: '两数之和', platform: 'leetcode', difficulty: 'easy', url: '', status: 'doing', tags: ['数组'], note: '', statement: '', analysis: '', attempts: 1, firstDone: '', lastAt: '', createdAt: 1, training: [], practiceNotes: [], syncAttempts: [], fsrs: { card: { due: '2026-12-30T00:00:00.000Z', stability: 1, difficulty: 5, elapsed_days: 0, scheduled_days: 1, reps: 1, lapses: 0, state: 1, last_review: '2026-12-29T00:00:00.000Z' }, paused: false, history: [] } },
      { id: 'p2', title: '三数之和', platform: 'leetcode', difficulty: 'medium', url: '', status: 'todo', tags: [], note: '', statement: '', analysis: '', attempts: 0, firstDone: '', lastAt: '', createdAt: 2, training: [], practiceNotes: [], syncAttempts: [] }
    ],
    history: [{ id: 'h1', title: '历史题', platform: 'leetcode', difficulty: 'medium', timestamp: 1700000000000 }]
  },
  mistakes: [{ id: 'm1', title: '错题1', subject: 'math', chapter: '极限', topic: '计算', statement: 's', analysis: 'a', answer: '1', myAnswer: '2', note: '', source: '自测', url: '', tags: ['极限'], reasons: ['计算错误'], difficulty: 'medium', mastery: 'learning', favorite: false, archived: false, history: [], createdAt: 1, updatedAt: 1, linkedProblemId: 'p1', fsrs: { card: { due: '2026-12-31T00:00:00.000Z', reps: 1 }, paused: false, history: [] } }],
  studyPlan: { done: { '2026-12-20': true }, order: { math: ['c1'] }, locks: [{ id: 'lk1', at: 1 }] },
  ...extra
});
const targetState = (extra = {}) => baseState({
  settings: { dailyGoal: 2, targetDate: '' },
  resources: [{ id: 'r1', title: '资料1', url: 'https://example.com/r1', cat: 'doc', note: '', createdAt: 1, fileName: '', folderName: '', fileCount: 0, fileSize: 0, fileType: '' }],
  courses: [{ id: 'cb', title: '目标课程', episodes: [] }],
  algo: { problems: [{ id: 'pb', title: '目标题', platform: 'leetcode', difficulty: 'easy', status: 'todo', tags: [], attempts: 0, training: [], practiceNotes: [] }], history: [] },
  mistakes: [{ id: 'mb', title: '目标错题' }],
  days: { '2026-12-21': { minutes: 0, note: '目标保留', episodes: [], problems: [] } },
  ...extra
});
let seq = 0;
async function setup() {
  const env = fixture();
  const c = client(env);
  await c.putStudy('a', richState());
  await c.putStudy('b', targetState());
  const exp = (await c.exportBackup('a')).body;
  const revOf = async (user) => (await c.exportBackup(user)).body.modules.study.revision;
  const restoreSlice = async (user, name, data, extra = {}) => {
    const expectedRevision = await revOf(user);
    // 关联/格式校验用例故意改动切片内容，不携带原摘要（摘要校验由 v182-restore-integrity 专项覆盖）。
    const status = extra.statusOnly ? { status: 'complete' } : exp.moduleStatus[name];
    const body = { ...extra };
    delete body.statusOnly;
    return c.restore(user, {
      requestId: 'slice-' + (++seq), expectedRevision, modules: [name],
      backupStatus: { [name]: status }, data: { [name]: data }, ...body
    });
  };
  return { env, c, exp, revOf, restoreSlice };
}

test('V18.2 P1-03 全模块导出：每个业务子模块独立状态/数量/摘要，设置不泄露敏感字段', async () => {
  const { exp } = await setup();
  for (const m of ['courses', 'examPlan', 'focus', 'algo', 'mistakes', 'review', 'planner', 'settings']) {
    assert.ok(exp.moduleStatus[m], '缺少 ' + m);
    assert.equal(exp.moduleStatus[m].status, 'complete', m);
    assert.match(exp.moduleStatus[m].sha256, /^[0-9a-f]{64}$/, m);
  }
  assert.equal(exp.moduleStatus.courses.count, 1);
  assert.equal(exp.moduleStatus.examPlan.count, 1);
  assert.equal(exp.moduleStatus.focus.count, 2);
  assert.equal(exp.moduleStatus.algo.count, 3);
  assert.equal(exp.moduleStatus.mistakes.count, 1);
  assert.equal(exp.moduleStatus.review.count, 2);
  assert.equal(exp.moduleStatus.planner.count, 3);
  assert.equal(exp.moduleStatus.settings.count, 4);
  assert.equal(exp.modules.courses[0].episodes.length, 2);
  assert.equal(exp.modules.focus.length, 2);
  assert.ok(exp.modules.focus.every(x => x.day === '2026-12-20' && x.id && x.minutes > 0));
  assert.deepEqual(exp.modules.examPlan.map(x => x.id), ['x1']);
  assert.deepEqual(exp.modules.settings.apiKey, undefined, '敏感字段不得进入备份');
  assert.ok(!('apiKey' in exp.modules.settings));
  assert.equal(exp.modules.settings.dailyGoal, 5);
  assert.equal(exp.modules.settings.theme, 'dark');
  assert.equal(exp.modules.review.cards.length, 2);
  assert.ok(exp.modules.review.cards.some(card => card.kind === 'problem' && card.id === 'p1'));
  assert.ok(exp.modules.review.cards.some(card => card.kind === 'mistake' && card.id === 'm1'));
  assert.ok(!JSON.stringify(exp).includes('SHOULD-NOT-EXPORT'));
});

test('V18.2 P1-03 各子模块独立恢复：只改动目标切片与学习记录版本，其他模块、其他账号不受影响', async () => {
  const { c, exp, restoreSlice, revOf } = await setup();
  const aBefore = JSON.stringify(exp.modules);
  let res = await restoreSlice('b', 'courses', exp.modules.courses, { mode: 'overwrite', confirm: true });
  assert.equal(res.status, 200, await res.clone().text());
  let rep = await res.json();
  assert.deepEqual(rep.counts.slices.modules, ['courses']);
  assert.equal(rep.studyTouched, true);
  let b = (await c.exportBackup('b')).body;
  assert.equal(b.modules.study.state.courses[0].id, 'c1');
  assert.equal(b.modules.study.state.courses[0].episodes.length, 2);
  assert.equal(b.modules.study.state.algo.problems[0].id, 'pb', '其他切片保持目标账号原值');
  assert.equal(b.modules.study.state.settings.dailyGoal, 2);
  assert.equal(b.modules.study.state.days['2026-12-21'].note, '目标保留');
  assert.equal(b.modules.study.revision, 2);
  assert.equal(JSON.stringify((await c.exportBackup('a')).body.modules), aBefore, '源账号未被修改');

  // examPlan 覆盖
  res = await restoreSlice('b', 'examPlan', exp.modules.examPlan, { mode: 'overwrite', confirm: true });
  assert.equal(res.status, 200, await res.clone().text());
  b = (await c.exportBackup('b')).body;
  assert.deepEqual(b.modules.study.state.examLogs.map(x => x.id), ['x1']);

  // focus 覆盖：只重写专注记录，保留其他天内容
  res = await restoreSlice('b', 'focus', exp.modules.focus, { mode: 'overwrite', confirm: true });
  assert.equal(res.status, 200, await res.clone().text());
  b = (await c.exportBackup('b')).body;
  assert.equal(b.modules.study.state.days['2026-12-20'].focusSessions.length, 2);
  assert.deepEqual(b.modules.study.state.days['2026-12-20'].focusSessions.map(x => x.id), ['f1', 'f2']);
  assert.equal(b.modules.study.state.days['2026-12-21'].note, '目标保留');
  assert.equal(b.modules.study.state.days['2026-12-21'].focusSessions, undefined);

  // planner 覆盖
  res = await restoreSlice('b', 'planner', exp.modules.planner, { mode: 'overwrite', confirm: true });
  assert.equal(res.status, 200, await res.clone().text());
  b = (await c.exportBackup('b')).body;
  assert.deepEqual(b.modules.study.state.studyPlan, exp.modules.planner);

  // algo → mistakes → review（存在关联依赖）
  res = await restoreSlice('b', 'algo', exp.modules.algo, { mode: 'overwrite', confirm: true });
  assert.equal(res.status, 200, await res.clone().text());
  res = await restoreSlice('b', 'mistakes', exp.modules.mistakes, { mode: 'overwrite', confirm: true });
  assert.equal(res.status, 200, await res.clone().text());
  res = await restoreSlice('b', 'review', exp.modules.review, { mode: 'overwrite', confirm: true });
  assert.equal(res.status, 200, await res.clone().text());
  b = (await c.exportBackup('b')).body;
  const bp1 = b.modules.study.state.algo.problems.find(p => p.id === 'p1');
  const bm1 = b.modules.study.state.mistakes.find(m => m.id === 'm1');
  assert.deepEqual(bp1.fsrs, richState().algo.problems[0].fsrs);
  assert.deepEqual(bm1.fsrs, richState().mistakes[0].fsrs);

  // settings 覆盖：非敏感设置完整恢复，目标原有设置被替换且不含敏感字段
  res = await restoreSlice('b', 'settings', exp.modules.settings, { mode: 'overwrite', confirm: true });
  assert.equal(res.status, 200, await res.clone().text());
  b = (await c.exportBackup('b')).body;
  assert.deepEqual(b.modules.study.state.settings, richState().settings ? (({ apiKey, ...rest }) => rest)(richState().settings) : {});
  assert.equal((await revOf('b')), 9, '初始 1 + 8 次切片恢复各增加一次学习记录版本');
  assert.equal(JSON.stringify((await c.exportBackup('a')).body.modules), aBefore, '源账号始终不变');
  assert.equal((await c.exportBackup('b')).body.modules.courses.length, 1);
});

test('V18.2 P1-03 关联 ID 与数据格式检查：悬空引用/重复课时/敏感设置/非法专注均拒绝', async () => {
  const { exp, restoreSlice } = await setup();
  // 课程引用不存在的资源
  const badCourse = JSON.parse(JSON.stringify(exp.modules.courses));
  badCourse[0].localRes = ['missing-resource'];
  let res = await restoreSlice('b', 'courses', badCourse, { mode: 'overwrite', confirm: true, statusOnly: true });
  assert.equal(res.status, 400);
  let j = await res.json();
  assert.equal(j.error, 'module_relation');
  assert.match(j.reason, /course_resource/);
  // 重复课时 ID
  const dupEp = JSON.parse(JSON.stringify(exp.modules.courses));
  dupEp[0].episodes[1].id = 'e1';
  res = await restoreSlice('b', 'courses', dupEp, { mode: 'overwrite', confirm: true, statusOnly: true });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'module_relation');
  // 错题引用不存在的题目
  res = await restoreSlice('b', 'mistakes', [{ id: 'bad-m', title: '悬空错题', linkedProblemId: 'no-such-problem' }], { mode: 'overwrite', confirm: true, statusOnly: true });
  assert.equal(res.status, 400);
  j = await res.json();
  assert.equal(j.error, 'module_relation');
  assert.match(j.reason, /mistake_problem/);
  // FSRS 卡片指向不存在的题目/错题
  res = await restoreSlice('b', 'review', { settings: null, cards: [{ kind: 'problem', id: 'ghost', fsrs: { card: {} } }] }, { mode: 'overwrite', confirm: true, statusOnly: true });
  assert.equal(res.status, 400);
  j = await res.json();
  assert.equal(j.error, 'module_relation');
  assert.match(j.reason, /card_target_missing/);
  // 敏感设置字段
  for (const key of ['apiKey', 'api_key', 'fsrsToken', 'password', 'cookie']) {
    res = await restoreSlice('b', 'settings', { [key]: 'x' }, { mode: 'merge' });
    assert.equal(res.status, 400, key);
    j = await res.json();
    assert.equal(j.error, 'sensitive_setting_forbidden', key);
  }
  // 专注记录非法日期 / 分钟
  res = await restoreSlice('b', 'focus', [{ day: '2026-02-30', id: 'f9', minutes: 10 }], { mode: 'merge' });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'module_format');
  res = await restoreSlice('b', 'focus', [{ day: '2026-12-20', id: 'f9', minutes: 0 }], { mode: 'merge' });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'module_format');
  // 切片格式错误
  res = await restoreSlice('b', 'planner', [], { mode: 'merge' });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'module_format');
  res = await restoreSlice('b', 'review', { cards: 'bad' }, { mode: 'merge' });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'module_format');
});

test('V18.2 P1-03 study 与子模块不得同时恢复；不同子模块可组合但需通过关联校验', async () => {
  const { c, exp } = await setup();
  const expectetRev = (await c.exportBackup('b')).body.modules.study.revision;
  const overlap = await c.restore('b', {
    requestId: 'ov-1', expectedRevision: expectetRev, modules: ['study', 'courses'], mode: 'merge',
    backupStatus: { study: exp.moduleStatus.study, courses: exp.moduleStatus.courses },
    data: { study: { state: richState() }, courses: exp.modules.courses }
  });
  assert.equal(overlap.status, 400);
  assert.equal((await overlap.json()).error, 'module_overlap');
  // 组合子模块：algo + mistakes + review 一起恢复可通过关联校验
  const combo = await c.restore('b', {
    requestId: 'combo-1', expectedRevision: expectetRev, modules: ['algo', 'mistakes', 'review'], mode: 'overwrite', confirm: true,
    backupStatus: { algo: exp.moduleStatus.algo, mistakes: exp.moduleStatus.mistakes, review: exp.moduleStatus.review },
    data: { algo: exp.modules.algo, mistakes: exp.modules.mistakes, review: exp.modules.review }
  });
  assert.equal(combo.status, 200, await combo.clone().text());
  const rep = await combo.json();
  assert.deepEqual(rep.counts.slices.modules, ['algo', 'mistakes', 'review']);
  // 组合子模块中任一关联失败 → 整单拒绝且不写入任何子模块
  const before = (await c.exportBackup('b')).body.modules.study;
  const revBefore = before.revision;
  const badCombo = await c.restore('b', {
    requestId: 'combo-2', expectedRevision: revBefore, modules: ['algo', 'mistakes'], mode: 'overwrite', confirm: true,
    backupStatus: { algo: { status: 'complete' }, mistakes: { status: 'complete' } },
    data: { algo: exp.modules.algo, mistakes: [{ id: 'mx', title: '悬空', linkedProblemId: 'ghost' }] }
  });
  assert.equal(badCombo.status, 400);
  assert.equal((await badCombo.json()).error, 'module_relation');
  const after = (await c.exportBackup('b')).body.modules.study;
  assert.deepEqual(after, before, '失败时未写入 algo 或 mistakes');
});

test('V18.2 P1-03 子模块安全合并：新增记录需确认、字段冲突需选择、冲突选择后仅更新所选字段', async () => {
  const { c, exp } = await setup();
  const rev = (await c.exportBackup('b')).body.modules.study.revision;
  // b 当前有目标课程 cb；备份有 c1（新增）→ 未确认补充拒绝
  let res = await c.restore('b', { requestId: 'm-c1', expectedRevision: rev, modules: ['courses'], mode: 'merge', backupStatus: { courses: exp.moduleStatus.courses }, data: { courses: exp.modules.courses } });
  assert.equal(res.status, 409);
  let j = await res.json();
  assert.equal(j.error, 'additions_require_confirmation');
  assert.ok(j.addedRecords >= 1);
  // 确认补充后合并：保留当前 cb 与备份新增 c1
  res = await c.restore('b', { requestId: 'm-c2', expectedRevision: rev, modules: ['courses'], mode: 'merge', allowAdditions: true, backupStatus: { courses: exp.moduleStatus.courses }, data: { courses: exp.modules.courses } });
  assert.equal(res.status, 200, await res.clone().text());
  let b = (await c.exportBackup('b')).body.modules.study.state;
  assert.deepEqual(b.courses.map(x => x.id).sort(), ['c1', 'cb']);
  // settings 合并冲突：目标 dailyGoal 与备份 dailyGoal 不同 → 409 冲突列表；选择后更新
  const rev2 = (await c.exportBackup('b')).body.modules.study.revision;
  const settingsPayload = { requestId: 'm-s1', expectedRevision: rev2, modules: ['settings'], mode: 'merge', backupStatus: { settings: exp.moduleStatus.settings }, data: { settings: exp.modules.settings } };
  res = await c.restore('b', settingsPayload);
  assert.equal(res.status, 409);
  j = await res.json();
  assert.equal(j.error, 'conflicts_require_resolution');
  const paths = j.conflicts.map(x => x.path);
  assert.ok(paths.includes('settings.dailyGoal'));
  assert.ok(paths.includes('settings.targetDate'));
  const choices = {};
  for (const p of paths) choices[p] = 'backup';
  res = await c.restore('b', { ...settingsPayload, requestId: 'm-s2', conflictChoices: choices });
  assert.equal(res.status, 200, await res.clone().text());
  b = (await c.exportBackup('b')).body.modules.study.state;
  assert.equal(b.settings.dailyGoal, 5);
  assert.equal(b.settings.targetDate, '2027-01-10');
  assert.equal(b.settings.fsrs.mode, 'fsrs');
  assert.equal(b.algo.problems[0].id, 'pb', 'settings 合并不改动其他切片');
  // 预览可返回切片合并信息
  const pv = await c.preview('b', { requestId: 'pv-slice', expectedRevision: (await c.exportBackup('b')).body.modules.study.revision, modules: ['planner'], mode: 'merge', backupStatus: { planner: exp.moduleStatus.planner }, data: { planner: exp.modules.planner } });
  assert.equal(pv.status, 200, await pv.clone().text());
  const pj = await pv.json();
  assert.deepEqual(pj.slices.modules, ['planner']);
  assert.ok(pj.slices.mergeStats);
  void jobRow;
});
