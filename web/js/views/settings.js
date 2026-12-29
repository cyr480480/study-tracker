import {examDate} from '../core/exam-date.js';
import {bookmark} from '../features/ai-bridge.js';
import {askConfirm} from '../ui/modal.js';
import {engineName} from '../core/storage-engine.js';
import {syncNow,localSyncInfo} from '../features/sync.js';
function archiveControls(){
  const years=new Set([...Object.keys(state.days),...state.tasks.map(x=>x.date),...state.examLogs.map(x=>x.date),
    ...state.courses.filter(c=>c.archived).map(c=>c.completedAt),...Object.keys(state.archivedYears||{})]
    .filter(Boolean).map(d=>d.slice(0,4)).filter(y=>/^\d{4}$/.test(y)&&Number(y)<new Date().getFullYear()));
  return '<p>主存储 · '+engineName()+'</p><h4>往年数据归档</h4><div class="row">'+
    ([...years].sort().map(y=>'<button class="btn" data-freeze="'+esc(y)+'">'+(state.archivedYears?.[y]?'解冻':'归档')+esc(y)+' 年</button>').join('')||'暂无往年记录')+'</div>';
}
async function archiveYear(button){
  const year=button.dataset.freeze;
  button.disabled=true;
  try{
    await syncNow();
    const {pending,baseRevision}=await localSyncInfo();
    if(pending||!baseRevision)throw Error('请先完成同步');
    const res=await fetch('/api/study/archive'+(state.archivedYears?.[year]?'?action=unarchive':''),{
      method:'POST',headers:{'Content-Type':'application/json','X-Study-Account':document.documentElement.dataset.account},
      body:JSON.stringify({year,expectedRevision:baseRevision})
    });
    if(!res.ok)throw Error('归档操作未完成，请检查同步版本与容量');
    await syncNow();
    toast('已更新归档','ok');
  }catch(e){toast(e.message,'err');}
  finally{button.disabled=false;}
}
/* =========================================================
 * 设置与数据页：分组清晰、容量透明、备份恢复与安全确认突出
 * =======================================================*/
import { $, esc, dstr, fmtCn, toast } from '../core/util.js';
import { allMistakes } from '../core/mistakes.js';
import { state, ui, storageStatus, save, warnSize } from '../core/store.js';
import { globalStats, totalMinutes, totalStudyDays } from '../core/stats.js';
import { getTheme } from '../ui/theme.js';
import { readLastBackup, fmtBackupTime } from '../features/backup.js';
import { validWeights,replayHistory,fsrsSettings, MAX_FSRS_CARD_DAYS } from '../core/review/fsrs.js';
import { runFullBackup, openBackupRestore } from '../features/backup/index.js';

let storageStatsRun = 0;

function renderSettings() {
  delete $('#view-settings').dataset.dirty;
  const fsrs = fsrsSettings(state.settings);
  const lastSync = Number(localStorage.getItem('study-tracker/last-sync')) || 0;
  var g = globalStats();
  var s = state.settings;
  var theme = getTheme();
  var lastBackup = readLastBackup();
  var backupText = lastBackup ? fmtBackupTime(lastBackup) : '还没有备份过';

  $('#view-settings').innerHTML =
    '<div class="page-head"><div><h1>设置与数据</h1>' +
    '<div class="sub">管理外观、学习目标、FSRS 复习调度、多端同步及完整数据备份。</div></div>' +
    '<div class="head-actions">'+bookmark()+'</div></div>' +

    (storageStatus.failed ? '<div class="card danger-zone" role="alert" style="margin-bottom:16px"><h3>本地数据读取失败</h3><p class="help" style="margin:8px 0">已暂停普通写入。请先保存原始数据，再导入有效备份。若浏览器禁用了存储，请先恢复访问权限并刷新。</p>' +
      (storageStatus.raw !== null ? '<button class="btn danger" data-act="export-raw">导出原始数据</button>' : '') + '</div>' : '') +

    '<div class="settings-section-title">基础设置与外观</div>' +
    '<div class="settings-grid" style="margin-top:0">' +
      '<div class="card"><div class="card-h"><h3>学习目标</h3></div>' +
        '<div class="form-grid">' +
          '<label class="field"><b>每日目标课时数</b>' +
            '<input type="number" id="setGoal" min="1" max="50" value="' + s.dailyGoal + '"></label>' +
          '<label class="field"><b>目标日期（可选）</b>' +
            '<input type="date" id="setTarget" value="' + esc(examDate(s)) + '"></label>' +
          '<div class="help">设置目标日期后，首页与学习计划会显示倒计时提醒。</div>' +
          '<div><button class="btn blue" data-act="save-settings">保存设置</button></div>' +
        '</div>' +
      '</div>' +

      '<div class="card"><div class="card-h"><h3>外观与主题</h3></div>' +
        '<div class="form-grid">' +
          '<div class="theme-row">' +
            '<button class="theme-opt ' + (theme === 'dark' ? 'on' : '') + '" data-act="set-theme" data-theme-val="dark" aria-pressed="' + (theme === 'dark') + '">' +
              '<span class="theme-swatch dark"></span>' +
              '<span><span class="to-t">深色模式</span><br><span class="to-s">低眩光深色工作台</span></span>' +
            '</button>' +
            '<button class="theme-opt ' + (theme === 'light' ? 'on' : '') + '" data-act="set-theme" data-theme-val="light" aria-pressed="' + (theme === 'light') + '">' +
              '<span class="theme-swatch light"></span>' +
              '<span><span class="to-t">浅色模式</span><br><span class="to-s">清爽纸面高可读性</span></span>' +
            '</button>' +
          '</div>' +
          '<div class="help">选择后立即生效，也可在页面顶部工具栏一键切换；主题偏好仅保存在本设备，不受清空数据影响。</div>' +
        '</div>' +
      '</div>' +
    '</div>' +

    '<div class="settings-section-title">复习调度与云端同步</div>' +
    '<div class="settings-grid" style="margin-top:0">' +
      '<div class="card"><div class="card-h"><h3>复习与 FSRS</h3><span class="hint">默认固定间隔</span></div>' +
        '<div class="form-grid">' +
          '<label class="field"><b>算法与错题复习调度</b><select id="setReviewMode">' +
            '<option value="fixed"' + (fsrs.mode === 'fixed' ? ' selected' : '') + '>固定间隔（1 / 3 / 7 / 14 / 30 天）</option>' +
            '<option value="fsrs"' + (fsrs.mode === 'fsrs' ? ' selected' : '') + '>FSRS 智能复习</option></select></label>' +
          '<div id="fsParams" '+(fsrs.mode==='fsrs'?'':'hidden')+'><div class="form-grid">'+
          '<label><input type="checkbox" id="easyDays" '+(fsrs.easyDays?'checked':'')+'> 避开计划休息日</label>'+
          '<label><input type="checkbox" id="loadBalance" '+(fsrs.loadBalance?'checked':'')+'> 均衡每日负荷</label>'+
          '<label>每日复习上限（0 不限）<input type="number" min="0" max="500" id="reviewLimit" value="'+fsrs.dailyReviewLimit+'"></label>'+
          '<label>复习排序<select id="reviewSort">'+[['due','到期顺序'],['retrievability-desc','高回忆率优先'],['overdueness','逾期比例']].map(([v,l])=>'<option value="'+v+'" '+(v===fsrs.sortMode?'selected':'')+'>'+l+'</option>').join('')+'</select></label>'+
          '<label><input type="checkbox" id="setFuzz" '+(fsrs.enableFuzz?'checked':'')+'> FSRS 间隔微扰 · 分散集中到期的复习</label>' +
          '<div class="row"><label class="field"><b>目标记忆保持率</b><input type="number" id="setRetention" min="0.7" max="0.98" step="0.01" value="' + fsrs.requestRetention + '"></label>' +
            '<label class="field"><b>最大间隔（天）</b><input type="number" id="setMaxInterval" min="1" max="' + MAX_FSRS_CARD_DAYS + '" value="' + fsrs.maximumInterval + '"></label></div>' +
          '<details><summary>高级 FSRS 参数与历史初始化</summary>'+
          '<label>个人 FSRS 参数（可选）<textarea id="fsWeights" rows="2">'+esc(fsrs.weights?.join(', ')||'')+'</textarea></label>'+
          '<button class="btn" id="replayHistory">从现有复习历史初始化 FSRS 状态</button>'+
          '</details></div></div>'+
          '<div><button class="btn blue" id="saveReviewSettings">保存复习设置</button></div>' +
          '<div class="help">仅在主动切换后启用 FSRS；评分时展示下次复习日期、间隔、稳定度与难度，支持安全撤销。</div>' +
        '</div>' +
      '</div>' +

      '<div class="card"><div class="card-h"><h3>同步与账号</h3></div>' +
        '<div class="help">同一账号自动同步课程进度、每日任务、时长笔记、算法与错题记录。网络不稳定时会自动重试。离线修改保存在本机，联网后自动合并。' + (lastSync ? '<br>最近成功同步：<b>' + fmtBackupTime(lastSync) + '</b>' : '') + '<br>' +
        '本地文件、文件夹授权与主题偏好保留在当前设备。微信读书只读 API Key 仅存于账号云端，不进入备份文件。</div>' +
        '<div class="plan-actions" style="justify-content:flex-start">' +
          '<button id="historyList" class="btn">云端历史版本</button>' +
          '<button id="installApp" class="btn">添加到桌面</button>' +
          '<button id="oldConflict" class="btn sm ghost" ' + (ui.hasSyncBackup ? '' : 'hidden') + '>下载上次冲突的两份备份</button>' +
        '</div>' +
      '</div>' +
    '</div>' +

    '<div class="settings-section-title">数据容量、备份与恢复</div>' +
    '<div class="settings-grid" style="margin-top:0">' +
      '<div class="card"><div class="card-h"><h3>数据存储与容量</h3><button class="btn sm ghost" id="storageRefresh">刷新统计</button></div>' + archiveControls() + '<p id="attachmentUsage"></p><button class="btn" id="cleanImages">清理超过一天的未引用图片</button>' +
          '<div class="kv"><span>课程数量</span><b>' + g.courses + ' 门</b></div>' +
          '<div class="kv"><span>已完成 / 课时总数</span><b>' + g.done + ' / ' + g.total + ' 节（' + g.pct + '%）</b></div>' +
          '<div class="kv"><span>累计学习天数 / 时长</span><b>' + totalStudyDays() + ' 天 · ' + totalMinutes() + ' 分钟</b></div>' +
          '<div class="kv"><span>数据创建于</span><b>' + (state.createdAt ? fmtCn(dstr(new Date(state.createdAt))) : '-') + '</b></div>' +
        '<div id="snapshotSize" class="help"></div>'+
        '<div id="storageStatsBody" class="storage-stats"><p class="help">正在统计本地与云端占用…</p></div>' +
        '<p class="help" style="margin-top:10px">本地占用来自浏览器实际存储；云端大小按当前账号记录和附件估算，不含密钥。</p>' +
      '</div>' +

      '<div class="form-grid">' +
        '<div class="card"><div class="card-h"><h3>备份与恢复中心</h3><span class="hint">SHA-256 完整性校验</span></div>' +
          '<div class="form-grid">' +
            '<div class="row"><button class="btn primary" id="fullBackupBtn">下载完整 ZIP 备份</button><button class="btn" id="backupRestoreBtn">从 ZIP 恢复…</button><button class="btn" data-bd="settings">百度网盘</button><button class="btn" data-bd="upload">同步至百度网盘</button><button class="btn" data-bd="history">网盘备份历史</button></div>' +
            '<div class="help">包含学习记录、历史版本、健康日报、Anki 快照、微信读书缓存（不含 API Key）、错题中心、FSRS、计划与报告。恢复采用向导流程，先校验清单、自动保存恢复前安全快照，再执行事务写入。</div>' +
          '</div>' +
          '<details class="settings-compat"><summary>兼容格式（JSON / Markdown）</summary>'+
          '<div class="form-grid">' +
          '<label class="btn blue file-btn">合并本地备份<input id="mergeFile" type="file" accept=".json,application/json" hidden></label>' +
            '<div class="row">' +
              '<button class="btn blue" data-act="export-json">下载 JSON 备份</button>' +
              '<button class="btn" data-act="export-md">导出 Markdown 总结</button>' +
            '</div>' +
            '<label class="btn file-btn" style="justify-content:center">恢复备份（导入 JSON）<input type="file" id="importFile" accept=".json,application/json"></label>' +
            '<div class="help">上次备份：<b>' + backupText + '</b>。导入 JSON 将覆盖当前账号学习数据，建议先导出备份。</div>' +
          '</div>' +
          '</details>'+
        '</div>' +

      '</div>' +
    '</div>' +

    '<div class="settings-section-title">使用帮助与危险操作</div>' +
    '<div class="settings-grid" style="margin-top:0">' +
      '<details class="card"><summary>快速上手</summary>' +
        '<div class="help" style="line-height:1.9">' +
          '1. 在「课程库」添加课程，支持粘贴 B 站链接导入选集或批量粘贴目录；<br>' +
          '2. 每日在「今日学习」启动专注计时、勾选任务、记录时长与笔记；<br>' +
          '3. 在「错题中心」与「算法刷题」使用 FSRS 调度或导出 Anki APKG；<br>' +
          '4. 使用快捷键 Ctrl / Cmd + K 随时全文检索课程、笔记与题解；<br>' +
          '5. 定期导出完整 ZIP 备份，换设备前确认顶部显示「已同步」。' +
        '</div>' +
      '</details>' +

      '<div class="card danger-zone"><div class="card-h"><h3>危险操作</h3><span class="tag bad">谨慎执行</span></div>' +
        '<div class="form-grid">' +
          '<button class="btn" data-act="load-demo">载入示例课程与记录（会覆盖当前数据）</button>' +
          '<button class="btn danger" data-act="clear-all">清空全部学习数据</button>' +
          '<div class="help">上述操作会同步覆盖当前账号的学习记录，执行前会弹窗二次确认，请务必先导出完整备份。</div>' +
        '</div>' +
      '</div>' +
    '</div>';
  setTimeout(hydrateStorageStats, 60);
}

async function hydrateStorageStats() {
  const box = document.getElementById('storageStatsBody');
  const info=document.getElementById('attachmentUsage');
  if (!box) return;
  const token = ++storageStatsRun;
  const sizeBox=document.getElementById('snapshotSize');
  if(sizeBox&&window.CompressionStream){
    const gzip=new Blob([JSON.stringify(state)]).stream().pipeThrough(new CompressionStream('gzip'));
    new Response(gzip).blob().then(blob=>{
      if(token!==storageStatsRun)return;
      const pct=blob.size/18000;
      if(pct>=80)warnSize();
      sizeBox.innerHTML='<p>学习快照压缩估算 · '+(blob.size/1e6).toFixed(3)+' / 1.8 MB（'+pct.toFixed(1)+'%）</p>'+
        '<progress aria-label="快照容量" value="'+Math.min(100,pct)+'" max="100"></progress>'+
        (pct>85?'<b class="tag bad">建议导出完整备份并归档清理</b>':pct>70?'<b class="tag gold">容量已超过 70%，请留意备份</b>':'');
    }).catch(()=>{sizeBox.textContent='暂时无法估算压缩大小';});
  }
  const lastSync = Number(localStorage.getItem('study-tracker/last-sync')) || 0;
  let localBytes = 0, keys = 0;
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); localBytes += (k.length + (localStorage.getItem(k) || '').length) * 2; keys++; } } catch { /* 忽略 */ }
  const byteLen = s => { try { return new TextEncoder().encode(s).length; } catch { return String(s || '').length; } };
  const stateBytes = byteLen(JSON.stringify(state));
  const ankiCounts = state.algo?.problems?.length || 0;
  let usage = null, quota = null, indexedText = '暂不可用';
  try { if (navigator.storage?.estimate) { const est = await navigator.storage.estimate(); usage = est.usage; quota = est.quota; indexedText = (usage / 1048576).toFixed(2) + ' MB' + (quota ? ' / ' + (quota / 1048576).toFixed(0) + ' MB' : ''); } } catch { /* 忽略 */ }
  let cloud = null, cloudErr = '';
  try {
    const res = await fetch('/api/backup?summary=1', { headers:{'X-Study-Account':document.documentElement.dataset.account}, cache: 'no-store', credentials: 'same-origin' });
    if (res.ok) { cloud = await res.json(); } else cloudErr = res.status === 401 ? '登录状态已失效' : '暂时无法连接，请刷新统计';
  } catch { cloudErr = '暂时无法读取云端备份数据'; }
  if (token !== storageStatsRun) return;
  if(info)info.textContent=cloud?'图片 '+cloud.attachmentsCount+' 张 · '+(cloud.attachmentsBytes/1048576).toFixed(2)+' / '+(cloud.attachmentsQuota/1048576)+' MB':'图片用量暂不可用';
  const mods = cloud || {};
  const wr = mods.weread || {};
  const rows = [
    ['本地 localStorage 占用', (localBytes / 1024).toFixed(1) + ' KB', '共 ' + keys + ' 个键'],
    ['本地学习数据 JSON 大小', (stateBytes / 1024).toFixed(1) + ' KB', '课程 ' + state.courses.length + ' 门 · 记录 ' + Object.keys(state.days).length + ' 天'],
    ['IndexedDB / 浏览器已用', indexedText, usage == null ? '浏览器未提供估算' : '含本地文件与缓存'],
    ['云端数据估算', cloud ? ((cloud.totalApproxBytes) / 1024).toFixed(1) + ' KB' : '暂不可用', cloudErr || ('历史版本 ' + mods.historyCount + ' 个')],
    ['云端学习记录版本', cloud && mods.study ? ('第 ' + mods.study.revision+' 版') : '暂不可用', cloud && mods.study && mods.study.updatedAt ? fmtBackupTime(mods.study.updatedAt) : '无云端记录'],
    ['云端历史版本数量', cloud ? String(mods.historyCount) : '暂不可用', '最多保留最近 31 个版本'],
    ['健康日报数量', cloud ? String(mods.healthCount) + ' 天' : '暂不可用', cloud ? '来自当前账号云端' : '需登录并联网'],
    ['Anki 统计快照', cloud ? (mods.anki?.available ? '可用' : '暂无') : '暂不可用', cloud && mods.anki?.available ? ('采集于 ' + fmtBackupTime(mods.anki.collected)) : '尚未同步'],
    ['微信读书书架 / 缓存笔记', cloud ? (wr.connected ? wr.shelfCount + ' 本 / ' + wr.notesCount + ' 本缓存' : (wr.connected === false ? '未连接' : '暂不可用')) : '暂不可用', cloud && wr.connected ? ('划线想法分块 ' + wr.chunksCount + ' 个 · 进度 ' + wr.progressCount + ' 本') : ''],
    ['本地错题中心', allMistakeCount() + ' 道', '含算法题 ' + ankiCounts + ' 道与自定义错题'],
    ['最新备份时间', readLastBackup() ? fmtBackupTime(readLastBackup()) : '还没有备份过', '备份按钮/完整 ZIP 都会更新'],
    ['最近成功同步', lastSync ? fmtBackupTime(lastSync) : '尚未记录', '本地/云端自动同步']
  ];
  box.innerHTML = rows.map(r => `<div class="kv"><span>${esc(r[0])}</span><b>${esc(r[1])}</b><small>${esc(r[2] || '')}</small></div>`).join('');
}
function allMistakeCount() { try { return allMistakes(state).length; } catch { return 0; } }
document.getElementById('view-settings').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.id === 'saveReviewSettings') {
    const mode = document.getElementById('setReviewMode')?.value === 'fsrs' ? 'fsrs' : 'fixed';
    if(mode==='fixed'){
      state.settings.fsrs={...state.settings.fsrs,mode};
      if(save()){toast('已使用固定间隔复习','ok');renderSettings();}
      return;
    }
    const retention = Number(document.getElementById('setRetention')?.value);
    const maxInterval = Number(document.getElementById('setMaxInterval')?.value);
    if (!Number.isFinite(retention) || retention < 0.7 || retention > 0.98) { toast('目标记忆保持率需在 0.70 到 0.98 之间', 'err'); return; }
    if (!Number.isInteger(maxInterval) || maxInterval < 1 || maxInterval > MAX_FSRS_CARD_DAYS) { toast('最大间隔需为 1 到 ' + MAX_FSRS_CARD_DAYS + ' 的整数天', 'err'); return; }
    const raw=document.getElementById('fsWeights').value.trim();
    const weights=raw.replace(/^\[|\]$/g,'').split(/[,\s]+/).map(Number);
    const dailyReviewLimit=document.getElementById('reviewLimit').valueAsNumber;
    if(raw&&!validWeights(weights))return toast('请输入 17、19 或 21 个有效参数','err');
    if(!Number.isInteger(dailyReviewLimit)||dailyReviewLimit<0||dailyReviewLimit>500)return toast('请输入 0 到 500 的整数','err');
    state.settings.fsrs = {dailyReviewLimit,sortMode:document.getElementById('reviewSort').value,easyDays:document.getElementById('easyDays').checked,loadBalance:document.getElementById('loadBalance').checked,...(raw?{weights}:{}), mode, requestRetention: retention, maximumInterval: maxInterval, enableFuzz: document.getElementById("setFuzz").checked };
    if (save()) { toast('已启用 FSRS 智能复习', 'ok'); renderSettings(); }
    return;
  }
  if (b.id === 'fullBackupBtn') { runFullBackup(); return; }
  if (b.id === 'backupRestoreBtn') { openBackupRestore(); return; }
  if(b.id==='replayHistory'){
    const rows=replayHistory(state);
    if(!rows.length)return toast('没有可初始化的复习记录');
    return askConfirm('初始化 '+rows.length+' 条调度？','按已记录的复习日期和结果回放。保留原始历史，跳过已有调度。',()=>{
      for(const {item,fsrs} of rows)if(!item.fsrs?.card)item.fsrs=fsrs;
      if(save())toast('已初始化复习调度','ok');
    },'初始化');
  }
  if(b.id==='cleanImages'){
    fetch('/api/attachments?orphans',{method:'DELETE',headers:{'X-Study-Account':document.documentElement.dataset.account}})
      .then(r=>r.json()).then(r=>{toast(Number.isInteger(r.removed)?'已清理 '+r.removed+' 张图片':'清理失败');hydrateStorageStats();}).catch(()=>toast('请联网后重试'));
    return;
  }
  if(b.dataset.freeze){archiveYear(b);return;}
  if (b.id === 'storageRefresh') { hydrateStorageStats(); return; }
});
export {
  renderSettings
};

document.getElementById('view-settings').addEventListener('change',e=>{
  if(e.target.id==='setReviewMode')$('#fsParams').hidden=e.target.value!=='fsrs';
});
