/* =========================================================
 * 侧边栏：拖动调宽、收起/展开、状态持久化
 * 由 legacy/split.mjs 从原 app.js 按行切分而来，函数体未改写
 * =======================================================*/
import { $, esc } from '../core/util.js';
import { EXAM_SUBJECTS } from '../core/config.js';

/* ---------------- 侧边栏：宽度拖拽 / 收起 ---------------- */
var SIDE_KEY = 'study-tracker/sidebar';
var NAV_GROUPS_KEY = 'study-tracker/nav-groups';
var SIDE_DEFAULT = 232;
var sideW = SIDE_DEFAULT;
var sideCollapsed = false;
var examCollapsed = false;

/* 考研子菜单：四科从 EXAM_SUBJECTS 生成，配色与页面一致 */
function renderExamNav() {
  var box = $('#examSub');
  if (!box) return;
  box.innerHTML = EXAM_SUBJECTS.map(function (s) {
    return '<a href="#/exam?subject=' + encodeURIComponent(s.id) + '" data-nav="exam" data-subject="' + esc(s.id) + '"' +
      ' title="考研 · ' + esc(s.name) + '" style="--subject:' + esc(s.color) + '">' +
      '<span class="sub-dot" aria-hidden="true"></span>' +
      '<span class="nav-long">' + esc(s.name) + '</span><span class="nav-short">' + esc(s.name) + '</span>' +
      '<span class="sub-pct" data-pct="' + esc(s.id) + '"></span></a>';
  }).join('');
}

function applyExamNav() {
  var g = $('#examNav');
  if (!g) return;
  g.classList.toggle('collapsed', examCollapsed);
  var b = $('.nav-parent', g);
  if (b) b.setAttribute('aria-expanded', examCollapsed ? 'false' : 'true');
}

function expandExamNav() {
  if (!examCollapsed) return;
  examCollapsed = false;
  applyExamNav();
  saveSidebar();
}

function toggleExamNav() {
  // 侧栏收起成窄条时没有空间列子项，点击直接进入考研页（保留当前科目）
  if (sideCollapsed && window.innerWidth > 820) {
    var id = EXAM_SUBJECTS[0].id;
    try {
      var cur = new URLSearchParams(location.hash.split('?')[1] || '').get('subject');
      if (EXAM_SUBJECTS.some(function (s) { return s.id === cur; })) id = cur;
    } catch (_e) { /* 忽略 */ }
    location.hash = '#/exam?subject=' + id;
    return;
  }
  examCollapsed = !examCollapsed;
  applyExamNav();
  saveSidebar();
}

function readNavGroups(){try{return JSON.parse(localStorage.getItem(NAV_GROUPS_KEY)||'{}');}catch{return {};}}
function applyNavGroups(state){
  document.querySelectorAll('.nav-sec').forEach(function(sec){
    var key=sec.getAttribute('data-nav-sec');var open=state[key]!==false;
    sec.classList.toggle('collapsed',!open);
    var b=sec.querySelector('.nav-sec-toggle');if(b)b.setAttribute('aria-expanded',open?'true':'false');
  });
}
function openNavGroupFor(view){
  var link=document.querySelector('.nav-sec a[data-nav="'+view+'"]');
  if(!link)return;
  var sec=link.closest('.nav-sec');if(!sec)return;
  var st=readNavGroups();st[sec.getAttribute('data-nav-sec')]=true;
  try{localStorage.setItem(NAV_GROUPS_KEY,JSON.stringify(st));}catch(_e){}
  applyNavGroups(st);
}
function toggleNavGroup(btn){
  var sec=btn.closest('.nav-sec');if(!sec)return;
  var st=readNavGroups();var key=sec.getAttribute('data-nav-sec');
  st[key]=sec.classList.contains('collapsed');
  try{localStorage.setItem(NAV_GROUPS_KEY,JSON.stringify(st));}catch(_e){}
  applyNavGroups(st);
}
function loadSidebar() {
  renderExamNav();
  applyNavGroups(readNavGroups());
  try {
    var s = JSON.parse(localStorage.getItem(SIDE_KEY) || '{}');
    sideW = Math.max(200, Math.min(320, Number(s.w) || SIDE_DEFAULT));
    sideCollapsed = !!s.c;
    examCollapsed = !!s.ec;
  } catch (_e) {
    sideW = SIDE_DEFAULT;
    sideCollapsed = false;
    examCollapsed = false;
  }
  applySidebar();
  applyExamNav();
}

document.addEventListener('click',function(e){
  var b=e.target.closest?.('[data-act="nav-sec-toggle"]');
  if(b){e.preventDefault();toggleNavGroup(b);}
});
function effectiveWidth() {
  return Math.min(sideW, Math.max(200, window.innerWidth - 620));
}
function applySidebar() {
  var root = document.documentElement;
  root.style.setProperty('--sidebar-w', (sideCollapsed ? 68 : effectiveWidth()) + 'px');
  root.classList.toggle('side-collapsed', sideCollapsed);
}

function saveSidebar() {
  try {
    localStorage.setItem(SIDE_KEY, JSON.stringify({ w: sideW, c: sideCollapsed, ec: examCollapsed }));
  } catch (_e) { /* 忽略 */ }
}

function initSidebarResize() {
  window.addEventListener('resize', applySidebar);
  const nav = document.querySelector('#sidebar .nav');
  const tip = document.createElement('div');
  tip.className = 'nav-tooltip';
  tip.hidden = true;
  document.body.append(tip);
  function hideTip() { tip.hidden = true; }
  function showTip(event) {
    const link = event.target.closest('[title]');
    if (!sideCollapsed || !link || !nav.contains(link)) return hideTip();
    const rect = link.getBoundingClientRect();
    tip.textContent = link.title;
    tip.style.top = Math.max(20, Math.min(innerHeight - 20, rect.top + rect.height / 2)) + 'px';
    tip.hidden = false;
  }
  nav.addEventListener('mouseover', showTip);
  nav.addEventListener('mousemove', showTip);
  nav.addEventListener('scroll', () => {
    const target = nav.querySelector('a:focus-visible,button:focus-visible') || nav.querySelector('a:hover,button:hover');
    if (target) showTip({target});
    else hideTip();
  });
  nav.addEventListener('focusin', showTip);
  for (const type of ['mouseout', 'focusout', 'click']) nav.addEventListener(type, hideTip);
  window.addEventListener('resize', hideTip);
  var rz = $('#sideResizer');
  if (!rz) return;
  var startX = 0, startW = 0, dragging = false;
  rz.addEventListener('pointerdown', function (e) {
    if (sideCollapsed) return;
    dragging = true;
    startX = e.clientX;
    startW = effectiveWidth();
    document.body.classList.add('resizing');
    try { rz.setPointerCapture(e.pointerId); } catch (_err) { /* 忽略 */ }
    e.preventDefault();
  });
  rz.addEventListener('pointermove', function (e) {
    if (!dragging) return;
    sideW = Math.max(200, Math.min(320, startW + e.clientX - startX));
    applySidebar();
  });
  function endDrag() {
    if (!dragging) return;
    dragging = false;
    document.body.classList.remove('resizing');
    saveSidebar();
  }
  rz.addEventListener('pointerup', endDrag);
  rz.addEventListener('pointercancel', endDrag);
  window.addEventListener('pointerup', endDrag);
  rz.addEventListener('dblclick', function () {
    sideW = SIDE_DEFAULT;
    applySidebar();
    saveSidebar();
  });
}

function toggleSidebar() {
  sideCollapsed = !sideCollapsed;
  applySidebar();
  saveSidebar();
}

export {
  loadSidebar, applySidebar, saveSidebar, initSidebarResize,
  toggleSidebar, toggleExamNav, expandExamNav, renderExamNav,
  openNavGroupFor, applyNavGroups, readNavGroups
};
