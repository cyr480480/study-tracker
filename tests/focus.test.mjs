import test from 'node:test';
import assert from 'node:assert/strict';
import { focusElapsedMs, focusSettlement } from '../web/js/core/focus-time.js';

// 北京时间 = UTC+8：2026-12-26 23:50 北京 = 2026-12-26T15:50:00Z
const T = (iso) => Date.parse(iso);
const START_2350 = T('2026-12-26T15:50:00Z');
const AT_0005 = T('2026-12-26T16:05:00Z');
const AT_0015 = T('2026-12-26T16:15:00Z');
const AT_2355 = T('2026-12-26T15:55:00Z');
const NEXT_DAY_EVENING = T('2026-12-27T12:00:00Z');

function days(settlement) {
  return Object.fromEntries(settlement.days.map(d => [d.date, d.minutes]));
}

test('专注分配：23:50 开始、次日 00:05 暂停并结束 → 10 + 5 分钟（之后延迟结算也一样）', () => {
  const paused = {
    id: 'f1', date: '2026-12-26', minutes: 25, start: 0, used: AT_0005 - START_2350,
    segments: [{ s: START_2350, e: AT_0005 }]
  };
  assert.equal(focusElapsedMs(paused, AT_0005), 15 * 60000);
  assert.equal(focusSettlement(paused, AT_0005).totalMinutes, 15);
  assert.deepEqual(days(focusSettlement(paused, AT_0005)), { '2026-12-26': 10, '2026-12-27': 5 });
  // 隔一天才触发结算，时间段不丢，仍按实际运行时间分配。
  assert.deepEqual(days(focusSettlement(paused, NEXT_DAY_EVENING)), { '2026-12-26': 10, '2026-12-27': 5 });
});

test('专注分配：23:50 开始 25 分钟完成，隔一天重新打开网页结算 → 10 + 15 分钟', () => {
  const active = { id: 'f2', date: '2026-12-26', minutes: 25, start: START_2350, used: 0, segments: [] };
  assert.equal(focusElapsedMs(active, AT_0015), 25 * 60000);
  assert.deepEqual(days(focusSettlement(active, AT_0015)), { '2026-12-26': 10, '2026-12-27': 15 });
  assert.equal(focusSettlement(active, NEXT_DAY_EVENING).totalMinutes, 25);
  assert.deepEqual(days(focusSettlement(active, NEXT_DAY_EVENING)), { '2026-12-26': 10, '2026-12-27': 15 });
});

test('专注分配：多次暂停/恢复跨午夜按各实际运行段累计', () => {
  const timer = {
    id: 'f3', date: '2026-12-26', minutes: 25, start: 0, used: 25 * 60000,
    segments: [
      { s: T('2026-12-26T15:40:00Z'), e: AT_2355 }, // 23:40–23:55 共 15 分钟
      { s: AT_0005, e: AT_0015 }                   // 00:05–00:15 共 10 分钟
    ]
  };
  assert.equal(focusElapsedMs(timer, NEXT_DAY_EVENING), 25 * 60000);
  const result = focusSettlement(timer, NEXT_DAY_EVENING);
  assert.equal(result.totalMinutes, 25);
  assert.deepEqual(days(result), { '2026-12-26': 15, '2026-12-27': 10 });
});

test('专注分配：旧计时数据兼容（只有 used/start，没有 segments）', () => {
  const pausedOld = { id: 'old1', date: '2026-12-26', minutes: 25, start: 0, used: 15 * 60000 };
  assert.deepEqual(days(focusSettlement(pausedOld, NEXT_DAY_EVENING)), { '2026-12-26': 15 });
  const activeOld = { id: 'old2', date: '2026-12-26', minutes: 25, start: START_2350, used: 5 * 60000 };
  // 旧口径 used 归开始当天 5 分钟；活跃段 23:50–00:05 再拆 10 + 5。
  assert.deepEqual(days(focusSettlement(activeOld, AT_0005)), { '2026-12-26': 15, '2026-12-27': 5 });
  const converted = {
    id: 'old3', date: '2026-12-26', minutes: 25, start: 0, used: 20 * 60000, legacyUsed: 5 * 60000,
    segments: [{ s: START_2350, e: AT_0005 }]
  };
  assert.deepEqual(days(focusSettlement(converted, NEXT_DAY_EVENING)), { '2026-12-26': 15, '2026-12-27': 5 });
});

test('专注分配：不会超过设定时长，普通非跨午夜保持开始当天', () => {
  const over = { id: 'f4', date: '2026-12-26', minutes: 25, start: START_2350, used: 0, segments: [] };
  const result = focusSettlement(over, T('2026-12-27T00:00:00Z'));
  assert.equal(result.totalMinutes, 25);
  assert.deepEqual(days(result), { '2026-12-26': 10, '2026-12-27': 15 });
  const normal = { id: 'f5', date: '2026-12-26', minutes: 45, start: T('2026-12-26T06:00:00Z'), used: 0, segments: [] };
  assert.deepEqual(days(focusSettlement(normal, T('2026-12-26T06:30:00Z'))), { '2026-12-26': 30 });
});

test('专注分配：不足一分钟返回 0 分钟；秒级余数按最大余数法保持总分钟数', () => {
  const short = { id: 'f6', date: '2026-12-26', minutes: 25, start: START_2350, used: 0, segments: [] };
  assert.equal(focusSettlement(short, START_2350 + 59000).totalMinutes, 0);
  const half = { id: 'f7', date: '2026-12-26', minutes: 25, start: START_2350, used: 0, segments: [] };
  // 10 分 30 秒 + 14 分 30 秒 = 25 分钟
  const settled = focusSettlement(half, AT_0015 + 30000);
  assert.equal(settled.totalMinutes, 25);
  assert.equal(settled.days.reduce((n, d) => n + d.minutes, 0), 25);
});
