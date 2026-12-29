import {draftHints} from '../features/drafts.js';
import {diskButtons} from '../features/baidu-course.js';
import {diskUrl} from '../core/baidu-share.js';
import {episodeLinks} from '../features/links.js';
import {renderMarkdown} from '../core/markdown.js';
import { minutesLeft, speeds, speed } from '../core/duration.js';
function durationLabel(eps){
  if(!eps.some(e=>e.durationSec))return '';
  const m=minutesLeft(eps);
  const unknown=eps.filter(e=>!e.done&&!e.durationSec).length;
  return '<div class="row">剩余时长约 '+Math.floor(m/60)+' 小时 '+m%60+' 分'+
    (unknown?'（'+unknown+' 节按 25 分估算）':'')+
    '</div>';
}
function speedControl(){
  return '<label>播放倍速 <select style="width:auto;min-height:36px" aria-label="播放倍速" class="course-speed">'+
    speeds.map(n=>'<option value="'+n+'"'+(speed()===n?' selected':'')+'>'+(Number.isInteger(n)?n.toFixed(1):n)+'x</option>').join('')+'</select></label>';
}
if(typeof document!=='undefined')document.addEventListener('change',event=>{
  if(!event.target.matches('.course-speed'))return;
  localStorage.setItem('study-tracker/speed',event.target.value);
  refreshCourseList();
});
/* =========================================================
 * 课程库页：在学 / 历史、课时列表、笔记面板、局部刷新
 * 由 legacy/split.mjs 从原 app.js 按行切分而来，函数体未改写
 * =======================================================*/
import { MASTERY, MASTERY_MAP, PLATFORM_TAGS, EXAM_SUBJECTS, examSubject } from '../core/config.js';
import { $, $$, esc, fmtDate, todayStr } from '../core/util.js';
import { icon } from '../core/icons.js';
import { renderSide } from '../ui/side-summary.js';
import { state, ui } from '../core/store.js';
import { activeCourses, historyCourses, courseStats } from '../core/stats.js';
import { findResource } from '../features/library-data.js';
import { examTracks } from '../core/exam-tracks.js';
import {examDashboard} from '../features/exam-log.js';
import { examPresetCourse } from '../features/exam-plans.js';

/* ---------------- 渲染：课程库 ---------------- */
function courseMatches(c, q) {
  if (!q) return true;
  q = q.toLowerCase();
  if ((c.title || '').toLowerCase().indexOf(q) >= 0) return true;
  return (c.episodes || []).some(function (e) { return (e.title || '').toLowerCase().indexOf(q) >= 0; });
}

function renderCourses() {
  var q = ui.courseQuery.trim();
  var actives = activeCourses();
  var archived = historyCourses();
  var isHistory = ui.courseTab === 'history';
  var source = isHistory ? archived : actives;
  var shown = source.filter(function (c) { return courseMatches(c, q); });

  $('#view-courses').innerHTML =
    '<div class="page-head">' +
      '<div><h1>' + (isHistory ? '历史学习' : '课程库') + '</h1>' +
      '<div class="sub">' + (isHistory
        ? '已经学完的课程会归档到这里，进度、笔记与标记都会保留'
        : '课程下直接是课时列表，勾选即记录到今天；标为「已学完」的课程会移入历史学习') + '</div></div>' +
      '<div class="head-actions">' +
        (isHistory
          ? '<a class="btn" href="#/courses" data-act="course-tab" data-tab="active">返回课程库</a>'
          : '<button class="btn primary" data-act="add-course">+ 添加课程</button><button class="btn" data-disk="course">从百度网盘导入目录</button>') +
      '</div>' +
    '</div>' +
    '<div class="course-tabs">' +
      '<button class="ctab ' + (!isHistory ? 'on' : '') + '" data-act="course-tab" data-tab="active">在学课程 <span class="ctab-n">' + actives.length + '</span></button>' +
      '<button class="ctab ' + (isHistory ? 'on' : '') + '" data-act="course-tab" data-tab="history">历史学习 <span class="ctab-n">' + archived.length + '</span></button>' +
    '</div>' +
    '<div class="toolbar">' + speedControl()+
      '<div class="search"><input id="courseSearch" placeholder="搜索课程 / 课时…" value="' + esc(ui.courseQuery) + '"></div>' +
      '<span class="hint dim" style="font-size:12px">' + (q ? '匹配 ' + shown.length + ' 门' : '') + '</span>' +
    '</div>' +
    '<div class="course-list" id="courseList">' + courseListHtml(shown, q, isHistory) + '</div>';
}

// 考研与课程库共用同一门课程及课时记录。
function examSubjectSummary(subjectId, today) {
  var courses = state.courses.filter(function (c) { return c.examSubject === subjectId; });
  var done = 0, total = 0, studied = 0;
  courses.forEach(function (c) {
    (c.episodes || []).forEach(function (ep) {
      total++;
      if (ep.done) done++;
      if (today.has(ep.id)) studied++;
    });
  });
  return { courses: courses, done: done, total: total, studied: studied, pct: total ? Math.round(100 * done / total) : 0 };
}

function examTrackHtml(track) {
  var c = examPresetCourse(track.id);
  var st = c ? courseStats(c) : null;
  var action;
  if (!c) {
    action = '<button class="btn sm primary" data-act="exam-preset-add" data-preset="' + esc(track.id) + '">+ 加入我的课程</button>';
  } else if (c.archived) {
    action = '<span class="tag gold">已学完 · 在历史学习中</span>';
  } else {
    action = '<span class="tag ok">已加入</span><span class="exam-track-count">' + st.done + ' / ' + st.total + ' 节</span>';
  }
  var doneTitles = {};
  if (c) c.episodes.forEach(function (ep) { if (ep.done) doneTitles[ep.title] = true; });
  var lessons = track.episodes.map(function (t, i) {
    var done = !!doneTitles[t];
    return '<li' + (done ? ' class="done"' : '') + '><span class="n">' + (done ? '✓' : (i + 1)) + '</span><span>' + esc(t) + '</span></li>';
  }).join('');
  return '<article class="exam-track' + (c ? ' added' : '') + '">' +
    '<div class="exam-track-top">' +
      '<div class="exam-track-main">' +
        '<span class="exam-track-stage">' + esc(track.stage) + '</span>' +
        '<h3>' + esc(track.title) + '</h3>' +
        '<div class="exam-track-meta">' + esc(track.meta) + '</div>' +
        '<p>' + esc(track.desc) + '</p>' +
      '</div>' +
      '<div class="exam-track-act">' + action + '</div>' +
    '</div>' +
    '<details class="exam-track-lessons">' +
      '<summary>查看目录（' + track.episodes.length + ' 节）</summary>' +
      '<ol class="exam-lesson-list">' + lessons + '</ol>' +
    '</details>' +
  '</article>';
}

function renderExam() {
  var selected = new URLSearchParams(location.hash.split('?')[1]).get('subject');
  var current = examSubject(selected) || EXAM_SUBJECTS[0];
  var today = new Set((state.days[todayStr()]?.episodes || []).map(function (e) { return e.ep; }));
  var cur = examSubjectSummary(current.id, today);
  var route = examTracks(current.id);
  var matches = function (c) { return c.examSubject === current.id; };
  var active = activeCourses().filter(matches);
  var past = historyCourses().filter(matches);
  var title = current.name;
  var box = $('#view-exam');
  var historyOpen = !!$('.exam-history[open]', box) && box.dataset.subject === current.id;
  box.dataset.subject = current.id;
  var intro = route ? route.intro : current.topics.join(' · ');
  var tagline = route ? route.tagline : current.topics.join(' · ');
  var routeHtml = '';
  if (route && route.tracks.length) {
    routeHtml = '<section class="exam-route" style="--subject:' + esc(current.color) + '">' +
      '<div class="exam-block-head"><div><h2>学习路线</h2>' +
        '<span class="hint">' + esc(route.source) + ' · ' + esc(route.tagline) + '</span></div></div>' +
      '<div class="exam-steps">' + route.steps.map(function (s, i) {
        return '<span><b>' + (i + 1) + '</b>' + esc(s) + '</span>';
      }).join('') + '</div>' +
      '<div class="exam-tracks">' + route.tracks.map(examTrackHtml).join('') + '</div>' +
    '</section>';
  }
  var compareHtml = '<div class="exam-compare">' + EXAM_SUBJECTS.map(function (s) {
    var sum = examSubjectSummary(s.id, today);
    var logs = (state.examLogs || []).filter(function (l) { return l.subject === s.id; });
    var mins = logs.reduce(function (n, x) { return n + (x.minutes || 0); }, 0);
    return '<a class="exam-cmp-card' + (s.id === current.id ? ' on' : '') + '" href="#/exam?subject=' + esc(s.id) + '" style="--subject:' + esc(s.color) + '">' +
      '<div class="exam-cmp-top"><span class="exam-cmp-name"><i class="exam-cmp-dot"></i>' + esc(s.name) + '</span><span class="exam-cmp-pct">' + sum.pct + '%</span></div>' +
      '<div class="pill-bar"><i style="width:' + sum.pct + '%"></i></div>' +
      '<div class="exam-cmp-meta"><span>' + sum.done + '/' + sum.total + ' 节</span><span>' + mins + ' 分钟</span></div>' +
    '</a>';
  }).join('') + '</div>';
  box.innerHTML = `<div class="page-head">
    <div><h1>考研 · ${title}</h1><div class="sub">${esc(intro)}</div></div>
    <a class="btn" href="#/courses">查看课程库</a>
  </div>
  ${compareHtml}
  <div class="exam-head" style="--subject:${esc(current.color)}">
    <div class="exam-head-main">
      <i class="exam-badge" aria-hidden="true">${esc(current.symbol)}</i>
      <div><h2>${title}复习</h2><div class="exam-topics">${esc(tagline)}</div></div>
    </div>
    <div class="head-actions">
      ${state.courses.length ? `<button class="btn" data-act="exam-link" data-subject="${current.id}">${active.length || past.length ? '管理关联' : '关联已有课程'}</button>` : ''}
      <button class="btn primary" data-act="add-course" data-subject="${current.id}">+ 新建课程或计划</button>
    </div>
    <div class="exam-picker-meta">
      <span class="exam-picker-pct">${cur.pct}%</span>
      <span class="pill-bar"><i style="width:${cur.pct}%"></i></span>
      <span class="exam-picker-num">${cur.done} / ${cur.total} 节</span>
      <span class="exam-picker-num">今日 ${cur.studied} 节</span>
    </div>
  </div>
  ${examDashboard(current)}
  ${routeHtml}
  <section class="exam-mine">
    <div class="exam-block-head"><div><h2>我的课程</h2>
      <span class="hint">${active.length} 门在学${past.length ? ' · ' + past.length + ' 门已学完' : ''}</span></div></div>
    <div class="course-list" id="examCourseList">
      ${active.length ? courseListHtml(active, '', false) : `<div class="card exam-empty">
        <span class="exam-empty-symbol" style="--subject:${current.color}" aria-hidden="true">${esc(current.symbol)}</span>
        <h3>${past.length ? '当前没有在学课程' : '还没有开始' + title + '复习'}</h3>
        <p>从上方学习路线点「加入我的课程」，或点右上角「新建课程或计划」按自己的节奏安排。</p>
      </div>`}
      ${past.length ? `<details class="exam-history" ${historyOpen ? 'open' : ''}><summary>已学完 · ${past.length} 门</summary>
        <div class="course-list">${courseListHtml(past, '', true)}</div></details>` : ''}
    </div>
  </section>`;
}

function courseListHtml(list, q, isHistory) {
  if (!list.length) {
    if (isHistory) {
      return '<div class="empty"><span class="big">' + icon('flag') + '</span>还没有历史课程。<br>在课程卡片右侧「⋯」里点「标记为已学完」，学完的课程就会归档到这里。</div>';
    }
    return '<div class="empty"><span class="big">' + icon('book') + '</span>' +
      (q ? '没有匹配「' + esc(q) + '」的课程' : '还没有课程。<br>点击右上角「+ 添加课程」，把 B 站课程链接粘进来即可') +
      '</div>';
  }
  return list.map(function (c) { return courseHtml(c, q); }).join('');
}

function masteryBadge(e) {
  var m = MASTERY_MAP[e.mastery];
  if (!m) return '';
  return '<span class="ms ms-' + m.cls + '" title="' + m.label + '：' + m.desc + '">' +
    '<i>' + m.icon + '</i>' + m.short + '</span>';
}

function notePanelHtml(_c, _ch, e) {
  var m = MASTERY_MAP[e.mastery] || null;
  var opts = MASTERY.map(function (x) {
    return '<button class="mopt ' + (e.mastery === x.v ? 'on' : '') + ' ms-' + x.cls + '" ' +
      'data-act="set-mastery" data-id="' + esc(e.id) + '" data-m="' + x.v + '" title="' + x.desc + '">' +
      '<i>' + x.icon + '</i>' + x.label +
      '</button>';
  }).join('');
  return '<div class="ep-note">' + episodeLinks(e)+(e.note?'<div class="md">'+renderMarkdown(e.note,e.url||_c.url)+'</div>':'')+
    '<div class="mopts">' + opts +
      '<button class="mopt clear" data-act="set-mastery" data-id="' + esc(e.id) + '" data-m="" title="清除标记">清除</button>' +
    '</div>' +
    '<div class="note-edit">' +
      '<textarea class="ep-note-input" data-id="' + esc(e.id) + '" rows="2" ' +
        'placeholder="这一节听懂了什么？哪里卡住了？值得记下的点…">' + esc(ui.noteDrafts[e.id] ?? e.note ?? '') + '</textarea>' +
      '<div class="note-actions">' +
        '<span class="note-hint">' + (m ? '已标记：' + m.label : '可先勾选状态，再补充笔记') + '</span>' +
        '<button class="btn sm ' + (e.done ? '' : 'primary') + '" data-act="toggle-ep" data-id="' + esc(e.id) + '">' +
          (e.done ? '取消完成' : '标记完成') + '</button>' +
        '<button class="btn sm" data-act="save-ep-note" data-id="' + esc(e.id) + '">保存笔记</button>' +
        '<button class="btn sm ghost" data-act="toggle-note" data-id="' + esc(e.id) + '">收起</button>' +
      '</div>' +
    '</div>' +
    '</div>';
}

function courseHtml(c, q) {
  var s = courseStats(c);

  var initials = (c.title || '课').trim().slice(0, 1);
  var last = c.lastStudied ? '上次学习 ' + fmtDate(c.lastStudied) : '还没开始';
  var isHis = !!c.archived;
  var localCount = (c.localRes || []).filter(function (id) { var r = findResource(id); return r && ['local','baidu'].includes(r.cat); }).length;

  var eps = c.episodes || [];
  var firstUndoneIdx = isHis ? -1 : eps.findIndex(function (e) { return !e.done; });

  const mode=q?'all':courseModes.get(c)||'all';
  const cutoff=firstUndoneIdx<0?eps.length-1:firstUndoneIdx-1;
  const foldable=(e,i)=>i>0&&i<cutoff&&e.done&&!e.note&&!ui.openNotes[e.id]&&!['review','fuzzy','focus'].includes(e.mastery);
  const foldCount=eps.length>=20&&cutoff>=9?eps.filter(foldable).length:0;
  const folded=foldCount>0&&!q&&!isHis&&!ui.showAllDone[c.id];
  var epsHtml = eps.map(function (e, i) {
    var idx = i + 1;
    var dateTag = e.done && e.doneAt ? '<span class="ep-d">' + fmtDate(e.doneAt) + '</span>' : '';
    var openNote = !!ui.openNotes[e.id];
    var just = ui.justDone === e.id ? ' just-done' : '';
    var isNext = i === firstUndoneIdx ? ' is-next' : '';
    var noteIcon = e.note ? '<span class="ep-hasnote" title="有笔记">✎</span>' : '';
    return '<div class="ep-wrap'+(foldable(e,i)?' ep-old':'')+(e.done?' ep-complete':'')+(e.note?' ep-noted':'')+(['fuzzy','review'].includes(e.mastery)?' ep-review':'')+' ' + (openNote ? ' open' : '') + '">' +
      '<div class="ep ' + (e.done ? 'done' : '') + just + isNext + '">' +
        '<label class="chk-wrap">' +
        '<input type="checkbox" class="chk" data-act="toggle-ep" data-id="' + esc(e.id) + '"' + (e.done ? ' checked' : '') +
          ' aria-label="已完成课时 ' + esc(e.title) + '" title="' + (e.done ? '点击取消完成' : '标记为已完成') + '">' +
        '</label>' +
        '<span class="ep-n">' + String(idx).padStart(2, '0') + '</span>' +
        (e.baiduPath?'<a class="btn sm" target="_blank" rel="noopener" href="'+esc(diskUrl(e.baiduPath.slice(0,e.baiduPath.lastIndexOf('/'))))+'">打开网盘</a>':'')+
        '<span class="ep-t" data-act="toggle-note" data-id="' + esc(e.id) + '" title="' + esc(e.title) + ' · 点击查看/添加笔记与标记">' + esc(e.title) + '</span>' +
        (isNext&&!isHis?'<button class="btn sm blue" data-ep-timer="'+esc(e.id)+'">专注本节</button>':'') +
        masteryBadge(e) + noteIcon + dateTag +
        '<span class="ep-a">' +
          (e.url ? '<button class="icon-btn" data-act="ep-open" data-id="' + esc(e.id) + '" title="打开这个视频">↗</button>' : '') +
          '<button class="icon-btn" data-act="toggle-note" data-id="' + esc(e.id) + '" title="笔记与掌握程度">✎</button>' +
          '<button class="icon-btn" data-act="ep-edit" data-id="' + esc(e.id) + '" title="编辑课时">⚙</button>' +
          '<button class="icon-btn" data-act="ep-del" data-id="' + esc(e.id) + '" title="删除课时">✕</button>' +
        '</span>' +
      '</div>' +
      (openNote ? notePanelHtml(c, null, e) : '') +
      '</div>';
  }).join('') || '<div class="help" style="padding:10px 8px">还没有课时，点上面「从 B 站链接导入」或「批量粘贴目录」添加。</div>';

  var toolsHtml = isHis ? '' :
    '<div class="chapter-tools">' +
      (eps.length?'<div class="ep-controls">'+
      '<button class="btn sm blue" data-ep-mode="next" '+(firstUndoneIdx<0?'disabled':'')+'>定位下一节</button>'+
      [['all','全部'],['pending','未完成'],['notes','有笔记'],['review','需复习']].map(([v,l])=>'<button class="btn sm ghost" data-ep-mode="'+v+'" aria-pressed="'+(mode===v)+'">'+l+'</button>').join('')+
      (foldCount&&!q?'<button class="btn sm ghost" data-ep-mode="fold" data-count="'+foldCount+'">'+(folded?'已折叠 '+foldCount+' 节已完成 · 展开':'折叠已完成')+'</button>':'')+'</div>':'') +
      diskButtons(c)+(c.baiduDir?'<button class="btn sm" data-disk="sync" data-cid="'+esc(c.id)+'">同步网盘新增</button>':'')+
      '<details class="action-menu"><summary class="btn sm">导入课时 ▾</summary><div>'+
      '<button class="btn sm" data-disk="course" data-cid="'+esc(c.id)+'">从百度网盘导入目录</button>'+
      '<button class="btn sm ghost" data-act="import-bili" data-cid="' + esc(c.id) + '">从 B 站链接导入</button>' +
      '<button class="btn sm ghost" data-act="batch-ep" data-cid="' + esc(c.id) + '">批量粘贴目录</button></div></details>' +
      (eps.length > 6 ? '<span class="hint" style="margin-left:auto;font-size:12px;color:var(--dim)">共 ' + eps.length + ' 节 · 列表内部可滚动</span>' : '') +
    '</div>';

  var subject = examSubject(c.examSubject);
  var headerTags =
    (subject ? '<span class="tag blue">考研 · ' + subject.name + '</span>' : '') +
    '<span class="tag ' + (c.platform === 'bilibili' ? 'blue' : '') + '">' + esc(PLATFORM_TAGS[c.platform] || '其他') + '</span>' +
    (isHis ? '<span class="tag gold">已学完' + (c.completedAt ? ' · ' + fmtDate(c.completedAt) : '') + '</span>' : '') +
    (s.total > 0 && s.done === s.total ? '<span class="tag ok">100%</span>' : '') +
    (!isHis && s.done === 0 && s.total > 0 ? '<span class="tag">未开始</span>' : '');

  return '<div class="course ' + (isHis ? 'archived' : '') + '">' +
    '<div class="course-top">' +
      '<div class="c-badge" style="background:' + esc(c.color) + '">' + esc(initials) + '</div>' +
      '<div class="c-main">' +
        '<div class="c-title-row"><span class="c-title">' + esc(c.title) + '</span>' + headerTags + '</div>' + durationLabel(eps) +
        '<div class="c-meta">' +
          '<span>' + eps.length + ' 节</span><span class="sep">|</span>' +
          '<span>' + last + '</span>' +
          (c.note ? '<span class="sep">|</span><span>' + esc(c.note) + '</span>' : '') +
          (c.url ? '<span class="sep c-link-sep">|</span><a class="c-link" href="' + esc(c.url) + '" target="_blank" rel="noopener">↗ 打开课程</a>' : '') +
        '</div>' +
        '<div class="c-progress">' +
          '<div class="pill-bar"><i style="width:' + s.pct + '%;background:' + esc(c.color) + '"></i></div>' +
          '<span class="pc">' + s.done + ' / ' + s.total + ' · ' + s.pct + '%</span>' +
        '</div>' +
      '</div>' +
      '<div class="c-head-right">' +
        '<div class="c-acts">' +
          (localCount === 1 ? '<button class="btn sm ghost" data-act="manage-local" data-cid="' + esc(c.id) + '">管理关联</button>' : '') +
          (isHis
            ? '<button class="btn sm" data-act="course-restore" data-cid="' + esc(c.id) + '">恢复在学</button>' +
              materials(c,localCount)+
              '<button class="btn sm ghost" data-act="course-more" data-cid="' + esc(c.id) + '">⋯</button>'
            : '<button class="btn sm" data-act="ep-add" data-cid="' + esc(c.id) + '">+ 课时</button>' +
              '<button class="btn sm" data-act="course-edit" data-cid="' + esc(c.id) + '">编辑</button>' +
              materials(c,localCount)+
              '<button class="btn sm ghost" data-act="course-done" data-cid="' + esc(c.id) + '" title="学完这门课后归档到历史学习">标记已学完</button>' +
              (c.url ? '<a class="btn sm blue" href="' + esc(c.url) + '" target="_blank" rel="noopener">打开课程</a>' : '') +
              '<button class="btn sm ghost" data-act="course-more" data-cid="' + esc(c.id) + '">⋯</button>') +
        '</div>' +
      '</div>' +
    '</div>' +
    '<div class="chapters">' + toolsHtml +
      '<div data-mode="'+(isHis?'all':mode)+'" data-fold="'+folded+'" class="ep-list' + (eps.length > 6 ? ' scrollable' : '') + '" data-cid="' + esc(c.id) + '">' + epsHtml + '</div>' +
    '</div>' +
    '</div>';
}

function refreshCourseList() {
  renderSide();
  var q = ui.courseQuery.trim();
  var isHistory = ui.courseTab === 'history';
  var list = (isHistory ? historyCourses() : activeCourses()).filter(function (c) { return courseMatches(c, q); });
  var exam = ui.view === 'exam';
  var box = $(exam ? '#examCourseList' : '#courseList');
  if (box) {
    // 重绘前记住每门课课时列表的滚动位置，勾选后不要跳回顶部
    var scrolls = {};
    Array.prototype.forEach.call(box.querySelectorAll('.ep-list'), function (el) {
      scrolls[el.getAttribute('data-cid')] = el.scrollTop;
    });
    if (exam) {
      renderExam();
      box = $('#examCourseList');
    } else {
      box.innerHTML = courseListHtml(list, q, isHistory);
    }
    Array.prototype.forEach.call(box.querySelectorAll('.ep-list'), function (el) {
      var top = scrolls[el.getAttribute('data-cid')];
      if (top) el.scrollTop = top;
    });
  }
  draftHints();
  if (exam) return;
  var tabs = $$('.ctab');
  if (tabs.length) {
    tabs[0].classList.toggle('on', !isHistory);
    tabs[1].classList.toggle('on', isHistory);
    tabs[0].querySelector('.ctab-n').textContent = activeCourses().length;
    tabs[1].querySelector('.ctab-n').textContent = historyCourses().length;
  }
}
export {
  courseMatches, renderCourses, renderExam, examSubjectSummary, courseListHtml, masteryBadge,
  notePanelHtml, courseHtml, refreshCourseList
};

const courseModes=new WeakMap();
document.addEventListener('click',event=>{
  const btn=event.target.closest('[data-ep-mode]');
  if(!btn)return;
  const container=btn.closest('.chapters'),list=container.querySelector('.ep-list');
  const course=state.courses.find(c=>c.id===list.dataset.cid);
  if(!course)return;
  const op=btn.dataset.epMode;
  if(op==='fold'){
    const expand=list.dataset.fold==='true';
    ui.showAllDone[course.id]=expand;
    list.dataset.fold=String(!expand);
    btn.textContent=expand?'折叠已完成':'已折叠 '+btn.dataset.count+' 节已完成 · 展开';
  }
  const mode=['next','fold'].includes(op)?'all':op;
  courseModes.set(course,mode);
  list.dataset.mode=mode;
  for(const b of container.querySelectorAll('[data-ep-mode][aria-pressed]'))b.setAttribute('aria-pressed',String(b.dataset.epMode===mode));
  if(op==='next'){
    const row=list.querySelector('.is-next');
    const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
    row?.scrollIntoView({block:'center',behavior:reduced?'instant':'smooth'});
    if(!reduced)row?.animate([{backgroundColor:'var(--blue)'},{backgroundColor:'transparent'}],900);
  }else list.scrollTop=0;
});

function materials(c,count){
  const id=esc(c.id);
  return '<details class="action-menu"><summary class="btn sm">课程资料</summary><div>'+
    '<button class="btn sm" data-act="course-local" data-cid="'+id+'">本地资料'+(count?' '+count:'')+'</button>'+
    '<button class="btn sm" data-disk="mount" data-cid="'+id+'">关联网盘资料</button></div></details>';
}
