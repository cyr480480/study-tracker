import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mistakeDueInfo, mistakeDue, fsrsDueDay, setMistakePaused, resetMistakeFsrs, mistakeById, mistakeStats, normalizeMistake } from '../web/js/core/mistakes.js';
import { dstr, shiftDay } from '../web/js/core/util.js';

const ms = s => Date.parse(s);
// 北京时间 2026-12-27 07:00 = UTC 2026-12-26T23:00:00Z：UTC 日期是 26 日，北京日期是 27 日。
const DUE = '2026-12-26T23:00:00.000Z';
const card = due => ({ due, state: 'Review', stability: 10, difficulty: 5, reps: 2, lapses: 0 });
const mk = (extra = {}) => ({ id: 'm1', title: '题', sourceType: 'custom', mastery: 'learning', wrongCount: 1, archived: false, fsrs: { card: card(DUE), paused: false, history: [] }, ...extra });

test('V18.1 V15 FSRS 北京时间：UTC 截日导致的提前到期修复', () => {
  assert.equal(dstr(ms(DUE)), '2026-12-27');
  assert.equal(fsrsDueDay(card(DUE)), '2026-12-27');
  const info = mistakeDueInfo(mk(), ms('2026-12-26T20:00:00.000Z')); // 北京 12-27 04:00
  assert.equal(info.dueDay, '2026-12-27');
  assert.equal(info.state, 'due_today');
  assert.equal(info.due, true);
  assert.equal(mistakeDue(mk(), '2026-12-26'), false, '北京时间 26 日不应判到期');
  assert.equal(mistakeDue(mk(), '2026-12-27'), true, '北京时间 27 日应判到期');
});

test('V18.1 V15 到期状态分类：精确时间/今日/逾期/明日/未来/暂停/归档/掌握', () => {
  const now = ms('2026-12-27T04:00:00.000Z'); // 北京 12-27 12:00
  assert.equal(mistakeDueInfo(mk({ fsrs: { card: card('2026-12-27T01:00:00.000Z'), paused: false } }), now).state, 'overdue');
  assert.equal(mistakeDueInfo(mk({ fsrs: { card: card('2026-12-27T10:00:00.000Z'), paused: false } }), now).state, 'due_today');
  assert.equal(mistakeDueInfo(mk({ fsrs: { card: card('2026-12-28T01:00:00.000Z'), paused: false } }), now).state, 'tomorrow');
  assert.equal(mistakeDueInfo(mk({ fsrs: { card: card('2027-01-10T01:00:00.000Z'), paused: false } }), now).state, 'future');
  assert.equal(mistakeDueInfo(mk({ fsrs: { card: card(DUE), paused: true } }), now).state, 'paused');
  assert.equal(mistakeDueInfo(mk({ fsrs: { card: card(DUE), paused: true } }), now).due, false);
  assert.equal(mistakeDueInfo(mk({ archived: true }), now).due, false);
  assert.equal(mistakeDueInfo(mk({ fsrs: null, mastery: 'mastered' }), now).state, 'mastered');
  assert.equal(mistakeDue(mk({ fsrs: { card: card(DUE), paused: true } }), '2026-12-27'), false, '暂停题不进入今日待复习');
});

test('V18.1 V15 暂停/恢复/重置保留复习历史，不丢失 FSRS 卡片', () => {
  const state = { mistakes: [{ id: 'm1', title: '题', fsrs: { card: card(DUE), paused: false, history: [{ at: 1, grade: 'good' }] } }], algo: { problems: [] } };
  const paused = setMistakePaused(state, 'm1', true);
  assert.equal(paused.fsrs.paused, true);
  assert.equal(mistakeById(state, 'm1').fsrs.history.length, 1);
  assert.equal(mistakeDue(mistakeById(state, 'm1'), '2026-12-27'), false);
  const resumed = setMistakePaused(state, 'm1', false);
  assert.equal(resumed.fsrs.paused, false);
  assert.equal(mistakeDue(mistakeById(state, 'm1'), '2026-12-27'), true);
  resetMistakeFsrs(state, 'm1');
  assert.equal(mistakeById(state, 'm1').fsrs, null);
});

test('V18.1 V15 多时区一致性：4 个系统时区 × 关键边界，日期归属一致', () => {
  const script = `
    import { dstr, todayStr, shiftDay } from './web/js/core/util.js';
    import { mistakeDueInfo, fsrsDueDay } from './web/js/core/mistakes.js';
    const cases=['2026-12-26T16:00:00.000Z','2026-12-26T16:01:00.000Z','2026-12-26T23:00:00.000Z','2026-12-27T00:00:00.000Z','2026-12-27T15:59:00.000Z','2026-12-31T16:00:00.000Z','2027-12-31T16:00:00.000Z','2028-02-28T16:00:00.000Z'];
    const out=[];
    for(const iso of cases){
      const ms=Date.parse(iso);
      const c={due:iso,stability:1,difficulty:5,reps:1,lapses:0};
      const m={id:'x',sourceType:'custom',mastery:'learning',wrongCount:1,fsrs:{card:c,paused:false,history:[]}};
      out.push([dstr(ms),fsrsDueDay(c),mistakeDueInfo(m,ms).dueDay,shiftDay(dstr(ms),1)].join('|'));
    }
    console.log(JSON.stringify({tz:process.env.TZ,today:todayStr(),out}));
  `;
  const results = ['Asia/Shanghai', 'Asia/Tokyo', 'UTC', 'America/Los_Angeles'].map(tz => {
    const raw = execFileSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, TZ: tz }, encoding: 'utf8', cwd: process.cwd() });
    return JSON.parse(raw.trim().split('\n').filter(Boolean).pop());
  });
  for (const r of results) assert.deepEqual(r.out, results[0].out, '时区 ' + r.tz + ' 的北京时间日期归属不一致');
  assert.equal(results[0].out[0].split('|')[0], '2026-12-27', '北京时间 00:00 归属 27 日');
  assert.equal(results[0].out[4].split('|')[0], '2026-12-27', '北京时间 23:59 仍归属 27 日');
  assert.equal(results[0].out[5].split('|')[0], '2027-01-01', '跨年 00:00 归属新年');
  assert.equal(results[0].out[7].split('|')[0], '2028-02-29', '闰年 2 月 29 日');
  assert.equal(shiftDay('2028-02-28', 1), '2028-02-29');
});

test('V18.1 V15 统计口径也使用北京时间（周新增等）', () => {
  const now = ms('2026-12-27T04:00:00.000Z');
  const list = [mk({ createdAt: ms('2026-12-26T16:00:00.000Z') }), mk({ id: 'm2', createdAt: ms('2026-12-01T00:00:00.000Z') })];
  const stats = mistakeStats(list.map(normalizeMistake), dstr(now));
  assert.equal(stats.total, 2);
  assert.equal(stats.weekNew, 1, '北京时间 12-27 00:00 创建的记录算入本周');
});
