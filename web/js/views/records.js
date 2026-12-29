import {remoteRead} from '../core/remote-cache.js';
import {morph} from '../ui/morph.js';
import {ankiAnalysis} from '../core/analytics.js';
/* =========================================================
 * 学习记录页：累计统计、热力图、日期定位与筛选时间线
 * =======================================================*/
import { $, esc, dstr, fmtCn, weekdayCn, parseday, todayStr } from '../core/util.js';
import { icon } from '../core/icons.js';
import { withArchives } from '../core/archives.js';
let state;
import { state as hotState, ui } from '../core/store.js';
import { streak, totalMinutes } from '../core/stats.js';
import { historicalProblem } from './algo/index.js';
import { openDay } from '../ui/modal.js';

var recFilter = { query: '', date: '' };

let heatYear='',heatMode='minutes',ankiDays;
function heatRange() {
  var today = parseday(todayStr());
  if(heatYear)today=parseday(heatYear+'-01-01');
  var monday = new Date(today.getTime());
  monday.setUTCDate(today.getUTCDate() - ((today.getUTCDay() + 6) % 7) - (heatYear?0:51*7));
  var cells = [];
  for (var i = 0; i < (heatYear?Math.ceil(((parseday(heatYear+"-12-31")-monday)/86400000+1)/7):52)*7; i++) {
    var d = new Date(monday.getTime());
    d.setUTCDate(monday.getUTCDate() + i);
    cells.push(dstr(d));
  }
  return cells;
}

function dayMatchesQuery(date, rec, dayTasks, q) {
  if (!q) return true;
  if (date.includes(q)) return true;
  if ((rec.note || '').toLowerCase().includes(q)) return true;
  if ((rec.episodes || []).some(function (x) { return ((x.title || '') + ' ' + (x.course || '')).toLowerCase().includes(q); })) return true;
  if ((rec.problems || []).some(function (pid) { var pr = historicalProblem(pid); return pr && (pr.title || '').toLowerCase().includes(q); })) return true;
  if ((dayTasks || []).some(function (t) { return (t.title || '').toLowerCase().includes(q); })) return true;
  return false;
}

function renderRecords(filterOnly = false) {
  state=withArchives(hotState,()=>{if(ui.view==='records')renderRecords();});
  const dayActive=k=>{const d=state.days[k];return d&&(d.minutes>0||d.episodes?.length||d.problems?.length);};
  const dayHasContent=k=>dayActive(k)||state.days[k]?.note;
  const longestStreak=()=>{
    let best=0,run=0,prev;
    for(const date of Object.keys(state.days).filter(dayActive).sort()){
      const t=Date.parse(date);
      run=t-prev===86400000?run+1:1;
      best=Math.max(best,run);prev=t;
    }
    return best;
  };
  const tasks = new Map();
  state.tasks.forEach(function (t) {
    if (!tasks.has(t.date)) tasks.set(t.date, []);
    tasks.get(t.date).push(t);
  });
  var allDays = [...new Set([...Object.keys(state.days).filter(dayHasContent), ...tasks.keys()])].sort().reverse();
  var activeDays = allDays.filter(dayActive).length;
  var mins = totalMinutes();
  var completed = allDays.reduce(function (sum, k) { return sum + (state.days[k]?.episodes.length || 0); }, 0);
  var best = longestStreak();
  var today = todayStr();

  var q = recFilter.query.trim().toLowerCase();
  var days = allDays.filter(function (date) {
    if (recFilter.date && date !== recFilter.date) return false;
    return dayMatchesQuery(date, state.days[date] || {}, tasks.get(date) || [], q);
  });

  var cells = heatRange();
  var cols = [];
  for (var i = 0; i < cells.length; i += 7) cols.push(cells.slice(i, i + 7));
  var monthRow = cols.map(function (col, ci) {
    var m = +col[0].slice(5, 7);
    var prev = ci > 0 ? +cols[ci - 1][0].slice(5, 7) : 0;
    return '<span>' + (m !== prev ? m + '月' : '') + '</span>';
  }).join('');
  var heatHtml = '<div class="heat">' +
    '<div class="heat-months">' + monthRow + '</div>' +
    '<div class="heat-body">' +
      '<div class="heat-days"><span></span><span>一</span><span></span><span>三</span><span></span><span>五</span><span></span></div>' +
      '<div class="heat-grid">' + cols.map(function (col) {
        return '<div class="col">' + col.map(function (date) {
          if (date > today) return '<span class="cell" style="opacity:.25"></span>';
          var rec = state.days[date];
          if(heatYear&&!date.startsWith(heatYear))return '<span class="cell" style="visibility:hidden"></span>';
          const amount=heatMode==='anki'?ankiDays?.get(date)?.answers:heatMode==='minutes'?rec?.minutes:rec?.[heatMode]?.length;
          const c=amount?Math.ceil(amount/(heatMode==='minutes'?30:heatMode==='anki'?10:1)):0;
          var lvl = c === 0 ? '' : c === 1 ? 'l1' : c <= 2 ? 'l2' : c <= 4 ? 'l3' : 'l4';
          return '<span class="cell ' + lvl + (date === today ? ' today' : '') + (c > 0 ? ' clickable' : '') + '" ' +
            'data-act="open-day" data-date="' + date + '" title="' + fmtCn(date) + '：' + (amount==null?'没有记录':amount+' '+({minutes:'分钟',episodes:'节',problems:'道',anki:'次'})[heatMode]) + '"></span>';
        }).join('') + '</div>';
      }).join('') + '</div>' +
    '</div>' +
  '</div>';

  var byMonth = {};
  days.forEach(function (k) {
    var m = k.slice(0, 7);
    (byMonth[m] = byMonth[m] || []).push(k);
  });

  var timeline = Object.keys(byMonth).sort().reverse().map(function (m) {
    var a = m.split('-');
    var head = '<div class="month-h">' + a[0] + ' 年 ' + (+a[1]) + ' 月</div>';
    var items = byMonth[m].map(function (date) {
      var rec = state.days[date] || {};
      var eps = (rec.episodes || []).slice().reverse();
      var epHtml = eps.map(function (x) {
        return '<div><span class="ck">✓</span>' + esc(x.title) + ' <span class="dim">· ' + esc(x.course) + (x.t ? ' ' + esc(x.t) : '') + '</span></div>';
      }).join('');
      var algoN = (rec.problems || []).length;
      var algoHtml = algoN
        ? '<div class="day-algo">算法 ' + algoN + ' 题：' +
          (rec.problems || []).map(function (pid) {
            var pr = historicalProblem(pid);
            return pr ? esc(pr.title) : '';
          }).filter(Boolean).join('、') + '</div>'
        : '';
      return '<div class="day-item">' +
        '<div class="day-d"><div class="n">' + (+date.slice(8)) + '</div><div class="w">周' + weekdayCn(date) + '</div></div>' +
        '<div class="day-main">' +
          '<div class="dm-t">' +
            '<span class="tag ok">' + eps.length + ' 节</span>' +
            (algoN ? '<span class="tag blue">算法 ' + algoN + ' 题</span>' : '') +
            (rec.minutes ? '<span class="tag gold">' + rec.minutes + ' 分钟</span>' : '') +
            '<button class="btn sm ghost" data-act="open-day" data-date="' + date + '">详情 / 编辑</button>' +
          '</div>' +
          (epHtml ? '<div class="day-eps">' + epHtml + '</div>' : '') +
          algoHtml +
          (tasks.get(date) || []).map(function (t) { return '<div class="day-eps">' + (t.done ? '✓ ' : '○ ') + esc(t.title) + '</div>'; }).join('') +
          (rec.note ? '<div class="day-note">' + esc(rec.note) + '</div>' : '') +
        '</div>' +
      '</div>';
    }).join('');
    return head + items;
  }).join('');

  const results = timeline || '<div class="empty"><span class="big">' + icon('calendar') + '</span>' + (allDays.length ? '没有匹配当前筛选条件的记录' : '还没有任何学习记录<br>去「今日学习」完成第一节课吧') + '</div>';
  const count = days.length + ' / ' + allDays.length + ' 天';
  if (filterOnly === true && $('#recResults')) {
    morph($('#recResults'),results);
    $('#recCount').textContent = count;
    $('#recClear').hidden = !recFilter.query && !recFilter.date;
    return;
  }
  $('#view-records').innerHTML =
    '<div class="page-head"><div><h1>学习记录</h1>' +
    '<div class="sub">每一天的足迹，点热力图上的格子或选择日期可以补记与回顾</div></div>' +
    '<div class="head-actions"><a class="btn ghost" href="#/analytics">学习分析与周报 ↗</a><button class="btn" data-act="export-md">导出 Markdown</button></div></div>' +

    '<div class="sum-grid">' +
      '<div class="stat green"><div class="k">累计学习天数</div><div class="v">' + activeDays + '<small>天</small></div><div class="s">有课时、刷题或时长的天数</div></div>' +
      '<div class="stat gold"><div class="k">累计学习时长</div><div class="v">' + (mins >= 60 ? (mins / 60).toFixed(1) : mins) + '<small>' + (mins >= 60 ? '小时' : '分钟') + '</small></div><div class="s">共 ' + mins + ' 分钟</div></div>' +
      '<div class="stat"><div class="k">累计完成课时</div><div class="v">' + completed + '<small>节</small></div><div class="s">按每日实际打卡累计</div></div>' +
      '<div class="stat blue-top"><div class="k">最长连续</div><div class="v">' + best + '<small>天</small></div><div class="s">当前连续 ' + streak() + ' 天</div></div>' +
    '</div>' +

    '<div class="card" style="margin-bottom:16px">' +
      '<div class="card-h"><h3>学习热力图</h3><span class="hint">点击日期查看或补记</span></div>' +
      '<div class="plan-actions"><select id="heatYear" aria-label="热力图年份"><option value="">最近 52 周</option>'+[...new Set([today,...Object.keys(state.days),...(ankiDays?.keys()||[])].map(k=>k.slice(0,4)))].sort().reverse().map(y=>'<option '+(heatYear===y?'selected':'')+'>'+esc(y)+'</option>').join('')+'</select><select id="heatMode" aria-label="热力图维度">'+Object.entries({minutes:'学习时长',episodes:'完成课时',problems:'算法刷题',anki:'Anki 作答'}).map(([v,name])=>'<option value="'+v+'" '+(heatMode===v?'selected':'')+'>'+name+'</option>').join('')+'</select></div>'+
      (heatMode==='anki'&&ankiDays===null?'<p>暂时无法读取 Anki 作答。<button class="btn sm" id="retryHeat">重试</button></p>':'')+
      '<div class="heat-wrap">' + heatHtml + '</div>' +
      '<div class="heat-legend"><span>少</span><span class="cell"></span><span class="cell l1"></span><span class="cell l2"></span><span class="cell l3"></span><span class="cell l4"></span><span>多</span></div>' +
    '</div>' +

    '<div class="card"><div class="card-h"><h3>时间线</h3><span class="hint" id="recCount" aria-live="polite">' + count + '</span></div>' +
      '<div class="rec-filters">' +
        '<div class="search"><input id="recSearch" type="search" placeholder="搜索笔记、课程、任务或算法题…" value="' + esc(recFilter.query) + '" aria-label="筛选学习记录"></div>' +
        '<input id="recDate" type="date" value="' + esc(recFilter.date) + '" aria-label="按日期定位">' +
        (recFilter.date ? '<button type="button" class="btn sm blue" id="recOpenDate">打开该日详情</button>' : '') +
        '<button type="button" class="btn sm ghost" id="recClear"' + (recFilter.query || recFilter.date ? '' : ' hidden') + '>清除筛选</button>' +
      '</div>' +
      '<div id="recResults">' + results + '</div>' +
    '</div>';
}

function filterRecords(e) {
  if (ui.view !== 'records' || e.target.id !== 'recSearch' || e.isComposing) return;
  if (recFilter.query === e.target.value) return;
  recFilter.query = e.target.value;
  renderRecords(true);
}
document.getElementById('view-records').addEventListener('input', filterRecords);
document.getElementById('view-records').addEventListener('compositionend', filterRecords);
document.getElementById('view-records').addEventListener('change', function (e) {
  if (ui.view !== 'records') return;
  if (e.target.id === 'recDate') {
    recFilter.date = e.target.value;
    renderRecords();
  }
});
document.getElementById('view-records').addEventListener('click', function (e) {
  if (ui.view !== 'records') return;
  if (e.target.id === 'recClear') { recFilter = { query: '', date: '' }; renderRecords(); }
  if (e.target.id === 'recOpenDate' && recFilter.date) openDay(recFilter.date);
});

export {
  heatRange, renderRecords
};

document.getElementById('view-records').addEventListener('change',async e=>{
  if(!['heatMode','heatYear'].includes(e.target.id))return;
  if(e.target.id==='heatYear')heatYear=e.target.value;
  else heatMode=e.target.value;
  if(heatMode==='anki'&&(!ankiDays||e.target.id==='heatMode')){
    try{const data=await (await remoteRead('/api/anki')).json();ankiDays=new Map(ankiAnalysis(data).days||[]);}
    catch{ankiDays=null;}
  }
  renderRecords();
});
document.getElementById('view-records').addEventListener('click',e=>{
  if(e.target.id==='retryHeat')$('#heatMode').dispatchEvent(new Event('change',{bubbles:true}));
});
window.addEventListener('study-account-changed',()=>{ankiDays=undefined;});
