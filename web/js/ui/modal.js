import {splitShare} from '../core/baidu-share.js';
/* =========================================================
 * 弹窗框架 + 课程 / 课时 / 本地资料 / 按天编辑等表单弹窗
 * 由 legacy/split.mjs 从原 app.js 按行切分而来，函数体未改写
 * =======================================================*/
import { COLORS, EXAM_SUBJECTS, examSubject } from '../core/config.js';
import { $, $$, esc, uid, nowMs, fmtDate, fmtCn, toast, isUrl } from '../core/util.js';
import { icon } from '../core/icons.js';
import { state, ui, save } from '../core/store.js';
import { courseStats } from '../core/stats.js';
import { logStudy, normalizeEpisodes, parseEpText } from '../features/episodes.js';
import { findResource, isLocalRes } from '../features/library-data.js';
import { fmtSize, openLocalFile, resetFolderModal } from '../features/local-files.js';
import { openBiliImport, resetBili } from '../features/bili.js';
import { refreshCourseList } from '../views/courses.js';
import { historicalProblem } from '../views/algo/index.js';
import { render } from './shell.js';

/* ---------------- 弹窗 ---------------- */
var modalOnOk = null;
var modalTrigger = null;
var modalColor = COLORS[0];

function openModal(o) {
  if (!$('#modal').classList.contains('on')) modalTrigger = document.activeElement;
  modalOnOk = o.onOk || null;
  $('#modalTitle').textContent = o.title || '';
  $('#modalBody').innerHTML = o.body || '';
  $('#modalFoot').innerHTML =
    (o.foot !== undefined ? o.foot :
      '<button class="btn ghost" data-act="close-modal">取消</button>' +
      '<button class="btn primary" data-act="modal-ok">' + esc(o.okText || '确定') + '</button>');
  $('#modal').classList.add('on');
  $('#modal').setAttribute('aria-hidden', 'false');
  setTimeout(function () {
    if (!$('#modal').classList.contains('on')) return;
    var first = $('#modalBody input, #modalBody textarea') || $('#modalFoot button');
    if (first && !$('#modalBody').contains(document.activeElement)) first.focus();
  }, 30);
}
function closeModal() {
  modalOnOk = null;
  resetBili();
  resetFolderModal();
  $('#modal').classList.remove('on');
  // 关掉阅读详情时一并移除封面和进度，避免隐藏弹窗继续持有个人信息。
  if ($('#modalBody .wr-detail, #modalBody input[type=password]')) $('#modalBody').replaceChildren();
  if (modalTrigger && modalTrigger.isConnected) modalTrigger.focus({ preventScroll: true });
  modalTrigger = null;
  $('#modal').setAttribute('aria-hidden', 'true');
}

function openExamLinks(id) {
  var subject = examSubject(id);
  if (!subject) return;
  var rows = state.courses.map(function (c) {
    var current = examSubject(c.examSubject);
    return '<label class="course-local-row">' +
      '<input class="chk exam-link-check" type="checkbox" data-id="' + esc(c.id) + '"' +
      (current === subject ? ' checked' : '') + '>' +
      '<span class="cl-name" title="' + esc(c.title) + '">' + esc(c.title) + '</span>' +
      '<span class="cl-meta">' + (c.archived ? '已学完 · ' : '') + (current ? current.name : '未分科') + '</span></label>';
  }).join('');
  openModal({
    title: '关联课程 · ' + subject.name,
    body: '<div class="help">每门课程归入一科。勾选其他科目的课程会将它转到' + subject.name +
      '，取消勾选只解除关联，课程、笔记和进度都会保留。</div><div class="course-local-list">' + rows + '</div>',
    okText: '保存关联',
    onOk: function () {
      var chosen = new Set($$('.exam-link-check:checked').map(function (el) { return el.dataset.id; }));
      state.courses.forEach(function (c) {
        if (chosen.has(c.id)) c.examSubject = id;
        else if (c.examSubject === id) c.examSubject = '';
      });
      if (!save()) return false;
      closeModal();
      render();
      toast('已更新' + subject.name + '关联课程', 'ok');
      return true;
    }
  });
}

function courseFormHtml(c, subject) {
  return '<div class="form-grid" id="courseForm">' +
    '<label class="field"><b>' + (subject ? '课程或计划名称' : '课程名称') + ' *</b><input id="fTitle" value="' + esc(c.title || '') +
      '" placeholder="例如：' + (subject ? subject.name + '第一轮复习' : '黑马程序员 Java 零基础入门') + '"></label>' +
    (subject ? '<label class="field"><b>复习任务（可选，每行一项）</b><textarea rows="4" id="examTasks" placeholder="' +
      subject.topics.join('&#10;') + '"></textarea></label>' :
      '<label class="field"><b>考研科目（可选）</b><select id="fExamSubject"><option value="">不关联考研</option>' +
      EXAM_SUBJECTS.map(function (s) {
        return '<option value="' + s.id + '"' + (c.examSubject === s.id ? ' selected' : '') + '>' + s.name + '</option>';
      }).join('') + '</select></label>') +
    '<div class="row">' +
      '<label class="field"><b>平台</b><select id="fPlatform">' +
        '<option value="bilibili"' + (c.platform === 'bilibili' ? ' selected' : '') + '>哔哩哔哩</option>' +
        '<option value="other"' + (c.platform !== 'bilibili' ? ' selected' : '') + '>其他</option>' +
      '</select></label>' +
      '<label class="field"><b>课程链接</b><input id="fUrl" value="' + esc(c.url || '') + '" placeholder="https://www.bilibili.com/video/BVxxxx"></label>' +
    '</div>' +
    '<label class="field"><b>备注</b><input id="fNote" value="' + esc(c.note || '') + '" placeholder="例如：配套资料在 BV 简介里 / 目标 3 周看完"></label>' +
    '<div class="field"><b>颜色标记</b><div class="color-row" id="colorRow">' +
      COLORS.map(function (col) {
        return '<button type="button" data-act="pick-color" data-color="' + col + '" style="background:' + col + '" class="' + (col === c.color ? 'on' : '') + '"></button>';
      }).join('') +
    '</div></div>' +
    (subject ? '<div class="help">每项任务对应一个课时。保存后也能从 B 站导入选集，或继续添加课时。</div>' :
      '<div class="help">保存后可添加课时：从 B 站链接导入选集、批量粘贴目录，或手动一节节加。</div>') +
    '</div>';
}

function openCourse(course, isNew, subjectId) {
  var subject = isNew && examSubject(subjectId);
  var data = course || { title: '', platform: subject ? 'other' : 'bilibili', url: '', note: '', color: COLORS[state.courses.length % COLORS.length] };
  modalColor = data.color;
  openModal({
    title: subject ? '新建课程或计划 · ' + subject.name : isNew ? '添加课程' : '编辑课程',
    body: courseFormHtml(data, subject),
    okText: subject ? '创建' : isNew ? '添加课程' : '保存修改',
    onOk: function () {
      var title = $('#fTitle').value.trim();
      if (!title) { toast('请填写课程名称', 'err'); return false; }
      var share=splitShare($('#fUrl').value.trim()),url=share.url;
      if (url && !isUrl(url)) { toast('课程链接需要以 http(s):// 开头', 'err'); return false; }
      var examId = subject ? subject.id : $('#fExamSubject').value;
      if (isNew) {
        var tasks = subject ? $('#examTasks').value.split(/\r?\n/).map(function (line) {
          return { title: line.trim() };
        }).filter(function (task) { return task.title; }) : [];
        var c = {
          ...share,id: uid('c'), title: title, platform: $('#fPlatform').value, url: url,
          note: $('#fNote').value.trim(), color: modalColor,
          createdAt: nowMs(), lastStudied: '', archived: false, completedAt: '', localRes: [], examSubject: examId, episodes: normalizeEpisodes(tasks, [])
        };
        state.courses.push(c);
        if (!save()) return false;
        closeModal();
        toast(subject ? '已添加到' + subject.name : '课程已添加，接着添加课时吧', 'ok');
        render();
        if (c.platform === 'bilibili' && !tasks.length) setTimeout(function () {
          if ((ui.view === 'courses' || ui.view === 'exam') && !$('#modal').classList.contains('on')) openBiliImport(c);
        }, 120);
      } else {
        course.title = title;
        course.examSubject = examId;
        course.platform = $('#fPlatform').value;
        if(course.url!==url)delete course.shareCode;
        if(share.shareCode)course.shareCode=share.shareCode;
        course.url = url;
        course.note = $('#fNote').value.trim();
        course.color = modalColor;
        if (!save()) return false;
        closeModal();
        toast('已保存');
        refreshCourseList();
      }
      return true;
    }
  });
}



function openEpisodes(course, ep) {
  var isNew = !ep;
  openModal({
    title: isNew ? '添加课时 · ' + course.title : '编辑课时',
    body: '<div class="form-grid">' +
      (isNew
        ? '<label class="field"><b>课时列表</b><textarea id="epText" rows="8" placeholder="一行一节，可以直接从 B 站合集列表粘贴"></textarea></label>' +
          '<div class="help">支持「01 标题」这种带序号的格式，序号会自动重排；新加的课时会追加到课程末尾。</div>'
        : '<label class="field"><b>课时标题</b><input id="epTitle" value="' + esc(ep.title) + '"></label>' +
          '<label class="field"><b>这一节的链接（可选）</b><input id="epUrl" value="' + esc(ep.url || '') + '" placeholder="https://www.bilibili.com/video/BVxxxx?p=3"></label>') +
      '</div>',
    okText: isNew ? '添加' : '保存',
    onOk: function () {
      if (isNew) {
        var listText = $('#epText').value.trim();
        var parsed = parseEpText(listText);
        if (!parsed.length) { toast('请至少填写一节课时', 'err'); return false; }
        course.episodes = (course.episodes || []).concat(normalizeEpisodes(parsed, []));
      } else {
        var t = $('#epTitle').value.trim();
        if (!t) { toast('请填写课时标题', 'err'); return false; }
        var link = $('#epUrl').value.trim();
        if (link && !isUrl(link)) { toast('请填写 http(s):// 开头的链接', 'err'); return false; }
        ep.title = t;
        ep.url = link;
      }
      if (!save()) return false;
      toast(isNew ? '已添加 ' + parsed.length + ' 节课时' : '已保存', 'ok');
      closeModal();
      refreshCourseList();
      return true;
    }
  });
}

function openBatch(course) {
  openModal({
    title: '批量粘贴目录 · ' + course.title,
    body: '<div class="form-grid">' +
      '<label class="field"><b>每行一节</b><textarea id="epText" rows="10" placeholder="01 课程介绍&#10;02 JDK 下载与安装&#10;03 HelloWorld"></textarea></label>' +
      '<div class="help">粘贴后自动去掉行首序号并重新编号；已有的课时会保留完成状态。<b style="color:#ffb3bd">注意：原来的课时列表会被替换。</b></div>' +
      '</div>',
    okText: '替换课时列表',
    onOk: function () {
      var parsed = parseEpText($('#epText').value.trim());
      if (!parsed.length) { toast('内容为空', 'err'); return false; }
      var next = normalizeEpisodes(parsed, course.episodes);
      var kept = new Set(next.map(function (e) { return e.id; }));
      var removed = course.episodes.filter(function (e) {
        return !kept.has(e.id) && (e.note || e.mastery || e.done || ui.noteDrafts[e.id]);
      });
      if (removed.length) {
        askConfirm('替换课时列表？','以下课时的笔记、标记和进度也会移除。<br>'+removed.map(e=>esc(e.title)).join('<br>'),applyEpisodes,'确认替换');
        return false;
      }
      return applyEpisodes();
      function applyEpisodes(){
      course.episodes = next;
      if (!save()) return false;
      closeModal();
      refreshCourseList();
      toast('已替换为 ' + parsed.length + ' 节课时', 'ok');
      return true;
      }
    }
  });
}

function askConfirm(title, html, onYes, okText) {
  openModal({
    title: title, body: '<div class="help" style="font-size:13px;line-height:1.9">' + html + '</div>',
    foot: '<button class="btn ghost" data-act="close-modal">取消</button>' +
      '<button class="btn danger" data-act="modal-ok">' + esc(okText || '确定删除') + '</button>',
    onOk: function () { if (onYes() === false) return false; closeModal(); return true; }
  });
}

// 课程关联的本地资料：1 个时直接打开，否则弹出选择/关联面板
function openCourseLocal(course, manage) {
  var locals = state.resources.filter(function (r) { return isLocalRes(r)||r.cat==='baidu'; });
  var linked = (course.localRes || []).filter(function (id) {
    return locals.some(function (r) { return r.id === id; });
  });

  if (!manage && linked.length === 1) {
    var only = findResource(linked[0]);
    if (only && isLocalRes(only)) { openLocalFile(only); return; }
  }

  if (!locals.length) {
    openModal({
      title: '关联资料 · ' + course.title,
      body: '<div class="empty"><span class="big">' + icon('folder') + '</span>' +
        '这门课还没有关联本地资料。<br>先到「资源库」添加一个「本地文件」，再回来勾选关联。</div>',
      foot: '<button class="btn ghost" data-act="close-modal">关闭</button>' +
        '<a class="btn primary" href="#/library" data-act="close-modal">去资源库添加</a>'
    });
    return;
  }

  var rows = locals.map(function (r) {
    var on = linked.indexOf(r.id) >= 0;
    return '<label class="course-local-row">' +
      '<input type="checkbox" class="chk cl-chk" data-id="' + esc(r.id) + '"' + (on ? ' checked' : '') + '>' +
      '<span class="cl-name">' + esc(r.title) + '</span>' +
      '<span class="cl-meta">' + (r.fileName || r.folderName ? esc(r.fileName || r.folderName) + ' · ' + fmtSize(r.fileSize) : r.cat==='baidu'?'百度网盘':'未选择文件') + '</span>' +
      '<button type="button" class="btn sm ghost" data-act="course-local-open" data-id="' + esc(r.id) + '">打开</button>' +
      '</label>';
  }).join('');

  openModal({
    title: '关联资料 · ' + course.title,
    body: '<div class="form-grid">' +
      '<div class="help">勾选关联的本地文件或网盘资料；点「打开」可以在新标签直接查看。</div>' +
      '<div class="course-local-list">' + rows + '</div>' +
      '</div>',
    okText: '保存关联',
    onOk: function () {
      course.localRes = $$('.cl-chk').filter(function (x) { return x.checked; })
        .map(function (x) { return x.getAttribute('data-id'); });
      if (!save()) return false;
      closeModal();
      refreshCourseList();
      toast('已关联 ' + course.localRes.length + ' 个本地文件', 'ok');
      return true;
    }
  });
}

function openCourseMore(course) {
  var s = courseStats(course);
  var isHis = !!course.archived;
  openModal({
    title: '更多操作 · ' + course.title,
    body: '<div class="form-grid">' +
      '<div class="help">课程进度 ' + s.done + ' / ' + s.total + ' 节（' + s.pct + '%）' +
        (isHis ? '，已归档于 ' + fmtDate(course.completedAt) : '') + '</div>' +
      (isHis
        ? '<button class="btn primary" data-act="course-restore" data-cid="' + esc(course.id) + '">恢复为在学课程</button>'
        : '<button class="btn primary" data-act="course-done" data-cid="' + esc(course.id) + '">标记为已学完（归档）</button>') +
      '<div class="row">' +
        '<button class="btn" data-act="move-course" data-cid="' + esc(course.id) + '" data-dir="-1">上移</button>' +
        '<button class="btn" data-act="move-course" data-cid="' + esc(course.id) + '" data-dir="1">下移</button>' +
      '</div>' +
      '<button class="btn" data-act="reset-course" data-cid="' + esc(course.id) + '">重置本课程全部完成状态</button>' +
      '<button class="btn danger" data-act="del-course" data-cid="' + esc(course.id) + '">删除这门课程</button>' +
      '<div class="help">删除课程不会删除历史学习记录里的条目，但首页统计会同步减少。</div>' +
      '</div>',
    foot: '<button class="btn ghost" data-act="close-modal">关闭</button>',
    onOk: null
  });
}

function openDay(date) {
  var rec = state.days[date];
  var eps = rec ? (rec.episodes || []).slice().reverse() : [];
  var problemNames = (rec && rec.problems || []).map(function (id) {
    var p = historicalProblem(id);
    return p ? p.title : '已删除的题目';
  });
  ui.activeDay = date;
  openModal({
    title: fmtCn(date),
    body: '<div class="form-grid">' +
      (eps.length
        ? '<div class="done-list">' + eps.map(function (x) {
            return '<div class="done-item"><span class="dot"></span><div class="di-main">' +
              '<div class="t">' + esc(x.title) + '</div><div class="c">' + esc(x.course) + '</div></div>' +
              '<span class="tm">' + esc(x.t || '') + '</span></div>';
          }).join('') + '</div>'
        : '<div class="help">这一天没有勾选完成的课时记录。</div>') +
      (problemNames.length ? '<div class="help">算法 ' + problemNames.length + ' 题 · ' + esc(problemNames.join('、')) + '</div>' : '') +
      '<div class="row">' +
        '<label class="field"><b>学习时长（分钟）</b><input type="number" id="dayMinutes" min="0" max="1440" value="' + (rec ? rec.minutes : 0) + '"></label>' +
      '</div>' +
      '<div class="seg">' +
        [15, 30, 45, 60, 90, 120].map(function (m) {
          return '<button data-act="day-min" data-min="' + m + '">' + m + '</button>';
        }).join('') +
      '</div>' +
      '<label class="field"><b>当天笔记</b><textarea id="dayNote" rows="4">' + esc(rec ? rec.note : '') + '</textarea></label>' +
      '</div>',
    okText: '保存',
    onOk: function () {
      var m = Math.max(0, Math.min(1440, Number($('#dayMinutes').value) || 0));
      if (!logStudy(date, m, $('#dayNote').value)) return false;
      if (ui.todayDraft.date === date) ui.todayDraft = {};
      closeModal();
      toast('已保存 ' + fmtDate(date) + ' 的记录', 'ok');
      render();
      return true;
    }
  });
}

function pickModalColor(el) {
  modalColor = el.getAttribute('data-color') || modalColor;
  $$('#colorRow button').forEach(function (b) { b.classList.remove('on'); });
  el.classList.add('on');
}

function runModalOk() {
  if (modalOnOk && modalOnOk() === false) return false;
  return true;
}

export {
  openModal, closeModal, askConfirm, openCourse, openExamLinks,
  openEpisodes, openBatch, openCourseMore, openCourseLocal,
  openDay, pickModalColor, runModalOk
};
