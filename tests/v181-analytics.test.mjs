import test from 'node:test';
import assert from 'node:assert/strict';
import { periodRange, completionStats, tasksInRange, algoAnalysis, ankiAnalysis, healthAnalysis, readingAnalysis, reportAnalytics, autoSummary } from '../web/js/core/analytics.js';
import { annualReport, annualMarkdown, daysOfYear, isLeapYear, yearRange } from '../web/js/core/annual.js';

const state = (extra = {}) => ({ courses: [], days: {}, tasks: [], examLogs: [], mistakes: [], settings: {}, algo: { problems: [], history: [] }, ...extra });
const day = (i, minutes) => ['2026-12-' + String(i).padStart(2, '0'), { minutes, episodes: [], problems: [], focusSessions: [], note: '' }];

test('V18.1 V17 分析中心：区间、完成率、算法/Anki/健康/阅读分析与自动总结', () => {
  const st = state({ days: Object.fromEntries([day(20, 100), day(21, 50), day(22, 80)]), tasks: [{ id: 't1', date: '2026-12-20', done: true }, { id: 't2', date: '2026-12-21', done: false }] });
  const range = periodRange('custom', '2026-12-26', { start: '2026-12-20', end: '2026-12-22' });
  assert.equal(range.start, '2026-12-20');
  assert.equal(range.end, '2026-12-22');
  assert.equal(tasksInRange(st, range.start, range.end).total, 2);
  assert.equal(typeof completionStats(st, range.start, range.end).episodes, 'number');
  const algo = algoAnalysis(st);
  assert.ok(algo && typeof algo === 'object');
  assert.ok(Array.isArray(algo.byTopic));
  const snap = { collected: 1, decks: [{ path: ['A'], counts: [10, 0, 0, 0, 0, 0], days: [['2026-12-20', 5, 1000, 1, 2, 3, 4], ['2026-12-21', 3, 500, 0, 1, 1, 1]] }] };
  const ank = ankiAnalysis(snap);
  assert.ok(ank && typeof ank === 'object');
  const healthRows = Array.from({ length: 8 }, (_, i) => ({ day: '2026-12-' + String(11 + i).padStart(2, '0'), sleep: 20000 + i * 1000, score: 70 + i, steps: 4000 + i * 500 }));
  const missing=healthAnalysis(healthRows,st);
  assert.equal(missing.sleepStudy.n,0,'日期没有交集，缺失学习记录不能计为 0');
  assert.equal(missing.sleepStudy.r,null);
  const paired=Object.fromEntries(healthRows.map((r,i)=>[r.day,{minutes:i*10}]));
  const health=healthAnalysis(healthRows,{...st,days:paired});
  assert.equal(health.sleepStudy.r,1);
  assert.equal(health.sleepStudy.n >= 5, true, '样本数≥5 才计算描述性相关');
  const read = readingAnalysis({ connected: true, books: [], stats: {}, month: null });
  assert.ok(read && typeof read === 'object');
  const rep = reportAnalytics(st, { kind: 'custom', start: '2026-12-20', end: '2026-12-22', today: '2026-12-26' });
  assert.ok(rep && rep.overview);
  const sum = autoSummary(st, 'weekly', { today: '2026-12-26' });
  assert.equal(typeof sum.text, 'string');
  assert.match(sum.title, /每周学习总结/);
  assert.ok(sum.text.length > 0);
  assert.match(autoSummary(st, 'daily', { today: '2026-12-26' }).text, /每日学习总结/);
  assert.match(autoSummary(st, 'monthly', { today: '2026-12-26' }).text, /每月学习总结/);
});

test('V18.1 V18 年度按真实年份过滤，不臆测历史趋势', () => {
  const st = state({ days: { '2025-06-01': { minutes: 999, episodes: [], problems: [] }, '2026-03-01': { minutes: 60, episodes: [], problems: [] }, '2026-03-02': { minutes: 30, episodes: [], problems: [] } }, courses: [] });
  const r = annualReport(st, 2026, { now: Date.parse('2026-12-26T00:00:00.000Z') });
  assert.equal(r.year, 2026);
  assert.equal(r.overview.totalMinutes, 90, '2025 年记录不计入 2026 年报');
  assert.equal(r.overview.studyDays, 2);
  assert.equal(r.range.days.length, 365);
  assert.equal(r.heatmap.minutes.length, 365);
  assert.equal(r.anki.available, false);
  assert.equal(r.reading.available, false);
  assert.equal(r.health.available, false);
  assert.match(r.coverage.note, /不会推算或伪造/);
  const md = annualMarkdown(r);
  assert.match(md, /2026/);
  assert.ok(!md.includes('999'), '不得把往年时长写进本年报');
});

test('V18.1 V18 热力图动态周列：闰年 366 天、54 周列年份与年份切换', () => {
  assert.equal(isLeapYear(2024), true);
  assert.equal(isLeapYear(2100), false);
  assert.equal(isLeapYear(2000), true);
  assert.equal(daysOfYear(2024).length, 366);
  assert.equal(daysOfYear(2023).length, 365);
  const cols = y => {
    const r = yearRange(y);
    const lead = (new Date(r.start + 'T00:00:00Z').getUTCDay() + 6) % 7;
    return Math.ceil((lead + r.days.length) / 7);
  };
  assert.equal(cols(2024), 53);
  assert.equal(cols(2012), 54, '闰年且元旦为周日 → 54 周列');
  const leap = annualReport(state(), 2012, { now: Date.parse('2012-12-31T00:00:00.000Z') });
  assert.equal(leap.range.days.length, 366);
  assert.equal(leap.heatmap.minutes.length, 366);
  assert.equal(leap.leap, true);
  const normal = annualReport(state(), 2023, { now: Date.parse('2023-12-31T00:00:00.000Z') });
  assert.equal(normal.heatmap.minutes.length, 365);
  assert.equal(normal.leap, false);
});
