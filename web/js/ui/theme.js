/* =========================================================
 * 深色 / 浅色主题切换（含顶部栏快捷按钮与 theme-color 同步）
 * =======================================================*/
import { THEME_KEY } from '../core/config.js';
import { $, $$, toast } from '../core/util.js';
import { icon } from '../core/icons.js';

function getTheme() {
  var t = document.documentElement.getAttribute('data-theme');
  return t === 'light' ? 'light' : 'dark';
}

function syncThemeToggle() {
  var t = getTheme();
  var btn = $('#topThemeToggle');
  if (btn) {
    btn.innerHTML = icon(t === 'light' ? 'moon' : 'sun');
    var label = t === 'light' ? '切换到深色模式' : '切换到浅色模式';
    btn.title = label;
    btn.setAttribute('aria-label', label);
  }
  var mc = document.querySelector('meta[name="theme-color"]');
  if (mc) mc.setAttribute('content', t === 'light' ? '#F6F8FB' : '#0F1117');
}

function setTheme(t) {
  t = t === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', t);
  try { localStorage.setItem(THEME_KEY, t); } catch (_e) { /* 隐私模式忽略 */ }
  $$('.theme-opt').forEach(function (b) {
    b.classList.toggle('on', b.getAttribute('data-theme-val') === t);
    b.setAttribute('aria-pressed', b.getAttribute('data-theme-val') === t ? 'true' : 'false');
  });
  syncThemeToggle();
  toast(t === 'light' ? '已切换为浅色主题' : '已切换为深色主题');
}

function toggleTheme() {
  setTheme(getTheme() === 'light' ? 'dark' : 'light');
}

export {
  getTheme, setTheme, toggleTheme, syncThemeToggle
};
