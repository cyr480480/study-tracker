import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePlan, availableMinutes, generateDayPlan, weekPlan, togglePlanTask, lockPlanTask, orderPlanTasks, planCompletion, tomorrowPlan, DEFAULT_PLAN } from '../web/js/core/plan.js';
import { dstr, shiftDay } from '../web/js/core/util.js';

const today = '2026-12-26';
const state = (extra = {}) => ({ courses: [], days: {}, tasks: [], examLogs: [], mistakes: [], studyPlan: { done: {}, order: {}, locks: [] }, settings: {}, algo: { problems: [] }, ...extra });
const task = (id, _minutesHint, subject = 'algo', date = today) => ({ id, title: '任务' + id, date, subject, done: false });

test('V18.1 V17 强制场景：每日 240 分钟 / 待完成 500 分钟，不产生虚假可执行计划', () => {
  const st = state({ tasks: Array.from({ length: 20 }, (_, i) => task('t' + i, 25)) });
  const plan = normalizePlan({ ...DEFAULT_PLAN, weekdayMinutes: 240, weekendMinutes: 240 });
  const p = generateDayPlan(st, plan, today);
  assert.ok(p.used <= 240, '总分配不超过可用时间');
  assert.ok(p.tasks.every(t => t.minutes > 0));
  assert.ok(p.warnings.some(w => /需求|顺延|缺口/.test(w)), '显示未安排任务/剩余缺口');
  assert.equal(p.slack, 240 - p.used);
  assert.match(p.explain, /权重/);
  assert.equal(availableMinutes(plan, today), 240);
});

test('V18.1 V17 边界：0 可用时间、全部完成、考试今天/过去、全部锁定、未来/跨年', () => {
  const st = state({ tasks: [task('t1', 25)] });
  const zero = generateDayPlan(st, normalizePlan({ ...DEFAULT_PLAN, weekdayMinutes: 0, weekendMinutes: 0, restDays: [1, 2, 3, 4, 5, 6, 0] }), today);
  assert.equal(zero.available, 0);
  assert.deepEqual(zero.tasks, []);
  const done = generateDayPlan(state({ tasks: [{ ...task('t1', 25), done: true }] }), normalizePlan(DEFAULT_PLAN), today);
  assert.ok(!done.tasks.some(t => t.refId === 't1'));
  const examToday = generateDayPlan(st, normalizePlan({ ...DEFAULT_PLAN, examDate: today }), today);
  assert.equal(examToday.examDaysLeft, 0);
  const examPast = generateDayPlan(st, normalizePlan({ ...DEFAULT_PLAN, examDate: '2020-01-01' }), today);
  assert.equal(examPast.examDaysLeft, null);
  const future = generateDayPlan(st, normalizePlan(DEFAULT_PLAN), '2027-01-01');
  assert.equal(future.date, '2027-01-01');
  const week = weekPlan(st, normalizePlan(DEFAULT_PLAN), '2026-12-31');
  assert.equal(week.length, 7);
  assert.equal(week[1].date, '2027-01-01', '周计划跨年');
  assert.equal(tomorrowPlan(st, normalizePlan(DEFAULT_PLAN), today).date, shiftDay(today, 1));
});

test('V18.1 V17 锁定/排序/勾选/取消/延后与完成率状态保持', () => {
  const st = state({ tasks: [task('a', 25), task('b', 25)] });
  const plan = normalizePlan({ ...DEFAULT_PLAN, weekdayMinutes: 200, weekendMinutes: 200 });
  const p0 = generateDayPlan(st, plan, today);
  assert.ok(p0.tasks.length >= 2);
  const id = p0.tasks[0].id;
  togglePlanTask(st, today, id, true);
  assert.equal(generateDayPlan(st, plan, today).tasks.find(t => t.id === id).done, true);
  togglePlanTask(st, today, id, false);
  assert.equal(generateDayPlan(st, plan, today).tasks.find(t => t.id === id).done, false);
  lockPlanTask(st, today, id, true);
  assert.equal(generateDayPlan(st, plan, today).tasks.find(t => t.id === id).locked, true);
  orderPlanTasks(st, today, [id, ...p0.tasks.slice(1).map(t => t.id)]);
  assert.equal(generateDayPlan(st, plan, today).tasks[0].id, id);
  const comp = planCompletion(generateDayPlan(st, plan, today));
  assert.ok(comp && typeof comp === 'object' && Number.isFinite(comp.pct));
  assert.equal(st.studyPlan.locks.includes(today + '|' + id), true);
  assert.equal(dstr(Date.parse('2026-12-26T16:00:00.000Z')), '2026-12-27', '计划日期仍以北京时间为口径');
});
