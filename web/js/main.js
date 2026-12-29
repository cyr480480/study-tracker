import './features/obsidian/pull.js';
import {bindEditors} from './ui/md-editor.js';
import {clipRoute} from './features/ai-bridge.js';
import {bindChartTooltip} from './core/charts.js';
import './features/attachments.js';
import './features/math.js';
/* =========================================================
 * 启动入口：参数、主题、侧栏、示例数据、首屏渲染
 * 由 legacy/split.mjs 从原 app.js 按行切分而来，函数体未改写
 * =======================================================*/
import './events.js';
import './features/history.js';
import './features/search.js';
import {openModal,closeModal} from './ui/modal.js';
import { syncThemeToggle } from './ui/theme.js';
document.getElementById('morePages').onclick=()=>{
  openModal({title:'全部页面',body:'<div class="mobile-links">'+
    [...document.querySelectorAll('#nav a')].map(a=>{
      const ic=a.querySelector('.ni')?.innerHTML||'';
      return '<a class="btn mobile-nav-item" href="'+a.hash+'"><span class="ni">'+ic+'</span><span>'+a.title+'</span></a>';
    }).join('')+'</div>',
    foot:'<button class="btn" data-act="close-modal">关闭</button>'});
  document.querySelectorAll('.mobile-links a').forEach(a=>{a.onclick=closeModal;});
};
import { toast } from './core/util.js';
import { THEME_KEY } from './core/config.js';
import { ui, storageStatus, readyStorage } from './core/store.js';
import { loadSidebar, initSidebarResize } from './ui/sidebar.js';
import { render } from './ui/shell.js';
import { startSync } from './features/sync.js';
import { startMigration } from './features/migrate.js';
import { obsBuild } from './features/obsidian/build.js';
import { obsZip } from './features/obsidian/zip.js';
import { obsRestoreHandle } from './features/obsidian/state.js';
import { renderObsidian } from './features/obsidian/view.js';

/* ---------------- 启动 ---------------- */
var params = {};
(location.search || '').replace(/^\?/, '').split('&').forEach(function (kv) {
  if (!kv) return;
  var p = kv.split('=');
  params[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || '');
});

// 调试用：?debug=1 时把生成器暴露出来，方便本地核对 Markdown 内容
if (params.debug === '1' && window) window.__obs = { build: obsBuild, zip: obsZip };

// 主题：优先用已保存的选择；没有则跟随系统（截图/演示可用 ?theme=light 强制）
(function initTheme() {
  var t = '';
  try { t = localStorage.getItem(THEME_KEY) || ''; } catch (_e) { t = ''; }
  if (params.theme === 'light' || params.theme === 'dark') t = params.theme;
  if (t !== 'light' && t !== 'dark') {
    t = (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) ? 'light' : 'dark';
  }
  document.documentElement.setAttribute('data-theme', t);
  syncThemeToggle();
})();
const shortcut = document.getElementById('searchShortcut');
if (shortcut && /Mac|iPhone|iPad/.test(navigator.platform)) {
  shortcut.textContent = '⌘K';
  document.getElementById('siteSearch').title = '全站搜索 ⌘K';
}
loadSidebar();
initSidebarResize();

// 恢复上次授权的 Obsidian 仓库句柄（失败则下次进页面手动选）
obsRestoreHandle().then(function () {
  if (ui.view === 'obsidian') renderObsidian();
});

bindEditors();
readyStorage().then(()=>{
const banner=document.createElement('div');
banner.className='card';
banner.setAttribute('role','status');
banner.textContent='离线模式 · 修改保存在本机，联网后自动合并同步';
function network(){banner.hidden=navigator.onLine&&!document.documentElement.dataset.offline;}
window.addEventListener('offline',network);
window.addEventListener('study-connected',network);
window.addEventListener('online',()=>{delete document.documentElement.dataset.offline;network();});
document.querySelector('main')?.prepend(banner);
network();
if (storageStatus.failed) {
  location.hash = '#/settings';
} else if (storageStatus.duplicates) {
  toast('已为 ' + storageStatus.duplicates + ' 个重复课时分配独立 ID，建议立即备份');
}
render();
startMigration(startSync());
clipRoute();window.addEventListener('hashchange',clipRoute);
});

bindChartTooltip(document);

function showUpdate(){
  if(document.getElementById('updateSite'))return;
  const note=document.createElement('aside');
  note.id='updateSite';
  note.className='card';
  note.setAttribute('role','alert');
  note.innerHTML='站点已更新到新版本，点击刷新即可恢复。 <button type="button" class="btn primary">刷新</button>';
  note.querySelector('button').onclick=()=>location.reload();
  document.body.append(note);
}
window.addEventListener('study-chunk-error',showUpdate);
window.addEventListener('unhandledrejection',event=>{
  if(/dynamically imported module|module script|chunk-.*\.js/i.test(event.reason?.message)){
    event.preventDefault();showUpdate();
  }
});
