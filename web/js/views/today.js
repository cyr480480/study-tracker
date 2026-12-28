import {lightDay} from '../features/light-day.js';
import {svgLineChart} from '../core/charts.js';
import {cachedHighlights} from './weread.js';
import {openDetail} from './mistakes.js';
import {normalizePlan} from '../core/plan.js';
/* =========================================================
 * 今日学习工作台：核心指标、任务与专注、继续学习、7日趋势、待复习与打卡
 * =======================================================*/
import { QUOTES } from '../core/config.js';
import { planner } from '../features/planner.js';
import { due } from '../features/training.js';
import { allMistakes, mistakeDue } from '../core/mistakes.js';
import { $, esc, fmtCn, fmtDate, weekdayCn, parseday, shiftDay, todayStr } from '../core/util.js';
import { icon } from '../core/icons.js';
import { state, ui } from '../core/store.js';
import { activeCourses, courseStats, dayHasContent, globalStats, streak, longestStreak, todayDoneList } from '../core/stats.js';

function dailyQuote() {
  var t = todayStr();
  var seed = 0;
  for (var i = 0; i < t.length; i++) seed = (seed * 31 + t.charCodeAt(i)) % 9973;
  return QUOTES[seed % QUOTES.length];
}

function nextEpisode() {
  var pool = activeCourses().filter(function (c) { return (c.episodes || []).length > 0; });
  var withLast = pool.filter(function (c) { return c.lastStudied; })
    .sort(function (a, b) { return a.lastStudied < b.lastStudied ? 1 : -1; });
  var ordered = withLast.concat(pool.filter(function (c) { return !c.lastStudied; }));
  for (var i = 0; i < ordered.length; i++) {
    var c = ordered[i];
    var eps = c.episodes || [];
    for (var k = 0; k < eps.length; k++) {
      if (!eps[k].done) return { course: c, ep: eps[k] };
    }
  }
  return null;
}

function weekTrendHtml(today) {
  var days = [];
  for (var i = 6; i >= 0; i--) {
    var d = shiftDay(today, -i);
    var rec = state.days[d];
    days.push({ date: d, mins: rec ? (rec.minutes || 0) : 0, isToday: i === 0 });
  }
  var max = Math.max(30, ...days.map(function (x) { return x.mins; }));
  var total = days.reduce(function (s, x) { return s + x.mins; }, 0);
  if (!total) {
    return '<div class="empty">最近 7 天暂无学习时长记录<br>完成一次专注计时或手动记录时长后会在这里展示趋势</div>';
  }
  return svgLineChart(days.map(x=>({label:x.date,value:state.days[x.date]?.minutes})),{title:'每日学习时长',unit:' 分钟',area:true})+'<div class="today-mini-bars">' + days.map(function (x) {
    var h = x.mins ? Math.max(6, Math.round(x.mins / max * 62)) : 3;
    return '<div class="today-mini-bar' + (x.isToday ? ' is-today' : '') + '" title="' + x.date + ' · ' + x.mins + ' 分钟">' +
      '<b>' + (x.mins || '') + '</b>' +
      '<i style="height:' + h + 'px"></i>' +
      '<small>' + (x.isToday ? '今天' : x.date.slice(5)) + '</small>' +
    '</div>';
  }).join('') + '</div><div class="help" style="margin-top:8px">近 7 天累计 ' + total + ' 分钟 · 日均 ' + Math.round(total / 7) + ' 分钟</div>';
}

function renderToday() {
  var today = todayStr();
  var d = state.days[today];
  var doneToday = todayDoneList();
  var minutes = d ? d.minutes : 0;
  var goal = state.settings.dailyGoal || 3;
  var g = globalStats();
  var goalPct = Math.min(100, Math.round(doneToday.length / goal * 100));
  var algoToday = d && d.problems ? d.problems.length : 0;
  if (ui.todayDraft.date !== today) ui.todayDraft = { date: today };
  var note = ui.todayDraft.note ?? (d ? d.note : '');
  var inputMinutes = ui.todayDraft.minutes ?? (d ? minutes : 30);

  var targetHtml = '';
  if (state.settings.targetDate) {
    var left = Math.ceil((parseday(state.settings.targetDate) - parseday(today)) / 86400000);
    targetHtml = left >= 0
      ? '<span class="tag gold">距目标 ' + left + ' 天</span>'
      : '<span class="tag">目标日期已过</span>';
  }

  var doneHtml = doneToday.length
    ? doneToday.map(function (x) {
        return '<div class="done-item">' +
          '<span class="dot"></span>' +
          '<div class="di-main"><div class="t">' + esc(x.title || '') + '</div>' +
          '<div class="c">' + esc(x.course || '') + '</div></div>' +
          '<span class="tm">' + esc(x.t || '') + '</span>' +
          '</div>';
      }).join('')
    : '<div class="empty"><span class="big">' + icon('coffee') + '</span>今天还没有完成课时<br>可从上方「继续学习」开始，或前往课程库勾选</div>';

  var prevDay = '';
  for (var pi = 1; pi <= 60; pi++) {
    var pd = shiftDay(today, -pi);
    if (dayHasContent(pd)) { prevDay = pd; break; }
  }
  var prevHtml = '';
  if (prevDay) {
    var pr = state.days[prevDay];
    var pEps = (pr.episodes || []).slice().reverse();
    prevHtml = '<div class="done-divider"></div>' +
      '<div class="prev-head"><span>上次学习 · ' + fmtDate(prevDay) + ' 周' + weekdayCn(prevDay) + '</span>' +
      '<button class="btn sm ghost" data-act="open-day" data-date="' + prevDay + '">回顾 / 补记</button></div>' +
      (pEps.length
        ? pEps.slice(0, 4).map(function (x) {
            return '<div class="prev-ep"><span class="ck">✓</span>' + esc(x.title) +
              ' <span class="dim">· ' + esc(x.course) + '</span></div>';
          }).join('')
        : '<div class="help" style="padding:4px 2px">' + (pr.problems && pr.problems.length ? '算法 ' + pr.problems.length + ' 题 · ' : '') + (pr.minutes || 0) + ' 分钟</div>') +
      (pr.note ? '<div class="prev-note">' + esc(pr.note) + '</div>' : '');
  }

  var nx = nextEpisode();
  var nextInner = nx
    ? '<div class="nx"><div class="t">' + esc(nx.ep.title) + '</div>' +
      '<div class="c">' + esc(nx.course.title) + '</div></div>' +
      '<button class="btn blue" data-act="toggle-ep" data-id="' + esc(nx.ep.id) + '">标记完成</button>' +
      (nx.ep.url || nx.course.url
        ? '<a class="btn" href="' + esc(nx.ep.url || nx.course.url) + '" target="_blank" rel="noopener">' + (nx.ep.url ? '打开课时' : '打开课程') + '</a>'
        : '<a class="btn" href="#/courses">查看课程</a>')
    : (activeCourses().length
        ? '<div class="nx"><div class="t">所有在学课时均已完成</div><div class="c">可以添加新课程，或前往错题中心巩固复习</div></div><a class="btn" href="#/courses">课程库</a>'
        : '<div class="nx"><div class="t">还没有课程</div><div class="c">先添加一门课程，开始你的第一条记录</div></div>' +
          '<a class="btn primary" href="#/courses">添加课程</a>' +
          '<button class="btn" data-act="load-demo">看看示例</button>');

  var actives = activeCourses();
  var archivedN = state.courses.length - actives.length;
  var progressHint = '共 ' + actives.length + ' 门' + (archivedN ? ' · 已归档 ' + archivedN + ' 门' : '');

  var courseRows = actives.map(function (c) {
    var s = courseStats(c);
    return '<div class="cq-row">' +
      '<span class="nm" title="' + esc(c.title) + '">' + esc(c.title) + '</span>' +
      '<div class="pill-bar"><i style="width:' + s.pct + '%;background:' + esc(c.color) + '"></i></div>' +
      '<span class="pc">' + s.done + '/' + s.total + '</span>' +
      '</div>';
  }).join('') || '<div class="help">暂无在学课程</div>';

  var reviews = state.algo.problems.filter(due).length;
  const mistakes=allMistakes(state);
  var dueMistakes = mistakes.filter(function (m) { return mistakeDue(m, today); });
  var dueListHtml = dueMistakes.length
    ? '<div class="today-due-list">' + dueMistakes.slice(0, 5).map(function (m) {
        return '<a class="today-due-row" href="' + (m.sourceType === 'algo' ? '#/algo' : '#/mistakes') + '">' +
          '<span>' + esc(m.title) + '</span>' +
          '<span class="tag ' + (m.sourceType === 'algo' ? 'blue' : 'gold') + '">' + (m.sourceType === 'algo' ? '算法复习' : '错题复习') + '</span>' +
        '</a>';
      }).join('') + '</div>'
    : '<div class="empty">今日暂无到期错题或算法题<br>保持节奏，可随时前往错题中心抽题巩固</div>';

  const plan=normalizePlan(state.settings.studyPlan);
  const resting=plan.specialDays[today]===0||(plan.specialDays[today]===undefined&&plan.restDays.includes(parseday(today).getUTCDay()));
  $('#view-today').innerHTML =
    '<div class="page-head">' +
      '<div><h1>今日学习</h1>' +
      '<div class="sub">' + fmtCn(today) + (resting?' · 今天是计划休息日，放松充电':'') + '</div></div>' +
      '<div class="head-actions">' + targetHtml +
      '<a class="btn ghost" href="#/plan">今日计划</a>' +
      '<button class="btn" id="quickNote">写笔记</button>' +
      '<button class="btn primary" id="quickTime">记时长</button></div>' +
    '</div>' +

    '<div class="stat-grid">' +
      '<div class="stat gold"><div class="k">今日学习时长</div><div class="v">' + minutes + '<small>分钟</small></div>' +
      '<div class="s">' + (minutes >= 60 ? '约 ' + (minutes / 60).toFixed(1) + ' 小时' : '持续专注，积少成多') + '</div></div>' +
      '<div class="stat blue-top"><div class="k">今日完成课时</div><div class="v">' + doneToday.length + '<small>节</small></div>' +
      '<div class="s">每日目标 ' + goal + ' 节 · 完成 ' + goalPct + '%</div>' +
      '<div class="pill-bar" style="margin-top:8px"><i style="width:' + goalPct + '%"></i></div></div>' +
      '<a class="stat" href="#/mistakes"><div class="k">今日待复习</div><div class="v">' + dueMistakes.length + '<small>项</small></div>' +
      '<div class="s">今日刷题 ' + algoToday + ' · 算法到期 ' + reviews + ' ↗</div></a>' +
      '<div class="stat green"><div class="k">连续学习</div><div class="v">' + streak() + '<small>天</small></div>' +
      '<div class="s">最长连续 ' + longestStreak() + ' 天</div></div>' +
    '</div>' +

    planner() +
    '<div class="card resume-card"><div class="card-h"><h3>继续学习</h3><span class="hint">在学总进度 ' + g.pct + '%</span></div>' +
      '<div class="next-inner">' + nextInner + '</div></div>' +

    '<div class="today-grid">' +
      '<div class="card">' +
        '<div class="card-h"><h3>今天完成的课时</h3><span class="hint">' + doneToday.length + ' 节</span></div>' +
        '<div class="done-list">' + doneHtml + '</div>' +
        prevHtml +
      '</div>' +
      '<div class="card">' +
        '<div class="card-h"><h3>学习打卡</h3><span class="hint">时长 / 今日笔记</span></div>' +
        '<div class="mini-form">' +
          '<div class="seg" id="minSeg">' +
            [15, 30, 45, 60, 90, 120].map(function (m) {
              return '<button type="button" data-act="pick-min" data-min="' + m + '" class="' + (m === Number(inputMinutes) ? 'on' : '') + '">' + m + ' 分钟</button>';
            }).join('') +
          '</div>' +
          '<div class="today-log-row">' +
            '<input type="number" id="logMinutes" min="0" max="1440" value="' + esc(inputMinutes) + '" placeholder="分钟">' +
            '<button class="btn blue" data-act="save-log">保存时长</button>' +
          '</div>' +
          '<label class="field"><b>今日笔记</b>' +
            '<textarea id="logNote" placeholder="今天学了什么？哪里卡住了？明天继续哪一节？">' + esc(note) + '</textarea>' +
          '</label>' +
          '<div><button class="btn" data-act="save-note">保存笔记</button></div>' +
          '<div class="help">课时勾选会自动记入当天；此处记录看视频、刷题或看书的学习时长，可随时补充。</div>' +
        '</div>' +
      '</div>' +
    '</div>' +

    '<div id="dailyReview" hidden></div>'+
    '<div class="today-secondary-grid">' +
      '<div class="card"><div class="card-h"><h3>最近 7 天学习趋势</h3><a class="btn sm ghost" href="#/records">查看记录</a></div>' +
        weekTrendHtml(today) + '</div>' +
      '<div class="card"><div class="card-h"><h3>待复习提醒</h3><a class="btn sm ghost" href="#/mistakes">进入错题中心</a></div>' +
        dueListHtml + '</div>' +
    '</div>' +

    '<div class="card next-card">' +
      '<div class="card-h"><h3>在学课程进度</h3><span class="hint">' + progressHint + '</span></div>' +
      '<div class="course-quick">' + courseRows + '</div>' +
    '</div>';
  dailyReview(today,mistakes);
  lightDay($('#view-today'));
  $('#quickNote').onclick = function () { $('#logNote').focus(); };
  $('#quickTime').onclick = function () { $('#logMinutes').select(); };
}
export {
  renderToday, dailyQuote, nextEpisode
};

let reviewOffset=0,collapsed=false;
function dailyReview(today,mistakes=allMistakes(state)){
  const box=$('#dailyReview');
  const notes=[];
  for(const course of state.courses)for(const ep of course.episodes||[]){
    if(!ep.note?.trim()||ep.doneAt===today)continue;
    notes.push({title:course.title,text:ep.note,route:'courses',prepare:()=>{
      ui.courseTab=course.archived?'history':'active';ui.courseQuery=course.title;ui.openNotes[ep.id]=true;
    },open:()=>{
      const list=[...document.querySelectorAll('#view-courses .ep-list')].find(el=>el.dataset.cid===course.id);
      list?.closest('.chapters').querySelector('[data-ep-mode=all]')?.click();
      list?.querySelector('[data-id="'+CSS.escape(ep.id)+'"]')?.scrollIntoView({block:'center'});
    }});
  }
  const favorites=mistakes.filter(m=>m.favorite&&!m.archived).map(m=>({
    title:'收藏错题',text:m.title,route:'mistakes',open:()=>openDetail(m.id)
  }));
  const pools=[cachedHighlights(),notes,favorites].filter(items=>items.length);
  if(!pools.length)return;
  const entries=pools.map(items=>items[(Math.floor(parseday(today).getTime()/86400000)+reviewOffset)%items.length]);
  box.hidden=false;
  box.innerHTML='<details class="card" '+(collapsed?'':'open')+'><summary>每日回顾 · '+entries.length+' 条</summary>'+
    entries.map((item,i)=>'<button class="recall-link" data-recall="'+i+'"><b>'+esc(item.title)+'</b><span>'+esc(item.text.slice(0,110))+'</span></button>').join('')+
    (pools.some(items=>items.length>1)?'<button class="btn sm ghost" id="recallNext">换一组</button>':'')+'</details>';
  box.firstElementChild.ontoggle=e=>{collapsed=!e.target.open;};
  box.onclick=e=>{
    if(e.target.closest('#recallNext')){reviewOffset++;dailyReview(today);return;}
    const item=entries[e.target.closest('[data-recall]')?.dataset.recall];
    if(!item)return;
    item.prepare?.();
    window.addEventListener('hashchange',()=>{if(ui.view===item.route)item.open();},{once:true});
    location.hash='#/'+item.route;
  };
}
