import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

// 用独立进程切换系统时区，验证日期工具始终按北京时间（UTC+8）输出，不随设备时区漂移。
function runInZone(zone) {
  const script = `
import { todayStr, dstr, hhmm, fmtCn, shiftDay, weekdayIndex, dayStartMs, beijingParts, parseday } from './web/js/core/util.js';
Date.now = () => Date.parse('2026-12-26T15:30:00Z'); // 北京 12-26 23:30；东京 12-27 00:30
const out = {
  zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  offset: new Date('2026-12-26T15:30:00Z').getTimezoneOffset(),
  today: todayStr(),
  nextDay: dstr(Date.parse('2026-12-26T16:00:00Z')),
  hhmm: hhmm(Date.parse('2026-12-26T15:30:00Z')),
  cn: fmtCn('2026-12-26'),
  shift: shiftDay('2026-12-26', 1),
  weekday: weekdayIndex('2026-12-26'),
  midnight: new Date(dayStartMs('2026-12-27')).toISOString(),
  parts: beijingParts(Date.parse('2026-12-26T16:05:00Z')),
  parsed: parseday('2026-12-26').toISOString()
};
console.log(JSON.stringify(out));
`;
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    encoding: 'utf8', env: {...process.env, TZ: zone}
  }).trim());
}

test('全站日期工具：设备在东京时区，北京时间 23:30 仍算当天 12-26', () => {
  const r = runInZone('Asia/Tokyo');
  assert.equal(r.zone, 'Asia/Tokyo');
  assert.equal(r.offset, -540);
  assert.equal(r.today, '2026-12-26');
  assert.equal(r.nextDay, '2026-12-27');
  assert.equal(r.hhmm, '23:30');
  assert.equal(r.cn, '2026年12月26日 星期六');
  assert.equal(r.shift, '2026-12-27');
  assert.equal(r.weekday, 6);
  assert.equal(r.midnight, '2026-12-26T16:00:00.000Z');
  assert.equal(r.parts.y, 2026);
  assert.equal(r.parts.m, 12);
  assert.equal(r.parts.d, 27);
  assert.equal(r.parts.h, 0);
  assert.equal(r.parts.min, 5);
  assert.equal(r.parsed, '2026-12-26T00:00:00.000Z');
});

test('全站日期工具：设备在 UTC 时区，北京跨午夜后日期仍为次日', () => {
  const r = runInZone('UTC');
  assert.equal(r.zone, 'UTC');
  assert.equal(r.offset, 0);
  assert.equal(r.today, '2026-12-26');
  assert.equal(r.nextDay, '2026-12-27');
  assert.equal(r.hhmm, '23:30');
  assert.equal(r.shift, '2026-12-27');
});
