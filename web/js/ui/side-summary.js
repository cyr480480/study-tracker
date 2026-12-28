import {updateBackupLabel} from '../features/backup.js';
/* =========================================================
 * 侧边栏底部的紧凑学习摘要（连续天数 + 总进度条）
 * =======================================================*/
import { $, $$ } from '../core/util.js';
import { state } from '../core/store.js';
import { globalStats, streak, todayDoneList } from '../core/stats.js';

function renderExamNavMeta() {
  $$('#examSub [data-pct]').forEach(function (el) {
    var id = el.getAttribute('data-pct');
    var done = 0, total = 0;
    state.courses.forEach(function (c) {
      if (c.examSubject !== id) return;
      (c.episodes || []).forEach(function (ep) {
        total++;
        if (ep.done) done++;
      });
    });
    el.textContent = total ? Math.round(100 * done / total) + '%' : '';
    el.title = total ? '已完成 ' + done + ' / ' + total + ' 节' : '还没有课时';
  });
}

function renderSide() {
  updateBackupLabel();
  renderExamNavMeta();
  var g = globalStats();
  var st = streak();
  var todayCount = todayDoneList().length;
  $('#sideSummary').innerHTML =
    '<div class="sc-top">' +
      '<div class="sc-streak-wrap"><span class="sc-title">连续学习</span><div class="sc-streak">' + st + '<span>天</span></div></div>' +
      '<div class="sc-today"><span>今日</span><b>' + todayCount + ' 节</b></div>' +
    '</div>' +
    '<div class="sc-bar-wrap">' +
      '<div class="sc-line"><span>课时进度</span><b>' + g.done + '/' + g.total + ' · ' + g.pct + '%</b></div>' +
      '<div class="pill-bar gold"><i style="width:' + g.pct + '%"></i></div>' +
    '</div>';
}
export {
  renderSide
};
