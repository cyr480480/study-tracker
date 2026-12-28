/* =========================================================
 * 课时级操作：勾选完成、笔记与掌握程度、每日时长记录、课时列表规范化
 * 由 legacy/split.mjs 从原 app.js 按行切分而来，函数体未改写
 * =======================================================*/
import { MASTERY_MAP } from '../core/config.js';
import { $$, toast, hhmm, todayStr, uid, isUrl } from '../core/util.js';
import { state, save, ui, dayRec } from '../core/store.js';
import { findEpisode, dayHasContent } from '../core/stats.js';
import { refreshCourseList } from '../views/courses.js';

function setMastery(epId, m) {
  var hit = findEpisode(epId);
  if (!hit) return;
  hit.ep.mastery = MASTERY_MAP[m] ? m : '';
  hit.ep.updatedAt = Date.now();
  if (!save()) return false;
  var label = MASTERY_MAP[hit.ep.mastery];
  toast(label ? '已标记：' + label.label : '已清除标记', label ? 'ok' : '');
  refreshCourseList();
}

function saveEpisodeNote(epId) {
  var hit = findEpisode(epId);
  if (!hit) return;
  var box = $$('.view.on .ep-note-input').filter(function (t) { return t.getAttribute('data-id') === epId; })[0];
  hit.ep.note = box ? box.value.trim() : '';
  hit.ep.updatedAt = Date.now();
  if (!save()) return false;
  delete ui.noteDrafts[epId];
  toast(hit.ep.note ? '笔记已保存' : '已清空笔记', 'ok');
  refreshCourseList();
}

function toggleEpisodeNote(epId) {
  ui.openNotes[epId] = !ui.openNotes[epId];
  refreshCourseList();
}

/* ---------------- 业务操作 ---------------- */
function toggleEpisode(epId) {
  var hit = findEpisode(epId);
  if (!hit) return false;
  var c = hit.course, e = hit.ep;
  var today = todayStr();
  e.done = !e.done;

  if (e.done) {
    e.doneAt = today;
    e.time = hhmm();
    c.lastStudied = today;
    var d = dayRec(today, true);
    var exists = d.episodes.some(function (x) { return x.ep === e.id; });
    if (!exists) d.episodes.push({ ep: e.id, course: c.title, title: e.title, t: e.time });
  } else {
    var had = e.doneAt;
    e.doneAt = '';
    e.time = '';
    if (had && state.days[had]) {
      state.days[had].episodes = state.days[had].episodes.filter(function (x) { return x.ep !== e.id; });
      if (!dayHasContent(had)) delete state.days[had];
    }
  }
  if (!save()) return false;
  toast(e.done ? '已完成：' + e.title + ' 🎉' : '已取消完成：' + e.title, e.done ? 'ok' : '');
  return true;
}

function logStudy(date, minutes, note) {
  var d = dayRec(date, true);
  if (minutes !== undefined) d.minutes = Math.min(1440, Math.max(0, Number(minutes) || 0));
  if (note !== undefined) d.note = String(note);
  if (!dayHasContent(date)) delete state.days[date];
  return save();
}

function normalizeEpisodes(episodes, oldEpisodes) {
  var byId = new Map(), byTitle = new Map(), used = new Set();
  var reserved = new Set(episodes.map(function (x) { return x.id; }).filter(Boolean));
  (oldEpisodes || []).forEach(function (o) {
    byId.set(o.id, o);
    if (reserved.has(o.id)) return;
    var key = o.title.trim();
    if (!byTitle.has(key)) byTitle.set(key, []);
    byTitle.get(key).push(o);
  });
  return episodes.map(function (x, i) {
    var title = String(x.title || '').trim() || ('第 ' + (i + 1) + ' 节');
    var old = !used.has(x.id) && byId.get(x.id);
    if (!old && !x.id) old = (byTitle.get(title) || []).shift();
    var id = (old && old.id) || x.id;
    if (!id || used.has(id)) id = uid('e');
    used.add(id);
    var url = x.url || (old && old.url) || '';
    return Object.assign({
      done: false, doneAt: '', time: '', note: '', mastery: '', updatedAt: 0
    }, x, old || {}, { id: id, title: title, url: isUrl(url) ? url : '' });
  });
}

function parseEpText(text) {
  if (!text) return [];
  return text.split(/\r?\n/).map(function (line) {
    var s = line.replace(/\s+/g, ' ').trim();
    s = s.replace(/^(\d{1,3}[\.、:：\)]\s*|\d{1,3}\s+)/, '');
    return { title: s, url: '' };
  }).filter(function (x) { return x.title; });
}
export {
  setMastery, saveEpisodeNote, toggleEpisodeNote, toggleEpisode,
  logStudy, normalizeEpisodes, parseEpText
};
