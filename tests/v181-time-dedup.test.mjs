import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStudyEvents, dedupeEvents, summarizeTime, rangeStats, mergeStudyIntervals } from '../web/js/core/study-time.js';

const ev = (eventId, start, end, minutes, extra = {}) => ({ eventId, source: 'focus', category: '专注计时', date: '2026-12-26', start, end, minutes, confidence: 'exact', ...extra });
const T = Date.parse('2026-12-26T00:00:00.000Z'); // 北京 08:00
const min = n => n * 60000;

test('V18.1 V17 区间合并：完全重叠/不重叠/部分重叠/包含/暂停/跨午夜/双设备', () => {
  assert.equal(mergeStudyIntervals([ev('a', T, T + min(60), 60), ev('b', T, T + min(60), 60)]).exactMinutes, 60, '两个完全相同 60 分钟区间');
  assert.equal(mergeStudyIntervals([ev('a', T, T + min(60), 60), ev('b', T + min(60), T + min(120), 60)]).exactMinutes, 120, '不重叠');
  assert.equal(mergeStudyIntervals([ev('a', T, T + min(60), 60), ev('b', T + min(30), T + min(90), 60)]).exactMinutes, 90, '重叠 30 分钟');
  assert.equal(mergeStudyIntervals([ev('a', T, T + min(60), 60), ev('b', T + min(10), T + min(30), 20)]).exactMinutes, 60, '包含');
  assert.equal(mergeStudyIntervals([ev('a', T, T + min(60), 60, { pausedMinutes: min(10) })]).exactMinutes, 50, '暂停 10 分钟');
  assert.equal(mergeStudyIntervals([ev('a', T, T + min(60), 60), ev('a', T, T + min(60), 60)]).exactMinutes, 60, '相同事件双设备同步');
  // 北京时间 23:30 至次日 00:30 = 两天各 30 分钟
  const cross = Date.parse('2026-12-26T15:30:00.000Z');
  const r = mergeStudyIntervals([ev('x', cross, cross + min(60), 60)]);
  assert.equal(r.exactMinutes, 60);
  assert.equal(r.byDay.get('2026-12-26'), 30);
  assert.equal(r.byDay.get('2026-12-27'), 30);
});

test('V18.1 V17 只有每日汇总的数据不推断重叠，单独展示；专注与手动不重复相加', () => {
  const daily = { eventId: 'day:2026-12-26', source: 'day-log', category: '手动/其他学习', date: '2026-12-26', start: null, end: null, minutes: 30, confidence: 'daily-total' };
  const r = mergeStudyIntervals([ev('a', T, T + min(60), 60), daily]);
  assert.equal(r.exactMinutes, 60);
  assert.equal(r.dailyMinutes, 30);
  assert.equal(r.unknownOverlapMinutes, 30);
  assert.match(r.note, /不推断重叠/);
  const state = { days: { '2026-12-26': { minutes: 60, focusSessions: [{ id: 'f1', minutes: 60, start: T, end: T + min(60) }] } }, examLogs: [] };
  const sum = summarizeTime(state);
  assert.equal(sum.totalMinutes, 60, '手动 60 分钟与专注 60 分钟不重复计为 120');
  assert.equal(sum.focusMinutes, 60);
  assert.equal(sum.nonFocusMinutes, 0);
  assert.equal(dedupeEvents([...buildStudyEvents(state), ...buildStudyEvents(state)]).length, buildStudyEvents(state).length);
  const rs = rangeStats(state, '2026-12-26', '2026-12-26');
  assert.equal(rs.minutes, 60);
});

test('V18.1 V17 考研分科记录单独展示、不与统一口径重复累计', () => {
  const state = { days: { '2026-12-26': { minutes: 45, focusSessions: [] } }, examLogs: [{ id: 'e1', date: '2026-12-26', subject: 'math', minutes: 30, title: '高数' }, { id: 'e1', date: '2026-12-26', subject: 'math', minutes: 30, title: '高数' }] };
  const sum = summarizeTime(state);
  assert.equal(sum.totalMinutes, 45);
  assert.equal(sum.examMinutes, 30, '相同事件去重');
  assert.equal(sum.examByDay.get('2026-12-26'), 30);
  assert.match(sum.note, /单独展示/);
});
