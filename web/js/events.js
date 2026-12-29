import {runFullBackup} from './features/backup/index.js';
import {setExamDate} from './core/exam-date.js';
/* =========================================================
 * 全局事件委托：所有 data-act 动作的唯一入口
 * 由 legacy/split.mjs 从原 app.js 按行切分而来，函数体未改写
 * =======================================================*/
import { $, $$, esc, toast, todayStr, copyText } from './core/util.js';
import { state, ui, save, storageStatus, newState } from './core/store.js';
import { findCourse, findEpisode, courseStats, activeCourses, archiveCourse, unarchiveCourse } from './core/stats.js';
import { toggleEpisode, logStudy, setMastery, saveEpisodeNote, toggleEpisodeNote } from './features/episodes.js';
import { readBiliFile, handleBiliAction, handleBiliCheckChange, handleBiliFilterInput, openBiliImport } from './features/bili.js';
import { openLocalFile, handleFolderOpen, idbDel, clearLocalFiles } from './features/local-files.js';
import { findResource, isLocalRes } from './features/library-data.js';
import { exportJson, exportMd, importJson, download } from './features/backup.js';
import { loadDemo } from './features/demo.js';
import { handleObsAction, handleObsChange } from './features/obsidian/actions.js';
import { handleWeReadAction, filterWeRead, filterReadingNotes, filterReadingNotesChapter } from './views/weread/index.js';
import { openAnkiExport } from './features/anki-export.js';
import { renderLibrary, openResourceEditor, handleResourceFormChange } from './views/library.js';
import { stepLesson } from './views/hot-lesson.js';
import { findProblem, renderAlgo, openProblemEditor, algoDocStart, algoDocSave, algoDocCancel, hotDocToggle, hotDocSave, algoSolve, algoSetStatus, algoDelete, algoClearBank, togglePractice, editPracticeNote, hotAdd, hotSolve } from './views/algo/index.js';
import { renderCourses, refreshCourseList } from './views/courses.js';
import { addExamPlan } from './features/exam-plans.js';
import { openCourse, openExamLinks, openCourseMore, openCourseLocal, openEpisodes, openBatch, openDay, askConfirm, closeModal, pickModalColor, runModalOk } from './ui/modal.js';
import { render } from './ui/shell.js';
import { toggleSidebar, toggleExamNav } from './ui/sidebar.js';
import {remember,commitDraft,showDrafts} from './features/drafts.js';
document.getElementById('draftStatus').onclick=showDrafts;
import { setTheme, toggleTheme } from './ui/theme.js';

// 封面未加载或加载失败时保留本地绘制的书封。
document.addEventListener('load', function (ev) {
  if (ev.target.matches?.('.wr-face img')) ev.target.classList.add('loaded');
}, true);

document.addEventListener('click', function (ev) {
  var t = ev.target.closest('[data-act]');
  if (!t) return;
  var act = t.getAttribute('data-act');

  if (act === 'close-modal') { closeModal(); return; }
  if (act === 'copy-code') {
    var codeEl = t.parentElement && t.parentElement.querySelector('code');
    if (codeEl) copyText(codeEl.textContent || '', '代码已复制');
    return;
  }
  if (act === 'export-raw') {
    if (storageStatus.raw !== null) download('学习打卡原始数据-' + todayStr() + '.json', storageStatus.raw, 'application/json');
    return;
  }
  if (storageStatus.failed && ['obs-sync','obs-download','export-md','clear-all','load-demo'].includes(act)) {
    toast('本地数据异常，请先在设置页导出原始数据、恢复备份', 'err');
    return;
  }
  if (act.indexOf('wr-') === 0) { handleWeReadAction(act, t); return; }
  if (act.indexOf('obs-') === 0) { handleObsAction(act); return; }
  if (act === 'modal-ok') { runModalOk(); return; }
  if (act === 'toggle-ep') {
    if (t.classList.contains('chk')) return; // 交给 change 事件
    var epHit = findEpisode(t.getAttribute('data-id'));
    var becomingDone = !!(epHit && !epHit.ep.done);
    if (!toggleEpisode(t.getAttribute('data-id'))) return;
    if (becomingDone) {
      ui.justDone = t.getAttribute('data-id');
      setTimeout(function () { ui.justDone = ''; }, 1200);
    }
    render();
    return;
  }
  if (act === 'toggle-note') { toggleEpisodeNote(t.getAttribute('data-id')); return; }
  if (act === 'save-ep-note') {
    const id=t.dataset.id;
    commitDraft('note',id,()=>saveEpisodeNote(id));
    return;
  }
  if (act === 'set-mastery') { setMastery(t.getAttribute('data-id'), t.getAttribute('data-m')); return; }
  if (act === 'course-tab') {
    ui.courseTab = t.getAttribute('data-tab') === 'history' ? 'history' : 'active';
    renderCourses();
    window.scrollTo(0, 0);
    return;
  }
  if (act === 'course-done') {
    var dc0 = findCourse(t.getAttribute('data-cid'));
    if (!dc0) return;
    var ds = courseStats(dc0);
    var rest = ds.total - ds.done;
    askConfirm('标记为已学完？', '将把「' + esc(dc0.title) + '」归档到「历史学习」，进度会记为 100%。' +
      (rest > 0 ? '<br>还有 <b>' + rest + '</b> 节没有勾选，归档时会一并视为完成。' : '') +
      '<br>之后可以随时在历史学习里「恢复在学」。', function () {
      archiveCourse(dc0);
      if (!save()) return false;
      closeModal();
      render();
      toast('已归档到历史学习', 'ok');
    }, '标记已学完');
    return;
  }
  if (act === 'course-restore') {
    var rc0 = findCourse(t.getAttribute('data-cid'));
    if (!rc0) return;
    unarchiveCourse(rc0);
    if (!save()) return false;
    closeModal();
    ui.courseTab = 'active';   // 恢复后自动回到「在学课程」
    render();
    toast('已恢复到在学课程');
    return;
  }
  if (act === 'import-bili') {
    var cb = findCourse(t.getAttribute('data-cid'));
    if (cb) openBiliImport(cb);
    return;
  }
  if (act.indexOf('bili-') === 0) { handleBiliAction(act, t); return; }
  if (act === 'lib-add') { openResourceEditor(null, true); return; }
  if (act === 'lib-edit') { openResourceEditor(findResource(t.getAttribute('data-id')), false); return; }
  if(ev.target.closest('[data-share],[data-download]'))return;
  if (act === 'lib-open') {
    var ro = findResource(t.getAttribute('data-id'));
    if (!ro) return;
    if (isLocalRes(ro)) { openLocalFile(ro); return; }
    if (ro.url) window.open(ro.url, '_blank', 'noopener');
    return;
  }
  if (act === 'lib-del') {
    var rd = findResource(t.getAttribute('data-id'));
    if (!rd) return;
    var isFile = isLocalRes(rd);
    askConfirm('删除资源？', '「' + esc(rd.title) + '」会从资源库移除' +
      (isFile ? '，同时删除保存在本机的文件' : '') + '，不影响学习记录。', function () {
      state.resources = state.resources.filter(function (x) { return x.id !== rd.id; });
      state.courses.forEach(function (c) { c.localRes = (c.localRes || []).filter(function (id) { return id !== rd.id; }); });
      if (!save()) return false;
      if (isFile) idbDel(rd.fileKey || rd.id);
      closeModal();
      renderLibrary();
      toast('已删除');
    });
    return;
  }
  if (act === 'folder-open') { handleFolderOpen(t); return; }
  if (act === 'lib-cat') { ui.libCat = t.getAttribute('data-cat') || 'all'; renderLibrary(); return; }
  if (act === 'hot-add') { hotAdd(t.getAttribute('data-seq')); return; }
  if (act === 'hot-solve') { hotSolve(t.getAttribute('data-seq')); return; }
  if (act === 'algo-add') { openProblemEditor(null, true); return; }
  if (act === 'algo-anki') { openAnkiExport(); return; }
  if (act === 'algo-edit') { openProblemEditor(findProblem(t.getAttribute('data-id')), false); return; }
  if (act === 'algo-del') {
    var ap = findProblem(t.getAttribute('data-id'));
    if (!ap) return;
    askConfirm('删除题目？', '「' + esc(ap.title) + '」及其心得会从题库移除，已计入的学习记录会保留。', function () {
      return algoDelete(ap.id);
    });
    return;
  }
  if (act === 'algo-toggle' || act === 'algo-collapse') {
    if (!ev.target.closest('a')) togglePractice(t);
    return;
  }
  if (act === 'algo-write') { editPracticeNote(t.dataset.id, Number(t.dataset.round)); return; }
  if (act === 'algo-clear') {
    var clearN = state.algo.problems.length;
    if (!clearN) { toast('我的题库已经是空的'); return; }
    askConfirm('清空我的题库？', '将删除题库里的 <b>' + clearN + '</b> 道题，以及这些题的题目描述、解析、心得和标签；已经打卡的学习记录会保留，这些题会转入历史记录。此操作不可撤销，建议先备份。', function () {
      return algoClearBank();
    }, '清空题库');
    return;
  }
  if (act === 'algo-doc') { algoDocStart(t.getAttribute('data-id'), t.getAttribute('data-doc')); return; }
  if (act === 'algo-doc-save') { algoDocSave(t.getAttribute('data-doc')); return; }
  if (act === 'algo-doc-cancel' || act === 'hot-doc-cancel') { algoDocCancel(); return; }
  if (act === 'hot-doc') { hotDocToggle(t.getAttribute('data-seq')); return; }
  if (act === 'hot-edit') { hotDocToggle(t.dataset.seq, true); return; }
  if (act === 'lesson-step') { stepLesson(t); return; }
  if (act === 'hot-doc-save') { hotDocSave(t.getAttribute('data-seq')); return; }
  if (act === 'algo-solve') { algoSolve(t.dataset.id, !!t.closest('.review-item')); return; }
  if (act === 'algo-status-set') { algoSetStatus(t.getAttribute('data-id'), t.getAttribute('data-v')); return; }
  if (act === 'algo-diff') { ui.algoDiff = t.getAttribute('data-v') || 'all'; renderAlgo(); return; }
  if (act === 'algo-status') { ui.algoStatus = t.getAttribute('data-v') || 'all'; renderAlgo(); return; }
  if (act === 'algo-tag') { ui.algoTag = t.getAttribute('data-v') || ''; renderAlgo(); return; }
  if (act === 'algo-pick-tag') { t.classList.toggle('on'); return; }
  if (act === 'expand-all') {
    var anyCollapsed = activeCourses().some(function (c) { return !ui.showAllDone[c.id]; });
    activeCourses().forEach(function (c) { ui.showAllDone[c.id] = anyCollapsed; });
    refreshCourseList();
    return;
  }
  if (act === 'exam-link') { openExamLinks(t.dataset.subject); return; }
  if (act === 'exam-preset-add') {
    var added = addExamPlan(t.getAttribute('data-preset'));
    if (added) render();
    return;
  }
  if (act === 'add-course') { openCourse(null, true, t.dataset.subject); return; }
  if (act === 'course-edit') {
    var ce = findCourse(t.getAttribute('data-cid'));
    if (!ce) { toast('没找到这门课程，请刷新页面重试', 'err'); return; }
    openCourse(ce, false);
    return;
  }
  if (act === 'course-more') {
    var cm = findCourse(t.getAttribute('data-cid'));
    if (!cm) { toast('没找到这门课程，请刷新页面重试', 'err'); return; }
    openCourseMore(cm);
    return;
  }
  if (act === 'course-local' || act === 'manage-local') {
    var clc = findCourse(t.getAttribute('data-cid'));
    if (!clc) return;
    openCourseLocal(clc, act === 'manage-local');
    return;
  }
  if (act === 'course-local-open') {
    ev.preventDefault();
    ev.stopPropagation();
    var clr = findResource(t.getAttribute('data-id'));
    if(clr?.cat==='baidu'&&/^https?:\/\/pan\.baidu\.com\//i.test(clr.url))window.open(clr.url,'_blank','noopener');
    else if (clr) openLocalFile(clr);
    return;
  }
  if (act === 'show-more') {
    var cid = t.getAttribute('data-cid');
    ui.showAllDone[cid] = !ui.showAllDone[cid];
    refreshCourseList();
    return;
  }
  if (act === 'ep-add' || act === 'batch-ep') {
    var c4 = findCourse(t.getAttribute('data-cid'));
    if (!c4) { toast('没找到这门课程，请刷新页面重试', 'err'); return; }
    if (act === 'ep-add') openEpisodes(c4, null);
    else openBatch(c4);
    return;
  }
  if (act === 'ep-edit' || act === 'ep-del' || act === 'ep-open') {
    var hit = findEpisode(t.getAttribute('data-id'));
    if (!hit) return;
    if (act === 'ep-edit') { openEpisodes(hit.course, hit.ep); return; }
    if (act === 'ep-open') { window.open(hit.ep.url, '_blank', 'noopener'); return; }
    askConfirm('删除课时？', '将删除「' + esc(hit.ep.title) + '」。', function () {
      hit.course.episodes = hit.course.episodes.filter(function (x) { return x.id !== hit.ep.id; });
      if (!save()) return false;
      refreshCourseList();
      toast('课时已删除');
    });
    return;
  }
  if(act==='full-backup')return runFullBackup();
  if(act==='pick-min'){
    const date=todayStr(),prior=state.days[date]?.minutes||0;
    const total=Math.min(1440,prior+Number(t.dataset.min));
    if(logStudy(date,total)){
      render();
      toast('已累加 '+(total-prior)+' 分钟，今日共 '+total+' 分钟','ok');
    }
    return;
  }
  if (act === 'save-log' || act === 'save-note') {
    var day = todayStr();
    if (ui.todayDraft.date !== day) {
      toast('日期已变，请复制草稿并刷新页面', 'err');
      return;
    }
    const field=act==='save-log'?'minutes':'note';
    commitDraft(field,null,()=>{
    if (act === 'save-log') {
      var mins = Math.max(0, Math.min(1440, Number($('#logMinutes').value) || 0));
      if (!logStudy(day, mins)) return false;
      delete ui.todayDraft.minutes;
      toast('已记录 ' + mins + ' 分钟学习时长', 'ok');
    } else {
      if (!logStudy(day, undefined, $('#logNote').value)) return false;
      delete ui.todayDraft.note;
      toast('今日笔记已保存', 'ok');
    }
    });
    if (!$('#modal').classList.contains('on')) render();
    return;
  }
  if (act === 'pick-color') {
    pickModalColor(t);
    return;
  }
  if (act === 'move-course') {
    var mc = findCourse(t.getAttribute('data-cid'));
    if (!mc) { toast('没找到这门课程，请关闭弹窗后重试', 'err'); return; }
    var dir = Number(t.getAttribute('data-dir')) || 0;
    var i = state.courses.indexOf(mc);
    var j = i + dir;
    if (i >= 0 && j >= 0 && j < state.courses.length) {
      state.courses[i] = state.courses[j];
      state.courses[j] = mc;
      if (!save()) return false;
      toast('已调整顺序');
      closeModal();
      refreshCourseList();
    } else {
      toast('已经到边上了，无法继续移动');
    }
    return;
  }
  if (act === 'reset-course') {
    var rc = findCourse(t.getAttribute('data-cid'));
    if (!rc) { toast('没找到这门课程，请关闭弹窗后重试', 'err'); return; }
    askConfirm('重置课程？', '将把「' + esc(rc.title) + '」下所有课时标记为未完成（历史记录保留）。', function () {
      rc.episodes.forEach(function (e) { e.done = false; e.doneAt = ''; e.time = ''; });
      if (!save()) return false;
      closeModal();
      refreshCourseList();
      toast('已重置');
    }, '确认重置');
    return;
  }
  if (act === 'del-course') {
    var dc = findCourse(t.getAttribute('data-cid'));
    if (!dc) { toast('没找到这门课程，请关闭弹窗后重试', 'err'); return; }
    var dcId = dc.id;
    askConfirm('删除课程？', '「' + esc(dc.title) + '」及其所有章节、课时都会被删除，此操作不可恢复。', function () {
      state.courses = state.courses.filter(function (x) { return x.id !== dcId; });
      if (!save()) return false;
      closeModal();
      render();
      toast('课程已删除');
    });
    return;
  }
  if (act === 'open-day') { openDay(t.getAttribute('data-date')); return; }
  if (act === 'day-min') { var dm = $('#dayMinutes'); if (dm) dm.value = t.getAttribute('data-min'); return; }
  if (act === 'side-toggle') { toggleSidebar(); return; }
  if (act === 'exam-nav-toggle') { toggleExamNav(); return; }
  if (act === 'set-theme') { setTheme(t.getAttribute('data-theme-val')); return; }
  if (act === 'toggle-theme') { toggleTheme(); return; }
  if (act === 'export-json') { exportJson(); return; }
  if (act === 'export-md') { exportMd(); return; }
  if (act === 'save-settings') {
    var goal = Math.max(1, Math.min(50, Number($('#setGoal').value) || 3));
    state.settings.dailyGoal = goal;
    setExamDate(state.settings,$('#setTarget').value);
    if (!save()) return false;
    toast('设置已保存', 'ok');
    render();
    return;
  }
  if (act === 'load-demo') {
    askConfirm('载入示例数据？', '会覆盖当前账号的课程、题库、资源列表、学习记录及学习目标，并同步到其他设备。建议先导出备份。', loadDemo, '载入示例');
    return;
  }
  if (act === 'clear-all') {
    askConfirm('清空学习数据？', '将清空当前账号的课程、题库、资源列表、学习记录和学习目标，并同步到其他设备。请先备份。主题和 Obsidian 设置保留。<br><br>' +
      '<label><input type="checkbox" id="clearFiles"> 同时删除浏览器内的全部资料副本（含旧备份关联文件）</label><br>原始文件不受影响。JSON 不含文件本体，勾选后无法通过备份找回副本。', function () {
      var clearFiles = $('#clearFiles').checked;
      if (!save(newState())) return false;
      if (clearFiles) clearLocalFiles().then(function () {
        toast('浏览器内的资料副本已删除', 'ok');
      }).catch(function () { toast('学习数据已清空，资料副本清理失败，请重试', 'err'); });
      closeModal();
      toast('已清空，重新开始吧');
      render();
    }, '我确定，清空');
    return;
  }
});
document.addEventListener('change', function (ev) {
  var el = ev.target;
  if (el && el.id === 'algoSet') { ui.algoSet = el.value === 'hot100' ? 'hot100' : 'mine'; ui.algoDocEdit = null; renderAlgo(); return; }
  if (el && el.id === 'wrNotesChapter') { filterReadingNotesChapter(el.value); return; }
  if (el && el.id === 'biliFile') { readBiliFile(el); return; }
  if (handleObsChange(el)) return;
  if (handleResourceFormChange(el)) return;
  if (el && el.classList.contains('bili-chk')) { handleBiliCheckChange(el); return; }
  if (el && el.matches('.chk[data-act="toggle-ep"]')) {
    var epId = el.getAttribute('data-id');
    var wasDone = el.checked;
    if (!toggleEpisode(epId)) { el.checked = !wasDone; return; }
    // 勾选时先让复选框动画跑完再重绘，勾选/取消都只重绘课程列表
    if (wasDone) {
      ui.justDone = epId;
      setTimeout(function () { ui.justDone = ''; }, 1200);
      setTimeout(refreshCourseList, 220);
    } else {
      refreshCourseList();
    }
    return;
  }
  if (el && el.id === 'importFile' && el.files && el.files[0]) {
    importJson(el.files[0]);
    el.value = '';
  }
});
document.addEventListener('input', function (ev) {
  var target = ev.target;
  if (target.classList.contains('ep-note-input')) ui.noteDrafts[target.getAttribute('data-id')] = target.value;
  if (target.classList.contains('doc-input')) { ui.algoDocDraft[target.getAttribute('data-doc')] = target.value; return; }
  if (target.id === 'wrSearch') { filterWeRead(target.value); return; }
  if (target.id === 'wrNotesSearch') { filterReadingNotes(target.value); return; }
  if (target.id === 'logNote') ui.todayDraft.note = target.value;
  if (target.id === 'logNote') remember('note',target.value);
  if (target.id === 'logMinutes') remember('minutes',target.value);
  if (target.classList.contains('ep-note-input')) remember('note',target.value,target.dataset.id);
  if (target.id === 'logMinutes') ui.todayDraft.minutes = target.value;
  if (target.id === 'biliUrl') { handleBiliFilterInput(target); return; }
  if (ev.target && ev.target.id === 'biliFilter') { handleBiliFilterInput(ev.target); return; }
  if (ev.target && ev.target.id === 'courseSearch') {
    ui.courseQuery = ev.target.value;
    refreshCourseList();
  }
});
function filterCatalog(ev) {
  if (ev.isComposing) return;
  const {id, value} = ev.target;
  if (id === 'algoSearch' && value !== ui.algoQuery) {
    ui.algoQuery = value;
    renderAlgo(true);
  }
  if (id === 'libSearch' && value !== ui.libQuery) {
    ui.libQuery = value;
    renderLibrary(true);
  }
}
document.addEventListener('input', filterCatalog);
document.addEventListener('compositionend', filterCatalog);
document.addEventListener('keydown', function (ev) {
  if (ev.key === 'Enter' && ev.target.id === 'wrKey' && !ev.isComposing) { handleWeReadAction('wr-connect'); return; }
  if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey) && ev.target && ev.target.classList.contains('doc-input')) {
    ev.preventDefault();
    if (ui.algoDocEdit && ui.algoDocEdit.seq) hotDocSave(ui.algoDocEdit.seq);
    else if (ui.algoDocEdit && ui.algoDocEdit.id) algoDocSave(ui.algoDocEdit.doc);
    return;
  }
  if (ev.key === 'Escape' && ui.algoDocEdit && !$('#modal').classList.contains('on')) { algoDocCancel(); return; }
  if (ev.key === 'Tab' && $('#modal').classList.contains('on')) {
    var focusables = $$('#modal .modal-box button:not([disabled]), #modal .modal-box [href], #modal .modal-box input:not([disabled]):not([type="hidden"]), #modal .modal-box select:not([disabled]), #modal .modal-box textarea:not([disabled]), #modal .modal-box [tabindex]:not([tabindex="-1"])')
      .filter(function (el) { return el.offsetParent !== null; });
    if (focusables.length) {
      var first = focusables[0], last = focusables[focusables.length - 1];
      if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
      else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
    }
  }
  if (ev.key === 'Escape' && $('#modal').classList.contains('on')) closeModal();
  if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey) && $('#modal').classList.contains('on')) {
    runModalOk();
  }
});
window.addEventListener('hashchange', function () { render(); window.scrollTo(0, 0); });

document.addEventListener('keydown',event=>{
  if(event.isComposing||event.key!=='Enter'||!(event.ctrlKey||event.metaKey))return;
  const field=event.target;
  if(!field.matches('#logNote,.ep-note-input'))return;
  event.preventDefault();
  (field.closest('.ep-note')?.querySelector('[data-act="save-ep-note"]')||$('#view-today [data-act="save-note"]'))?.click();
});
