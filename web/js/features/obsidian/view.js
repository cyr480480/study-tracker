/* =========================================================
 * Obsidian 同步 · 页面渲染
 *   只负责产出 #view-obsidian 的 HTML，不写仓库、不改配置
 * =======================================================*/
import { $, esc, fmtCn, dstr, hhmm } from '../../core/util.js';
import { state } from '../../core/store.js';
import { activeCourses, historyCourses, globalStats, dayHasContent } from '../../core/stats.js';
import { obs, rt, obsHasFSA } from './state.js';
import { obsModuleRoot } from './format.js';

function renderObsidian() {
  var box = $('#view-obsidian');
  if (!box) return;
  var fsa = obsHasFSA();
  var connected = !!rt.handle;
  var root = obsModuleRoot();
  var g = globalStats();

  var statusHtml;
  if (!fsa) {
    statusHtml =
      '<div class="obs-status"><div class="oi">⚠</div><div class="ot">' +
      '<b>当前浏览器不支持直接写入文件夹</b>' +
      '<span>需要 Chrome / Edge 86 以上版本。你也可以点右上角「下载笔记包」，把压缩包解压到 Obsidian 仓库里，效果一样。</span>' +
      '</div></div>';
  } else if (!connected) {
    statusHtml =
      '<div class="obs-status"><div class="oi">◎</div><div class="ot">' +
      '<b>还没有连接 Obsidian 仓库</b>' +
      '<span>点右边按钮，选中你的 Obsidian 仓库根目录（就是放 .obsidian 文件夹的那一层），授权一次即可。之后每次点「立即同步」一键写入。</span>' +
      '</div><div class="oa">' +
      '<button class="btn primary" data-act="obs-pick">选择仓库文件夹</button>' +
      '</div></div>';
  } else {
    var permTxt = rt.perm === 'granted' ? '写入权限正常' : '写入权限待确认（同步时会弹窗，点「允许」即可）';
    statusHtml =
      '<div class="obs-status on"><div class="oi">◈</div><div class="ot">' +
      '<b>已连接：' + esc(obs.vaultName || '已选择的文件夹') + '</b>' +
      '<span>写入位置：' + esc(root) + '/ · ' + esc(permTxt) + '<br>' +
      '上次同步：' + (obs.lastSync ? fmtCn(dstr(new Date(obs.lastSync))) + ' ' + hhmm(new Date(obs.lastSync)) : '还没有同步过') +
      '</span></div><div class="oa">' +
      '<button class="btn" data-act="obs-pick">换一个仓库</button>' +
      '<button class="btn ghost" data-act="obs-forget">断开</button>' +
      '</div></div>';
  }

  function chk(key, label, hint) {
    return '<label class="obs-opt"><input type="checkbox" class="obs-scope" data-key="' + key + '"' +
      (obs.scope[key] ? ' checked' : '') + '><span><b>' + label + '</b><i>' + hint + '</i></span></label>';
  }

  var countsHtml = '';
  if (obs.counts && obs.counts.total) {
    var c = obs.counts;
    countsHtml = '<div class="obs-counts">' +
      '<span class="obs-chip">共 ' + c.total + ' 篇</span>' +
      (c.added ? '<span class="obs-chip">新增 ' + c.added + '</span>' : '') +
      (c.updated ? '<span class="obs-chip">更新 ' + c.updated + '</span>' : '') +
      (c.same ? '<span class="obs-chip">未变 ' + c.same + '</span>' : '') +
      (c.skipped ? '<span class="obs-chip">跳过 ' + c.skipped + '</span>' : '') +
      (c.copies ? '<span class="obs-chip">副本 ' + c.copies + '</span>' : '') +
      (c.conflict ? '<span class="obs-chip obs-chip-warn">冲突 ' + c.conflict + '</span>' : '') +
      (c.fail ? '<span class="obs-chip">失败 ' + c.fail + '</span>' : '') +
      '</div>';
  }

  var logHtml = '';
  if (rt.log.length) {
    logHtml = '<div class="obs-log">' + rt.log.map(function (x) {
      var cls = (x.status === '新增' || x.status === '副本') ? 'add' : ((x.status === '更新' || x.status === '覆盖') ? 'upd' : (x.status === '失败' ? 'err' : 'same'));
      return '<div class="obs-log-row"><span class="obs-tag ' + cls + '">' + x.status + '</span>' +
        '<span class="ol-p" title="' + esc(x.path) + '">' + esc(x.path) + '</span></div>';
    }).join('') + '</div>';
  } else {
    logHtml = '<div class="help">还没有本次会话的同步记录。点右上角「立即同步」后，这里会列出每个文件的写入结果。</div>';
  }

  box.innerHTML =
    '<div class="page-head"><div><h1>Obsidian 同步</h1>' +
    '<div class="sub">把打卡数据写成一套 Markdown 笔记，放进 Obsidian 仓库 · 同步前先预览，手写内容受保护</div></div>' +
    '<div class="head-actions">' +
    '<button class="btn" data-act="obs-download">⬇ 下载笔记包</button>' +
    '<button class="btn" id="obsPull">从 Obsidian 读取手写补充</button>'+
    '<button class="btn primary" data-act="obs-sync"' + (rt.busy ? ' disabled' : '') + '>' +
    (rt.busy ? '同步中…' : '⟳ 立即同步') + '</button>' +
    '</div></div>' +

    statusHtml +

    '<div class="settings-grid">' +
      '<div class="card"><div class="card-h"><h3>同步设置</h3><span class="hint">改动后点保存</span></div>' +
        '<div class="form-grid">' +
          '<label class="field"><b>模块文件夹名</b>' +
            '<input type="text" id="obsFolder" value="' + esc(obs.folder) + '" placeholder="学习打卡"></label>' +
          '<div class="help">会在仓库根目录下创建这个文件夹，笔记写在里面，不会动你其他笔记。</div>' +
          '<div class="obs-scope-list">' +
            chk('overview', '总览', '统计、课程进度、待回看清单；标记得手写区会保留') +
            chk('courses', '课程笔记', '每门课一篇：课时清单 + 笔记 + 关联资料') +
            chk('daily', '每日记录', '一天一篇，按日期归档') +
            chk('algo', '算法刷题', '按状态分组的题目表') +
            chk('library', '资源库', '学习网站、文档、本地文件索引') +
            chk('mistakes', '错题中心', '统一错题、错因、掌握程度与复习记录') +
            chk('review', 'FSRS 复习', '每道题的 FSRS 到期时间与状态') +
            chk('detailed','单篇明细与手写回流','按 source_id 导出课时、算法和错题，保留手写段落') +
            chk('reports', '周报 / 月报 / 年报', '按真实记录生成总结，自动同步') +
          '</div>' +
          '<div class="row"><button class="btn" data-act="obs-save">保存设置</button></div>' +
        '</div>' +
      '</div>' +

      '<div class="card"><div class="card-h"><h3>将生成的结构</h3></div>' +
        '<div class="obs-tree">' + esc(
          root + '/\n' +
          '├── 学习打卡总览.md\n' +
          '├── 课程/\n' +
          '│   └── <课程名>.md            × ' + activeCourses().length + ' 门进行中\n' +
          '├── 每日记录/\n' +
          '│   └── <日期>.md              × ' + Object.keys(state.days).filter(dayHasContent).length + ' 天\n' +
          '├── 算法刷题.md               × ' + state.algo.problems.length + ' 题\n' +
          '├── 资源库.md                 × ' + state.resources.length + ' 条\n' +
          '└── _说明.md') + '</div>' +
        '<div class="help" style="margin-top:10px">当前数据：' + g.done + ' / ' + g.total + ' 节课时（' + g.pct + '%），' +
        '归档课程 ' + historyCourses().length + ' 门也会各自生成一篇。</div>' +
      '</div>' +
    '</div>' +

    '<div class="card" style="margin-top:16px"><div class="card-h"><h3>本次同步结果</h3>' +
      '<span class="hint">' + (rt.busy ? '正在写入…' : '只写有变化的文件') + '</span></div>' +
      countsHtml + logHtml +
    '</div>' +

    '<div class="card" style="margin-top:16px"><div class="card-h"><h3>怎么用</h3></div>' +
      '<div class="help" style="font-size:12.5px;line-height:1.95">' +
        '<b>① 连接：</b>点「选择仓库文件夹」，选到 Obsidian 仓库的根目录（能看到 <code>.obsidian</code> 文件夹的那一层）。<br>' +
        '<b>② 同步：</b>点「立即同步」会先弹出预览，列出新增 / 更新 / 冲突 / 未变；确认后才写入。生成区被手改或旧文件无标记时会按冲突处理，可选跳过、另存副本或确认覆盖。<br>' +
        '<b>③ 阅读：</b>在 Obsidian 里打开「' + esc(root) + '/学习打卡总览.md」，课程和每日记录之间已经用 wikilink 连好，可以直接看图谱。<br>' +
        '<b>④ 写自己的笔记：</b>把个人内容写在每篇笔记末尾 <code>STUDY-TRACKER:END</code> 标记之后，同步只更新标记之间的生成区，手写补充会保留。<br>' +
        '<b>⑤ 资料位置：</b>本地 PDF / 视频存在网站浏览器的 IndexedDB 里，笔记只能记文件名和大小 —— 浏览器不会把磁盘绝对路径给网页。需要绝对路径就在资料备注里手写。' +
      '</div>' +
    '</div>';
}

export { renderObsidian };
