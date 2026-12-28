/* =========================================================
 * 派生数据：课程/全局统计、在学与归档、连续天数、查找
 * 由 legacy/split.mjs 从原 app.js 按行切分而来，函数体未改写
 * =======================================================*/
import { state } from './store.js';
import { todayStr, shiftDay } from './util.js';

/* ---------------- 统计 ---------------- */
function courseStats(c) {
  var eps = c.episodes || [];
  var done = 0;
  eps.forEach(function (e) { if (e.done) done++; });
  return { total: eps.length, done: done, pct: eps.length ? Math.round(done / eps.length * 100) : 0 };
}

function globalStats() {
  var total = 0, done = 0, coursesDone = 0;
  state.courses.forEach(function (c) {
    if (c.archived) return;
    var st = courseStats(c);
    total += st.total;
    done += st.done;
    if (st.total > 0 && st.done === st.total) coursesDone++;
  });
  return { total: total, done: done, pct: total ? Math.round(done / total * 100) : 0, courses: activeCourses().length, coursesDone: coursesDone };
}

function activeCourses() {
  return state.courses.filter(function (c) { return !c.archived; });
}

function historyCourses() {
  return state.courses.filter(function (c) { return c.archived; })
    .sort(function (a, b) { return String(b.completedAt || '').localeCompare(String(a.completedAt || '')); });
}

function archiveCourse(c) {
  c.archived = true;
  c.completedAt = todayStr();
  // 历史课程默认视为全部学完：未勾选的补齐，保证进度条 100%
  (c.episodes || []).forEach(function (e) {
    if (!e.done) {
      e.done = true;
      e.doneAt = c.completedAt;
      e.time = '';
    }
  });
  if (!c.lastStudied || c.lastStudied < c.completedAt) c.lastStudied = c.completedAt;
  return courseStats(c);
}

function unarchiveCourse(c) {
  c.archived = false;
  c.completedAt = '';
}

function dayActive(date) {
  var d = state.days[date];
  if (!d) return false;
  return d.minutes > 0 || (d.episodes && d.episodes.length > 0) || (d.problems && d.problems.length > 0);
}

function dayHasContent(date) {
  var d = state.days[date];
  return !!(d && (dayActive(date) || d.note));
}

function streak() {
  var n = 0, cur = todayStr();
  if (!dayActive(cur)) cur = shiftDay(cur, -1);
  while (dayActive(cur)) { n++; cur = shiftDay(cur, -1); }
  return n;
}

function longestStreak() {
  var keys = Object.keys(state.days).filter(dayActive).sort();
  var best = 0, run = 0, prev = '';
  keys.forEach(function (k) {
    run = (prev && shiftDay(prev, 1) === k) ? run + 1 : 1;
    if (run > best) best = run;
    prev = k;
  });
  return best;
}

function totalMinutes() {
  return Object.values(state.archivedYears||{}).reduce((n,s)=>n+s.minutes,0)+Object.keys(state.days).reduce(function (s, k) { return s + (state.days[k].minutes || 0); }, 0);
}

function totalStudyDays() {
  return Object.values(state.archivedYears||{}).reduce((n,s)=>n+s.activeDays,0)+Object.keys(state.days).filter(dayActive).length;
}

function todayDoneList() {
  var d = state.days[todayStr()];
  return d && d.episodes ? d.episodes.slice().reverse() : [];
}

function findEpisode(epId) {
  for (var i = 0; i < state.courses.length; i++) {
    var c = state.courses[i];
    var eps = c.episodes || [];
    for (var k = 0; k < eps.length; k++) {
      if (eps[k].id === epId) return { course: c, ep: eps[k] };
    }
  }
  return null;
}

function findCourse(id) {
  for (var i = 0; i < state.courses.length; i++) if (state.courses[i].id === id) return state.courses[i];
  return null;
}
export {
  courseStats, globalStats, activeCourses, historyCourses,
  archiveCourse, unarchiveCourse, dayActive, dayHasContent, streak,
  longestStreak, totalMinutes, totalStudyDays, todayDoneList,
  findEpisode, findCourse
};
