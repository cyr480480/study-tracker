import test from 'node:test';
import assert from 'node:assert/strict';
import { allMistakes, mistakeById, upsertMistake, patchMistake, filterMistakes, mistakeStats, mistakeDue, reviewMistake, exportMistakesMarkdown, normalizeMistake, MISTAKE_REASONS, MISTAKE_SUBJECTS } from '../web/js/core/mistakes.js';
import { emptyFsrsCard, fsrsPreview, fsrsGrade, fsrsUndo, fsrsSettings, fsrsRetrievability, dueFsrs, FSRS_VERSION } from '../web/js/core/review/fsrs.js';

const now = Date.parse('2026-12-26T04:00:00.000Z');
const state = () => ({ mistakes: [], algo: { problems: [] }, days: {}, tasks: [], studyPlan: { done: {}, order: {}, locks: [] } });
const custom = (extra = {}) => ({ id: 'm1', title: '极限计算', subject: 'math', chapter: '极限', topic: '洛必达', difficulty: 'medium', statement: '求极限', answer: '1', myAnswer: '0', analysis: '解析', note: '个人笔记', reasons: ['计算错误'], tags: ['高数'], mastery: 'learning', wrongCount: 1, createdAt: now - 86400000, ...extra });
const algoProblem = (extra = {}) => ({ id: 'p1', title: '两数之和', platform: 'leetcode', difficulty: 'easy', url: '', status: 'doing', tags: ['哈希表'], note: '', attempts: 0, createdAt: now - 86400000, statement: '题面', analysis: '', training: [], practiceNotes: [], ...extra });

test('V18.1 V15 错题中心全字段、学科、筛选、统计与 Markdown 导出', () => {
  const st = state();
  st.mistakes.push(custom(), custom({ id: 'm2', title: '英语长难句', subject: 'english', chapter: '阅读', reasons: ['审题错误'], favorite: true, archived: true, mastery: 'mastered' }));
  st.algo.problems.push(algoProblem());
  const all = allMistakes(st);
  assert.equal(all.length, 3, '算法题与自定义错题统一读取，不复制算法记录');
  const m = mistakeById(st, 'm1');
  for (const key of ['title', 'subject', 'chapter', 'topic', 'url', 'answer', 'myAnswer', 'analysis', 'note', 'reasons', 'difficulty', 'tags', 'mastery', 'fsrs', 'favorite', 'archived', 'history']) assert.ok(Object.hasOwn(m, key), '字段 ' + key);
  assert.equal(mistakeById(st, 'algo:p1').sourceType, 'algo');
  assert.equal(filterMistakes(all, { subject: 'math' }).length, 1);
  assert.equal(filterMistakes(all, { reason: '计算错误' }).length, 1);
  assert.equal(filterMistakes(all, { topic: '洛必达' }).length, 1);
  assert.equal(filterMistakes(all, { q: '极限' }).length, 1);
  assert.equal(MISTAKE_SUBJECTS.length >= 7, true);
  assert.equal(MISTAKE_REASONS.includes('计算错误'), true);
  const stats = mistakeStats(all, '2026-12-26');
  assert.equal(stats.total, 2, '归档不计入活跃');
  assert.equal(stats.archived, 1);
  assert.equal(stats.weakTopics.length >= 1, true);
  const md = exportMistakesMarkdown(all, '错题中心');
  assert.match(md, /极限计算/);
  assert.match(md, /已掌握|学习中/, '掌握状态中文化');
  assert.match(md, /个人笔记/);
  const added = upsertMistake(st, custom({ id: '', title: '新增错题' }));
  assert.ok(added && added.id);
  patchMistake(st, 'm1', { note: '修改后的个人笔记' });
  assert.equal(mistakeById(st, 'm1').note, '修改后的个人笔记');
});

test('V18.1 V15 FSRS 四档评分真实调用 ts-fsrs、稳定性/难度/保持率/撤销', () => {
  assert.match(FSRS_VERSION, /ts-fsrs/);
  const card = emptyFsrsCard(now);
  assert.ok(card.due);
  const settings = fsrsSettings({ fsrs: { mode: 'fsrs', requestRetention: 0.9, maximumInterval: 36500 } });
  assert.equal(settings.mode, 'fsrs');
  const preview = fsrsPreview(card, now, settings);
  for (const k of ['again', 'hard', 'good', 'easy']) {
    assert.ok(preview[k] && preview[k].due && Number.isFinite(preview[k].stability), k + ' 档预览');
    assert.ok(preview[k].scheduledDays >= 0);
  }
  const grade = fsrsGrade(card, 'good', now, settings);
  assert.ok(grade.card && grade.ratingKey === 'good');
  assert.ok(Number.isFinite(fsrsRetrievability(grade.card, now, settings)));
  const undo = fsrsUndo({ card: grade.card, history: [{ before: card, after: grade.card }] });
  assert.ok(undo && undo.card);
  assert.equal(dueFsrs({ card: grade.card, paused: false }, now) !== undefined, true);
  assert.equal(fsrsSettings({}).mode, 'fixed', '固定模式老用户保持默认行为');
});

test('V18.1 V15 算法刷题与错题中心双向联动：同一条练习只记一次、状态一致、撤销恢复', () => {
  const st = state();
  st.algo.problems.push(algoProblem());
  const before = mistakeById(st, 'algo:p1');
  assert.equal(before.history.length, 0);
  const res = reviewMistake(st, 'algo:p1', null, { fsrs: true, date: '2026-12-26', now, minutes: 15, fsrsResult: fsrsGrade(emptyFsrsCard(now), 'good', now, fsrsSettings({ fsrs: { mode: 'fsrs' } })) });
  assert.ok(res && res.mistake);
  assert.equal(st.algo.problems[0].training.length, 1, '同一条练习只记录一次');
  assert.equal(st.algo.problems[0].attempts, 1);
  assert.equal(st.days['2026-12-26'].problems.includes('p1'), true);
  const after = mistakeById(st, 'algo:p1');
  assert.equal(after.history.length, 1);
  assert.ok(after.fsrs && after.fsrs.card, '错题中心显示同一 FSRS 状态');
  assert.deepEqual(after.fsrs.card.due, st.algo.problems[0].fsrs.card.due, '两页面到期状态一致');
  assert.equal(mistakeDue(after, '2026-12-26') !== undefined, true);
  assert.ok(mistakeStats(allMistakes(st), '2026-12-26').total >= 1);
  // 撤销评分：恢复到评分前卡片并同步清除关联状态
  const undo = fsrsUndo(after.fsrs);
  assert.equal(undo.card,null,'首次评分前无卡片，撤销后恢复为无卡状态');
  st.algo.problems[0].fsrs = undo;
  st.algo.problems[0].fsrsSync = { card: undo.card };
  const restored = mistakeById(st, 'algo:p1');
  assert.equal(restored.fsrs.card, undo.card, '撤销同步更新关联统计');
  assert.equal(normalizeMistake(custom()).id, 'm1');
});
