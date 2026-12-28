import { state, ui, dayRec, save } from '../../core/store.js';
import { due, nextReview, trainingBar, filterHot } from '../../features/training.js';
import { todayStr, esc, fmtDate, fmtCn, $, toast } from '../../core/util.js';
import { DIFF_MAP, ALGO_STATUS_MAP, DIFFS, ALGO_STATUS, ALGO_PLATFORM_MAP } from '../../core/config.js';
import { hotStats, hot100GroupsHtml } from './hot100.js';
import { practicePanel, algoDocResetState } from './editor.js';
import { icon } from '../../core/icons.js';
import { topicOverview } from './index.js';
import { renderSide } from '../../ui/side-summary.js';

/* ---------------- 算法刷题 ---------------- */
function findProblem(id) {
  for (var i = 0; i < state.algo.problems.length; i++) if (state.algo.problems[i].id === id) return state.algo.problems[i];
  return null;
}

function algoStats() {
  var ps = state.algo.problems;
  var st = { total: ps.length, mastered: 0, review: 0, doing: 0, todo: 0 };
  ps.forEach(function (p) {
    if (p.status === 'mastered') st.mastered++;
    else if (due(p)) st.review++;
    else if (p.status === 'doing') st.doing++;
    else st.todo++;
  });
  var d = state.days[todayStr()];
  st.today = d && d.problems ? d.problems.length : 0;
  return st;
}

function allAlgoTags() {
  var map = {};
  state.algo.problems.forEach(function (p) {
    (p.tags || []).forEach(function (t) { map[t] = (map[t] || 0) + 1; });
  });
  return Object.keys(map).sort(function (a, b) { return map[b] - map[a]; });
}

function filteredProblems() {
  var q = ui.algoQuery.trim().toLowerCase();
  return state.algo.problems.filter(function (p) {
    if (ui.algoDiff !== 'all' && p.difficulty !== ui.algoDiff) return false;
    if (ui.algoStatus !== 'all' && (ui.algoStatus==='review'?!due(p):p.status !== ui.algoStatus)) return false;
    if (ui.algoTag && (p.tags || []).indexOf(ui.algoTag) < 0) return false;
    if (!q) return true;
    return (p.title || '').toLowerCase().indexOf(q) >= 0 ||
      (p.note || '').toLowerCase().indexOf(q) >= 0 ||
      p.practiceNotes.some(function (n) { return n.note.toLowerCase().includes(q); }) ||
      (p.tags || []).join(' ').toLowerCase().indexOf(q) >= 0;
  });
}

function diffBadge(p) {
  var d = DIFF_MAP[p.difficulty] || DIFF_MAP.medium;
  return '<span class="diff diff-' + d.v + '">' + d.label + '</span>';
}

function statusBadge(p) {
  var s = ALGO_STATUS_MAP[p.status] || ALGO_STATUS_MAP.todo;
  return '<span class="algo-st ' + (s.cls ? 'st-' + s.cls : '') + '">' + s.label + '</span>';
}

// 题目笔记独立于各次练习，旧笔记没有可靠的轮次信息。
function problemNotesText(p) {
  return [p.note].concat(p.practiceNotes.map(function (n) {
    return '第 ' + n.round + ' 次' + (n.date ? ' · ' + n.date : '') + '\n' + n.note;
  })).filter(Boolean).join('\n\n');
}

function practiceButton(p, key) {
  var count = p.practiceNotes.length + (p.note ? 1 : 0) + (p.training||[]).filter(t=>t.reason).length;
  return '<button type="button" class="ar-count' + (p.attempts ? '' : ' untried') + '" ' +
    'aria-expanded="' + ui.algoOpen.has(key) + '" aria-label="' + esc(p.title) + '，已刷 ' + p.attempts + ' 次，查看心得">' +
    '<span>已刷 <strong>' + p.attempts + '</strong> 次</span>' +
    '<span class="ar-fold">' + (count ? '心得 ' + count : '写心得') + '</span></button>';
}

function renderAlgo(filterOnly = false) {
  var hot = ui.algoSet === 'hot100';
  var st = hot ? hotStats() : algoStats();
  var list = hot ? [] : filteredProblems();
  var tags = hot ? [] : allAlgoTags();
  var today = todayStr();
  var reviewQueue = hot ? [] : state.algo.problems.filter(due)
    .sort((a,b)=>nextReview(a).localeCompare(nextReview(b)));

  var diffBtns = '<button class="algo-chip ' + (ui.algoDiff === 'all' ? 'on' : '') + '" data-act="algo-diff" data-v="all">全部难度</button>' +
    DIFFS.map(function (d) {
      return '<button class="algo-chip ' + (ui.algoDiff === d.v ? 'on' : '') + '" data-act="algo-diff" data-v="' + d.v + '">' + d.label + '</button>';
    }).join('');
  var statusBtns = '<button class="algo-chip ' + (ui.algoStatus === 'all' ? 'on' : '') + '" data-act="algo-status" data-v="all">全部状态</button>' +
    ALGO_STATUS.map(function (s) {
      return '<button class="algo-chip ' + (ui.algoStatus === s.v ? 'on' : '') + '" data-act="algo-status" data-v="' + s.v + '">' + s.label + '</button>';
    }).join('');
  var tagBtns = tags.length
    ? '<button class="algo-chip ' + (!ui.algoTag ? 'on' : '') + '" data-act="algo-tag" data-v="">全部标签</button>' +
      tags.slice(0, 12).map(function (t) {
        return '<button class="algo-chip ' + (ui.algoTag === t ? 'on' : '') + '" data-act="algo-tag" data-v="' + esc(t) + '">' + esc(t) + '</button>';
      }).join('')
    : '';

  var rowsHtml = list.map(function (p) {
    var pf = ALGO_PLATFORM_MAP[p.platform] || ALGO_PLATFORM_MAP.other;
    var doneToday = !!(state.days[today] && state.days[today].problems && state.days[today].problems.indexOf(p.id) >= 0);
    var tagHtml = (p.tags || []).slice(0, 3).map(function (t) { return '<span class="algo-tag">' + esc(t) + '</span>'; }).join('');
    var key = 'list-' + p.id;
    return '<div class="algo-row ' + (p.status === 'mastered' ? 'mastered' : '') + '">' +
      '<div class="ar-main" data-act="algo-toggle" data-id="' + esc(p.id) + '" data-key="' + esc(key) + '">' +
        practiceButton(p, key) +
        '<div class="ar-info"><div class="ar-top">' +
          diffBadge(p) + '<span class="ar-title">' + esc(p.title) + '</span>' + statusBadge(p) +
          (doneToday ? '<span class="algo-done-today" title="今天已刷">今日 ✓</span>' : '') +
        '</div>' +
        '<div class="ar-meta">' +
          (p.url ? '<a href="' + esc(p.url) + '" target="_blank" rel="noopener" title="打开原题">' + esc(pf.label) + ' ↗</a>'
                 : '<span>' + esc(pf.label) + '</span>') +
          (tagHtml ? '<span class="sep">·</span>' + tagHtml : '') +
          (p.statement ? '<span class="algo-tag doc-tag" title="已保存题目描述">题目</span>' : '') +
          (p.analysis ? '<span class="algo-tag doc-tag" title="已保存解析">解析</span>' : '') +
          (p.lastAt ? '<span class="sep">·</span><span>最近 ' + fmtDate(p.lastAt) + '</span>' : '') +
          (nextReview(p)?'<span class="algo-tag">'+(due(p)?'待复习':'下次 '+nextReview(p))+'</span>':'')+
        '</div></div>' +
      '</div>' +
      '<div class="ar-acts">' +
        '<button class="btn sm blue" data-train="'+esc(p.id)+'">详细练习</button>'+
        '<button class="btn sm ' + (doneToday ? 'ghost' : 'blue') + '" data-act="algo-solve" data-id="' + esc(p.id) + '" title="记录今天的这次练习">' +
          (doneToday ? '再次记录' : '今日已刷') + '</button>' +
        (p.status === 'mastered'
          ? '<button class="btn sm ghost" data-act="algo-status-set" data-id="' + esc(p.id) + '" data-v="doing">继续练</button>'
          : '<button class="btn sm ghost" data-act="algo-status-set" data-id="' + esc(p.id) + '" data-v="mastered">标记掌握</button>') +
        '<button class="btn sm algo-overflow" aria-expanded="false" aria-label="更多题目操作">⋯</button>'+
        '<button class="btn sm ghost" data-act="algo-edit" data-id="' + esc(p.id) + '">编辑</button>' +
        '<button class="btn sm ghost" data-act="algo-del" data-id="' + esc(p.id) + '">删除</button>' +
      '</div>' +
      (ui.algoOpen.has(key) ? practicePanel(p) : '') +
      '</div>';
  }).join('');

  var queueHtml = reviewQueue.length
    ? '<div class="card review-card">' +
        '<div class="card-h"><h3>复习队列</h3><span class="hint">包含到期和手动标记的题目</span></div>' +
        '<div class="review-list">' + reviewQueue.map(function (p) {
          var key = 'queue-' + p.id;
          return '<div class="review-item">' +
            '<div data-act="algo-toggle" data-id="' + esc(p.id) + '" data-key="' + esc(key) + '">' + practiceButton(p, key) + '</div>' +
            diffBadge(p) +
            (p.url ? '<a class="ri-title" href="' + esc(p.url) + '" target="_blank" rel="noopener">' + esc(p.title) + '</a>'
                   : '<span class="ri-title">' + esc(p.title) + '</span>') +
            '<span class="ri-last">' + (p.lastAt ? fmtDate(p.lastAt) + ' 练过' : '还没练过') + '</span>' +
            '<button class="btn sm" data-act="algo-solve" data-id="' + esc(p.id) + '">今日已刷</button>' +
            '<button class="btn sm ghost" data-act="algo-status-set" data-id="' + esc(p.id) + '" data-v="mastered">掌握</button>' +
            (ui.algoOpen.has(key) ? practicePanel(p) : '') +
            '</div>';
        }).join('') + '</div>' +
      '</div>'
    : '';

  var empty = '<div class="empty"><span class="big">' + icon('bolt') + '</span>' +
    (state.algo.problems.length ? '没有匹配的题目，换个筛选条件试试' : '还没有题目。<br>点右上角「+ 添加题目」，把常刷的题记进来；刷完点「今日已刷」就会记进当天学习记录') +
    '</div>';

  var setPick = '<label class="algo-set-pick" title="切换刷题列表">' +
    '<span>题单</span>' +
    '<select id="algoSet" aria-label="选择题单">' +
      '<option value="mine"' + (hot ? '' : ' selected') + '>我的题库</option>' +
      '<option value="hot100"' + (hot ? ' selected' : '') + '>LeetCode Hot 100</option>' +
    '</select></label>';

  var statHtml = hot
    ? '<div class="stat-grid">' +
        '<div class="stat"><div class="k">题单总数</div><div class="v">' + st.total + '<small>题</small></div><div class="s">' + st.groups + ' 个类型 · 按类型编号</div></div>' +
        '<div class="stat green"><div class="k">已掌握</div><div class="v">' + st.mastered + '<small>题</small></div><div class="s">已加入题库 ' + st.added + ' 题</div></div>' +
        '<div class="stat gold"><div class="k">待复习</div><div class="v">' + st.review + '<small>题</small></div><div class="s">' + (st.review ? '按类型回看错题' : '暂无待复习') + '</div></div>' +
        '<div class="stat"><div class="k">今日已刷</div><div class="v">' + st.today + '<small>题</small></div><div class="s">' + fmtCn(today) + '</div></div>' +
      '</div>'
    : '<div class="stat-grid">' +
        '<div class="stat"><div class="k">题库总数</div><div class="v">' + st.total + '<small>题</small></div><div class="s">在练 ' + st.doing + ' · 未开始 ' + st.todo + '</div></div>' +
        '<div class="stat green"><div class="k">已掌握</div><div class="v">' + st.mastered + '<small>题</small></div><div class="s">' + (st.total ? Math.round(st.mastered / st.total * 100) : 0) + '% 的题目</div></div>' +
        '<div class="stat gold"><div class="k">待复习</div><div class="v">' + st.review + '<small>题</small></div><div class="s">' + (st.review ? '建议按队列顺序复习' : '暂无待复习') + '</div></div>' +
        '<div class="stat"><div class="k">今日已刷</div><div class="v">' + st.today + '<small>题</small></div><div class="s">' + fmtCn(today) + '</div></div>' +
      '</div>';

  var bankHtml = hot
    ? '<div class="card-h"><h3>LeetCode Hot 100</h3><span class="hint">官方 17 个类型 · 01–100</span></div>' +
      '<div class="hot-tip">点「题目/解析」查看题意、分步演示和 Java 代码。点「+ 题库」收藏，或点「今日已刷」入库并记录练习。</div>' +
      '<div class="hot-groups">' + hot100GroupsHtml() + '</div>'
    : '<div class="card-h"><h3>题库</h3><div class="card-h-right">' +
        '<span class="hint" id="algoCount">' + list.length + ' / ' + st.total + ' 题</span>' +
        (state.algo.problems.length ? '<button type="button" class="btn sm ghost" data-act="algo-clear" title="删除我的题库里的全部题目">清空题库</button>' : '') +
      '</div></div>' +
      '<div class="algo-filters">' +
        '<div class="search"><input id="algoSearch" placeholder="搜索题目 / 标签 / 思路…" value="' + esc(ui.algoQuery) + '"></div>' +
        '<div class="algo-chips">' + diffBtns + '</div>' +
        '<div class="algo-chips">' + statusBtns + '</div>' +
        (tagBtns ? '<div class="algo-chips">' + tagBtns + '</div>' : '') +
      '</div>' +
      '<div class="algo-list" id="algoList">' + (list.length ? rowsHtml : empty) + '</div>';

  if (filterOnly === true && !hot && $('#algoList')) {
    $('#algoList').innerHTML = list.length ? rowsHtml : empty;
    $('#algoCount').textContent = list.length + ' / ' + st.total + ' 题';
    return;
  }
  $('#view-algo').innerHTML =
    '<div class="page-head"><div><h1>算法刷题</h1>' +
      '<div class="sub">点击次数或题名，展开本题心得。每次记录都会累加次数，同一天同一题只计入 1 道。</div></div>' +
      '<div class="head-actions">' +
        setPick +
        '<a class="btn" href="https://programmercarl.com/" target="_blank" rel="noopener" title="代码随想录">代码随想录</a>' +
        '<a class="btn" href="https://leetcode.cn/problemset/" target="_blank" rel="noopener" title="力扣题库">力扣题库</a>' +
        '<button type="button" class="btn" data-act="algo-anki" title="把错题导出到 Anki">Anki 错题</button>' +
        '<button type="button" class="btn primary" data-act="algo-add">+ 添加题目</button>' +
      '</div></div>' +

    statHtml +
    trainingBar(hot) + topicOverview(hot) +
    queueHtml +

    '<div class="card" style="margin-top:16px">' + bankHtml + '</div>';
  if(hot && ui.hotQuery){$('#hotFind').value=ui.hotQuery;filterHot(ui.hotQuery);}
}

function recordSolve(p, openKey, attemptId) {
  var today = todayStr();
  var d = dayRec(today, true);
  if (d.problems.indexOf(p.id) < 0) d.problems.push(p.id);
  p.attempts++;
  if (!Array.isArray(p.syncAttempts)) p.syncAttempts = [];
  p.syncAttempts.push(attemptId||crypto.randomUUID());
  p.lastAt = today;
  if (!p.firstDone) p.firstDone = today;
  if (p.status === 'todo' || p.status==='review') p.status = 'doing';
  if (!save()) return false;
  if (openKey) ui.algoOpen.add(openKey);
  return true;
}

function algoSolve(id, fromQueue) {
  var p = findProblem(id);
  if (!p) return;
  if (!recordSolve(p, (fromQueue ? 'queue-' : 'list-') + id)) return;
  toast(p.title + ' · 已刷 ' + p.attempts + ' 次', 'ok');
  renderAlgo();
  renderSide();
}

function algoSetStatus(id, st) {
  var p = findProblem(id);
  if (!p) return;
  p.status = ALGO_STATUS_MAP[st] ? st : 'doing';
  if (!save()) return false;
  toast('已更新为：' + ALGO_STATUS_MAP[p.status].label, 'ok');
  renderAlgo();
}

function algoDelete(id) {
  var p = findProblem(id);
  if (!p) return;
  state.algo.problems = state.algo.problems.filter(function (x) { return x.id !== id; });
  if (Object.keys(state.days).some(function (k) { return (state.days[k].problems || []).includes(id); })) {
    if (!state.algo.history) state.algo.history = [];
    state.algo.history.push({ id: id, title: p.title, difficulty: p.difficulty, platform: p.platform });
  }
  if (!save()) return false;
  renderAlgo();
  renderSide();
  toast('已删除，历史学习记录已保留');
}

function algoClearBank() {
  var ps = state.algo.problems.slice();
  if (!ps.length) { toast('我的题库已经是空的'); return; }
  if (!state.algo.history) state.algo.history = [];
  ps.forEach(function (p) {
    state.algo.history.push({ id: p.id, title: p.title, difficulty: p.difficulty, platform: p.platform });
  });
  state.algo.problems = [];
  if (!save()) return false;
  algoDocResetState();
  ui.algoOpen.clear();
  renderAlgo();
  renderSide();
  toast('已清空我的题库（' + ps.length + ' 题），历史学习记录保留');
  return true;
}

function historicalProblem(id) {
  return findProblem(id) || (state.algo.history || []).find(function (p) { return p.id === id; });
}

export { renderAlgo, recordSolve, diffBadge, statusBadge, findProblem, historicalProblem, algoStats, allAlgoTags, filteredProblems, algoSolve, algoSetStatus, algoDelete, algoClearBank, problemNotesText };
