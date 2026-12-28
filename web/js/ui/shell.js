/* =========================================================
 * 外壳：hash 路由、顶部栏标题与日期同步、整页渲染分发
 * =======================================================*/
import { $, $$, todayStr, fmtDate, weekdayCn } from '../core/util.js';
import { ui } from '../core/store.js';
import { EXAM_SUBJECTS, examSubject } from '../core/config.js';
import { expandExamNav, openNavGroupFor } from './sidebar.js';
import { renderSide } from './side-summary.js';
import { restoreDrafts } from '../features/drafts.js';
import { renderToday } from '../views/today.js';
import { renderAnki } from '../views/anki.js';
import { renderHealth } from '../views/health.js';
import { renderCourses, renderExam } from '../views/courses.js';
import { renderAlgo } from '../views/algo.js';
import { renderRecords } from '../views/records.js';
import { renderLibrary } from '../views/library.js';
import { renderWeRead } from '../views/weread.js';
import { renderSettings } from '../views/settings.js';
import { renderObsidian } from '../features/obsidian/view.js';
import { renderPlan } from '../views/plan.js';
import { renderMistakes } from '../views/mistakes.js';
import { renderAnalytics } from '../views/analytics.js';
import { renderAnnual } from '../views/annual.js';

var VIEW_TITLES = {
  today: '今日学习',
  plan: '学习计划',
  courses: '课程库',
  exam: '考研',
  algo: '算法刷题',
  mistakes: '错题中心',
  anki: 'Anki 学习',
  weread: '微信读书',
  library: '资源库',
  obsidian: 'Obsidian 同步',
  records: '学习记录',
  analytics: '学习分析',
  health: '健康',
  annual: '年度报告',
  settings: '设置与数据'
};

function currentExamSubject() {
  var id = '';
  try { id = new URLSearchParams(location.hash.split('?')[1] || '').get('subject'); } catch (_e) { id = ''; }
  return EXAM_SUBJECTS.some(function (s) { return s.id === id; }) ? id : EXAM_SUBJECTS[0].id;
}

function updateTopbar(view, examId) {
  var titleEl = $('#topPageTitle');
  if (titleEl) {
    if (view === 'exam') {
      var sub = examSubject(examId);
      titleEl.textContent = '考研 · ' + (sub ? sub.name : '高数');
    } else {
      titleEl.textContent = VIEW_TITLES[view] || '学习打卡';
    }
  }
  var dateEl = $('#topDate');
  if (dateEl) {
    var t = todayStr();
    dateEl.textContent = fmtDate(t) + ' 周' + weekdayCn(t);
  }
}

function render() {
  restoreDrafts();
  var view = viewFromHash();
  var prevView = ui.view;
  ui.view = view;
  document.querySelectorAll('.mobile-bar a').forEach(function (a) {
    if (a.hash === '#/' + view) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  if (view === 'exam' && prevView !== 'exam') expandExamNav();
  openNavGroupFor(view);
  $$('.view').forEach(function (v) { v.classList.toggle('on', v.id === 'view-' + view); });
  var examId = view === 'exam' ? currentExamSubject() : '';
  $$('#nav a').forEach(function (a) {
    if (a.getAttribute('data-nav') === 'exam') {
      a.classList.toggle('on', view === 'exam' && a.getAttribute('data-subject') === examId);
    } else {
      a.classList.toggle('on', a.getAttribute('data-nav') === view);
    }
  });
  var parent = $('#examNav .nav-parent');
  if (parent) parent.classList.toggle('on', view === 'exam');
  updateTopbar(view, examId);

  if (view === 'today') renderToday();
  else if (view === 'courses') renderCourses();
  else if (view === 'exam') renderExam();
  else if (view === 'algo') renderAlgo();
  else if (view === 'records') renderRecords();
  else if (view === 'anki') renderAnki();
  else if (view === 'health') renderHealth();
  else if (view === 'library') renderLibrary();
  else if (view === 'weread') renderWeRead();
  else if (view === 'obsidian') renderObsidian();
  else if (view === 'plan') renderPlan();
  else if (view === 'mistakes') renderMistakes();
  else if (view === 'analytics') renderAnalytics();
  else if (view === 'annual') renderAnnual();
  else renderSettings();

  renderSide();
}

function viewFromHash() {
  var h = (location.hash || '').replace(/^#\/?/, '').split('?')[0];
  return ['today', 'anki', 'health', 'courses', 'exam', 'algo', 'records', 'library', 'weread', 'obsidian', 'settings', 'plan', 'mistakes', 'analytics', 'annual'].indexOf(h) >= 0 ? h : 'today';
}
export {
  render, viewFromHash, currentExamSubject
};
