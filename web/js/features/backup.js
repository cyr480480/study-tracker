/* =========================================================
 * 备份 / 恢复：JSON 导出导入、Markdown 导出、上次备份时间
 * 由 legacy/split.mjs 从原 app.js 按行切分而来，函数体未改写
 * =======================================================*/
import { KEY, BACKUP_KEY, PLATFORM_TAGS, DIFF_MAP, ALGO_PLATFORM_MAP, ALGO_STATUS_MAP } from '../core/config.js';
import { $, esc, toast, pad2, nowMs, todayStr, dstr, fmtCn, beijingParts } from '../core/util.js';
import { state, ui, save, normalize, storageStatus } from '../core/store.js';
import { globalStats, courseStats, streak, longestStreak, totalMinutes, totalStudyDays, dayHasContent } from '../core/stats.js';
import { algoStats, historicalProblem, problemNotesText } from '../views/algo/index.js';
import { openModal, askConfirm, closeModal } from '../ui/modal.js';
import { render } from '../ui/shell.js';
import { renderSettings } from '../views/settings.js';

/* ---------------- 备份时间 ---------------- */
function readLastBackup() {
  try { return Math.max(Number(localStorage.getItem(BACKUP_KEY))||0,Number(localStorage.getItem(KEY+'/full-zip'))||0); } catch (_e) { return 0; }
}

function fmtBackupTime(ts) {
  if (!ts) return '';
  var p = beijingParts(ts);
  var hm = pad2(p.h) + ':' + pad2(p.min);
  if (dstr(ts) === todayStr()) return '今天 ' + hm;
  return p.m + '月' + p.d + '日 ' + hm;
}

function updateBackupLabel() {
  var box = $('#backupTime');
  if (!box) return;
  let last=0;
  try{last=Number(localStorage.getItem(KEY+'/full-zip'));}catch{/* 禁用存储 */}
  const days=Math.floor((Date.now()-last)/86400000);
  if(last&&days>14&&(state.courses.length||state.algo.problems.length||Object.keys(state.days).length||state.mistakes?.length)){
    box.innerHTML='<button type="button" class="btn sm ghost" id="fullBackupReminder" data-act="full-backup">距完整备份已 '+days+' 天</button>';
    box.title='下载完整 ZIP 备份';
    return;
  }
  var ts = readLastBackup();
  box.textContent = ts ? '上次发起备份：' + fmtBackupTime(ts) : '还没有备份过';
  box.title = ts ? '点击上方「备份数据」可再备份一次' : '建议先备份一次，防止浏览器清理缓存后数据丢失';
}

/* ---------------- 导出 / 导入 ---------------- */
function download(name, text, mime) {
  var a = document.createElement('a');
  var url;
  try {
    var blob = text instanceof Blob ? text : new Blob([text], { type: (mime || 'text/plain') + ';charset=utf-8' });
    url = URL.createObjectURL(blob);
    if (!url) throw new Error('下载地址为空');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    return true;
  } catch (_e) {
    toast('无法发起下载，请检查浏览器设置后重试', 'err');
    return false;
  } finally {
    setTimeout(function () {
      if (url) URL.revokeObjectURL(url);
      a.remove();
    }, 2000);
  }
}

function exportJson() {
  if (storageStatus.failed) {
    toast('原始数据读取失败，请在设置页导出原始数据', 'err');
    return;
  }
  var json = JSON.stringify(state, null, 2);
  var bytes = 0;
  try { bytes = new Blob([json]).size; } catch (_e) { bytes = json.length; }
  var ts = nowMs();
  var name = '学习打卡备份-' + todayStr() + '.json';
  if (!download(name, json, 'application/json')) return;
  try { localStorage.setItem(BACKUP_KEY, String(ts)); } catch (_e) { /* 忽略 */ }
  updateBackupLabel();
  if (ui.view === 'settings') renderSettings();
  // 浏览器只能确认已发起下载，不能确认用户已保存文件。
  openModal({
    title: '备份已生成',
    body: '<div class="form-grid">' +
      '<div class="kv"><span>文件名</span><b>' + esc(name) + '</b></div>' +
      '<div class="kv"><span>文件大小</span><b>' + (bytes / 1024).toFixed(1) + ' KB</b></div>' +
      '<div class="kv"><span>包含课程</span><b>' + state.courses.length + ' 门</b></div>' +
      '<div class="kv"><span>包含学习记录</span><b>' + Object.keys(state.days).filter(dayHasContent).length + ' 天</b></div>' +
      '<div class="help" style="font-size:12.5px;line-height:1.9">' +
        '已发起下载，请确认文件已保存。JSON 只包含本地资料的关联信息，请另存文件原件。<br>' +
        '换设备时登录相同账号可自动同步。需要回到备份中的版本时，可在「设置与数据」中恢复备份。' +
      '</div>' +
      '</div>',
    foot: '<button class="btn primary" data-act="close-modal">知道了</button>'
  });
}

function exportMd() {
  var g = globalStats();
  var lines = [];
  lines.push('# 学习记录');
  lines.push('');
  lines.push('- 导出日期：' + fmtCn(todayStr()));
  lines.push('- 课程：' + g.courses + ' 门 / 课时 ' + g.total + ' 节，已完成 ' + g.done + ' 节（' + g.pct + '%）');
  lines.push('- 学习天数：' + totalStudyDays() + ' 天，累计 ' + totalMinutes() + ' 分钟，当前连续 ' + streak() + ' 天，最长连续 ' + longestStreak() + ' 天');
  lines.push('');
  lines.push('## 课程进度');
  lines.push('');
  lines.push('| 课程 | 平台 | 已完成 | 总计 | 进度 |');
  lines.push('| --- | --- | --- | --- | --- |');
  state.courses.forEach(function (c) {
    var s = courseStats(c);
    lines.push('| ' + c.title + ' | ' + (PLATFORM_TAGS[c.platform] || '其他') + ' | ' + s.done + ' | ' + s.total + ' | ' + s.pct + '% |');
  });
  lines.push('');
  lines.push('## 算法刷题');
  lines.push('');
  var ast = algoStats();
  lines.push('- 共 ' + ast.total + ' 题：已掌握 ' + ast.mastered + ' · 待复习 ' + ast.review + ' · 在练 ' + ast.doing + ' · 未开始 ' + ast.todo);
  if (state.algo.problems.length) {
    lines.push('');
    lines.push('| 题目 | 难度 | 平台 | 状态 | 练过 | 最近 | 标签 |');
    lines.push('| --- | --- | --- | --- | --- | --- | --- |');
    state.algo.problems.forEach(function (p) {
      lines.push('| ' + p.title + ' | ' + DIFF_MAP[p.difficulty].label + ' | ' +
        (ALGO_PLATFORM_MAP[p.platform] || ALGO_PLATFORM_MAP.other).label + ' | ' +
        ALGO_STATUS_MAP[p.status].label + ' | ' + p.attempts + ' | ' + (p.lastAt || '-') + ' | ' +
        (p.tags || []).join('、') + ' |');
    });
    state.algo.problems.forEach(function (p) {
      if (!p.statement && !p.analysis && !p.note && !p.practiceNotes.length) return;
      lines.push('', '### ' + p.title, '');
      if (p.statement) lines.push('**题目**', '', p.statement, '');
      if (p.analysis) lines.push('**解析**', '', p.analysis, '');
      var notes = problemNotesText(p);
      if (notes) lines.push('**刷题心得**', '', '> ' + notes.replace(/\n/g, '\n> '));
    });
  }
  lines.push('');
  lines.push('## 每日记录');
  Object.keys(state.days).filter(dayHasContent).sort().reverse().forEach(function (k) {
    var d = state.days[k];
    lines.push('');
    lines.push('### ' + fmtCn(k) + (d.minutes ? '（' + d.minutes + ' 分钟）' : ''));
    (d.episodes || []).forEach(function (x) {
      lines.push('- [x] ' + x.title + ' — ' + x.course + (x.t ? ' ' + x.t : ''));
    });
    (d.problems || []).forEach(function (pid) {
      var pr = historicalProblem(pid);
      if (pr) lines.push('- [x] 算法：' + pr.title + '（' + DIFF_MAP[pr.difficulty].label + '）');
    });
    if (d.note) lines.push('');
    if (d.note) lines.push('> ' + d.note.replace(/\n/g, '\n> '));
  });
  if (!download('学习记录-' + todayStr() + '.md', lines.join('\n'), 'text/markdown')) return;
  toast('已导出 Markdown 总结', 'ok');
}

function importJson(file) {
  var reader = new FileReader();
  reader.onload = function () {
    try {
      var data = JSON.parse(String(reader.result));
      if (!data || !Array.isArray(data.courses)) throw new Error('格式不对');
      var repairs = { duplicates: 0 };
      var normalized = normalize(data, repairs);
      var notice = repairs.duplicates ? '已为 ' + repairs.duplicates + ' 个重复课时分配独立 ID。' : '';
      askConfirm('导入备份？', notice + '将用备份文件里的 ' + normalized.courses.length + ' 门课程及其他记录覆盖当前数据，并同步到这个账号的其他设备。建议先备份。', function () {
        if (!save(normalized, true)) return false;
        toast('导入成功', 'ok');
        closeModal();
        render();
      }, '确认导入');
    } catch (e) {
      toast('导入失败：' + (e instanceof SyntaxError ? 'JSON 格式错误' : e.message), 'err');
    }
  };
  reader.onerror = function () { toast('无法读取备份文件', 'err'); };
  reader.readAsText(file, 'utf-8');
}
export {
  readLastBackup, fmtBackupTime, updateBackupLabel, download,
  exportJson, exportMd, importJson
};
