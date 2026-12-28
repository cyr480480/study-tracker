/* =========================================================
 * 考研学习路线 → 我的课程：把内置目录一键建成可打卡的课程
 * 课程用 preset 字段记住来源目录，重复点击不会重复创建。
 * =======================================================*/
import { examSubject } from '../core/config.js';
import { findExamTrack } from '../core/exam-tracks.js';
import { uid, nowMs, toast } from '../core/util.js';
import { state, save } from '../core/store.js';
import { normalizeEpisodes } from './episodes.js';

function examPresetCourse(trackId) {
  return state.courses.filter(function (c) { return c.preset === trackId; })[0] || null;
}

function addExamPlan(trackId) {
  var hit = findExamTrack(trackId);
  if (!hit) { toast('没有找到这份学习路线', 'err'); return null; }
  var track = hit.track;
  var subject = examSubject(hit.subject);
  var exists = examPresetCourse(track.id);
  if (exists) {
    toast(exists.archived ? '这门课已学完，可在历史学习中恢复' : '已经加入过这门课了');
    return exists;
  }
  var course = {
    id: uid('c'),
    title: track.title,
    platform: 'other',
    url: '',
    note: track.desc || '',
    color: subject ? subject.color : '#4f8ff7',
    createdAt: nowMs(),
    lastStudied: '',
    archived: false,
    completedAt: '',
    localRes: [],
    examSubject: hit.subject,
    preset: track.id,
    episodes: normalizeEpisodes(track.episodes.map(function (title) { return { title: title }; }), [])
  };
  state.courses.push(course);
  if (!save()) return null;
  toast('已加入「' + track.title + '」，可在下方逐节打卡', 'ok');
  return course;
}

export {
  examPresetCourse, addExamPlan
};
