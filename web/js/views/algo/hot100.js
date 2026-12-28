import { state, save, ui } from '../../core/store.js';
import { uid, nowMs, toast, todayStr, esc } from '../../core/util.js';
import { hot100Item, ALGO_HOT100, ALGO_HOT100_GROUPS, hot100ByGroup } from '../../core/algo-hot100.js';
import { renderAlgo, recordSolve, diffBadge, statusBadge } from './bank.js';
import { renderSide } from '../../ui/side-summary.js';
import { due } from '../../features/training.js';
import { hotDocEditorHtml } from './editor.js';
import { hotPreviewHtml } from '../hot-lesson.js';

/* ---------------- 算法刷题 · Hot 100 题单 ---------------- */
function algoNormTitle(t) {
  return String(t || '').toLowerCase()
    .replace(/^\s*\d+[\.\、:：\s]*/, '')
    .replace(/[\s·\-—_()（）]/g, '')
    .replace(/结点/g, '节点');
}

function hotUrlMatches(url, slug) {
  var u = String(url || '').toLowerCase();
  var i = u.indexOf('/problems/' + slug);
  if (i < 0) return false;
  var next = u.charAt(i + 10 + slug.length);
  return next === '' || next === '/' || next === '?' || next === '#';
}

function hotMatch(h) {
  for (var i = 0; i < state.algo.problems.length; i++) {
    var p = state.algo.problems[i];
    if (hotUrlMatches(p.url, h.slug)) return p;
    if (algoNormTitle(p.title) === algoNormTitle(h.title)) return p;
  }
  return null;
}

function addHotProblem(h, fields) {
  var existing = hotMatch(h);
  if (existing) return existing;
  var p = {
    id: uid('p'),
    title: h.title,
    platform: 'leetcode',
    difficulty: h.difficulty,
    url: 'https://leetcode.cn/problems/' + h.slug + '/',
    status: 'todo',
    tags: [h.group],
    note: '',
    statement: '',
    analysis: '',
    attempts: 0,
    practiceNotes: [],
    firstDone: '',
    lastAt: '',
    createdAt: nowMs()
  };
  if (fields) Object.assign(p, fields);
  state.algo.problems.unshift(p);
  if (!save()) return null;
  return p;
}

function hotAdd(seq) {
  var h = hot100Item(seq);
  if (!h) return;
  if (hotMatch(h)) { toast('「' + h.title + '」已在题库中'); return; }
  if (!addHotProblem(h)) return;
  renderAlgo();
  renderSide();
  toast('已加入题库：' + h.title, 'ok');
}

function hotSolve(seq) {
  var h = hot100Item(seq);
  if (!h) return;
  var p = hotMatch(h);
  var created = false;
  if (!p) {
    p = addHotProblem(h);
    if (!p) return;
    created = true;
  }
  if (!recordSolve(p, '')) return;
  toast(h.title + ' · 已刷 ' + p.attempts + ' 次' + (created ? '，已自动加入题库' : ''), 'ok');
  renderAlgo();
  renderSide();
}

function hotStats() {
  var today = todayStr();
  var dayProblems = (state.days[today] && state.days[today].problems) || [];
  var st = { total: ALGO_HOT100.length, groups: ALGO_HOT100_GROUPS.length, added: 0, mastered: 0, review: 0, doing: 0, today: 0 };
  ALGO_HOT100.forEach(function (h) {
    var p = hotMatch(h);
    if (!p) return;
    st.added++;
    if (p.status === 'mastered') st.mastered++;
    else if (due(p)) st.review++;
    else if (p.status === 'doing') st.doing++;
    if (dayProblems.indexOf(p.id) >= 0) st.today++;
  });
  st.pct = st.total ? Math.round(st.mastered / st.total * 100) : 0;
  return st;
}

function hot100GroupsHtml() {
  var today = todayStr();
  var dayProblems = (state.days[today] && state.days[today].problems) || [];
  return hot100ByGroup().map(function (g) {
    var added = 0, mastered = 0;
    var rows = g.items.map(function (h) {
      var p = hotMatch(h);
      if (p) added++;
      if (p && p.status === 'mastered') mastered++;
      var doneToday = !!(p && dayProblems.indexOf(p.id) >= 0);
      var seqText = h.seq < 10 ? '0' + h.seq : String(h.seq);
      var open = ui.algoDocEdit && ui.algoDocEdit.seq === h.seq;
      var editing = open && ui.algoDocEdit.editing;
      return '<div class="hot-item' + (editing ? ' editing' : '') + '">' +
        '<div class="hot-row' + (p ? ' added' : '') + (p && p.status === 'mastered' ? ' mastered' : '') + '">' +
        '<span class="hot-seq" title="按类型编号">' + seqText + '</span>' +
        diffBadge(h) +
        '<a class="hot-title" href="https://leetcode.cn/problems/' + h.slug + '/" target="_blank" rel="noopener" title="在力扣打开原题">' +
          '<span class="hot-no">' + h.no + '.</span> ' + esc(h.title) + ' <span class="hot-out" aria-hidden="true">↗</span></a>' +
        (p ? statusBadge(p) : '<span class="algo-st">未加入</span>') +
        (p && p.attempts ? '<span class="hot-attempts">已刷 ' + p.attempts + ' 次</span>' : '') +
        (doneToday ? '<span class="algo-done-today" title="今天已刷">今日 ✓</span>' : '') +
        '<span class="hot-acts">' +
          '<button class="btn sm blue" data-train-hot="'+h.seq+'">练习</button>'+
          '<button class="btn sm ' + (open || (p && p.analysis) ? 'blue' : 'ghost') + '" data-act="hot-doc" data-seq="' + h.seq + '" aria-expanded="' + !!open + '">' +
            (open ? '收起' : p && p.analysis ? '解析 ✓' : '题目/解析') + '</button>' +
          (p ? '' : '<button class="btn sm ghost" data-act="hot-add" data-seq="' + h.seq + '">+ 题库</button>') +
          '<button class="btn sm ' + (doneToday ? 'ghost' : 'blue') + '" data-act="hot-solve" data-seq="' + h.seq + '">' + (doneToday ? '再次记录' : '今日已刷') + '</button>' +
        '</span>' +
        '</div>' +
        (editing ? hotDocEditorHtml(h, p) : open ? hotPreviewHtml(h, p) : '') +
      '</div>';
    }).join('');
    return '<details open class="hot-group" data-group="' + esc(g.name) + '">' +
      '<summary class="hot-group-head"><h3>' + esc(g.name) + '</h3>' +
        '<span class="hint">' + g.items.length + ' 题 · 已加入 ' + added + ' · 已掌握 ' + mastered + '</span></summary>' +
      '<div class="hot-rows">' + rows + '</div>' +
    '</details>';
  }).join('');
}

export { hotStats, hot100GroupsHtml, hotMatch, addHotProblem, hotAdd, hotSolve };
