import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAnkiSnapshot, conservation, UNASSIGNED_NAME } from '../web/js/core/anki-model.js';

const deck = (path, counts, days, extra = {}) => ({ path, counts, days, ...extra });
const row = (day, answers, time, ratings) => [day, answers, time, ...ratings];

// 需求指定数据：总 53 次作答 / 639 秒；普通牌组 14 次 / 413 秒；历史作答 39 次 / 226 秒。
const normal = deck(['考研', '英语'], [10, 5, 0, 0, 0, 0], [row('2026-12-25', 6, 200, [1, 2, 2, 1]), row('2026-12-26', 8, 213, [2, 3, 2, 1])]);
const history = deck([UNASSIGNED_NAME], [0, 0, 0, 0, 0, 0], [row('2026-12-20', 19, 100, [5, 5, 5, 4]), row('2026-12-21', 20, 126, [5, 5, 5, 5])], { history: true });
const snapshot = { collected: 5000, decks: [normal, history] };

test('V18.1 V12.1 Anki 未归属历史：53 次 / 639 秒守恒，14+39=53、413+226=639', () => {
  const p = parseAnkiSnapshot(snapshot);
  assert.equal(p.decks.length, 1);
  assert.equal(p.unassigned.found, true);
  const c = conservation(snapshot);
  assert.equal(c.totalAnswers, 53);
  assert.equal(c.totalTime, 639);
  assert.equal(c.deckAnswers, 14);
  assert.equal(c.deckTime, 413);
  assert.equal(c.historyAnswers, 39);
  assert.equal(c.historyTime, 226);
  assert.equal(c.answersOk, true);
  assert.equal(c.timeOk, true);
  assert.equal(c.cardsOk, true);
  assert.equal(c.deckAnswers + c.historyAnswers, c.totalAnswers);
  assert.equal(c.deckTime + c.historyTime, c.totalTime);
  assert.deepEqual(p.unassigned.ratings, [10, 10, 10, 9]);
  assert.deepEqual(p.unassigned.dateRange, ['2026-12-20', '2026-12-21']);
  assert.equal(p.unassigned.days.length, 2);
});

test('V18.1 V12.1 稳定分类字段、旧版兼容与同名正常牌组不被误判', () => {
  // 新版快照：history: true 即分类，名称无关
  const byField = parseAnkiSnapshot({ decks: [deck(['任意名称'], [1, 0, 0, 0, 0, 0], [row('2026-01-01', 1, 10, [1, 0, 0, 0])], { history: true, kind: 'history' })] });
  assert.equal(byField.decks.length, 0);
  assert.equal(byField.unassigned.answers, 1);
  // 旧版快照：中文占位名且无稳定 ID 才按历史
  const legacy = parseAnkiSnapshot({ decks: [deck([UNASSIGNED_NAME], [0, 0, 0, 0, 0, 0], [row('2026-01-01', 2, 20, [1, 1, 0, 0])])] });
  assert.equal(legacy.unassigned.answers, 2);
  assert.equal(legacy.unassigned.legacyNameOnly, true);
  // 真实存在的同名牌组（带稳定 deckId）不被错误分类
  const real = parseAnkiSnapshot({ decks: [deck([UNASSIGNED_NAME], [7, 0, 0, 0, 0, 0], [row('2026-01-01', 3, 30, [1, 1, 1, 0])], { deckId: 12345 })] });
  assert.equal(real.decks.length, 1);
  assert.equal(real.unassigned.found, false);
  assert.equal(conservation({ decks: [deck([UNASSIGNED_NAME], [7, 0, 0, 0, 0, 0], [row('2026-01-01', 3, 30, [1, 1, 1, 0])], { deckId: 12345 })] }).answersOk, true);
});

test('V18.1 V12.1 父子牌组、空牌组、同一天多次作答、不同日期与筛选排序后守恒', () => {
  const decks = [
    deck(['父'], [3, 0, 0, 0, 0, 0], []),
    deck(['父', '子'], [2, 0, 0, 0, 0, 0], [row('2026-03-01', 2, 40, [1, 1, 0, 0]), row('2026-03-02', 3, 60, [0, 1, 1, 1])]),
    deck(['空牌组'], [0, 0, 0, 0, 0, 0], []),
    deck(['父', '子'], [1, 0, 0, 0, 0, 0], [row('2026-03-01', 1, 20, [1, 0, 0, 0])], { history: true, historyReason: 'deleted_deck' }),
    deck(['历史', '旧牌组'], [0, 0, 0, 0, 0, 0], [row('2025-12-31', 4, 80, [1, 1, 1, 1])], { history: true, kind: 'history' })
  ];
  const snap = { collected: 1000, decks };
  const c = conservation(snap);
  assert.equal(c.totalAnswers, 10);
  assert.equal(c.deckAnswers, 5);
  assert.equal(c.historyAnswers, 5);
  assert.equal(c.answersOk, true);
  assert.equal(c.timeOk, true);
  assert.equal(c.cardsOk, true);
  const p = parseAnkiSnapshot(snap);
  assert.equal(p.decks.length, 3);
  assert.equal(p.unassigned.days.length, 2);
  assert.equal(p.unassigned.dateRange[0], '2025-12-31');
  const rated = p.unassigned.ratings.reduce((a, b) => a + b, 0);
  assert.equal(rated, 5, '评分统计与作答数一致');
  const sorted = p.unassigned.days.slice().sort((a, b) => b.answers - a.answers);
  assert.equal(sorted.reduce((n, d) => n + d.answers, 0), 5, '排序后数值不变');
  const filtered = p.unassigned.days.filter(d => d.day >= '2026-01-01');
  assert.equal(filtered.reduce((n, d) => n + d.answers, 0), 1, '日期范围筛选明确且独立');
});
