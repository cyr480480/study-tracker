// V19.0 全站截图采集：node tests/v19-shots.mjs <输出目录> [--quick]
// 浅色/深色 × 桌面/半屏/平板/手机，逐页截图并记录横向溢出，供优化前后对比。
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, mockWeRead } from './v19-fixture.mjs';

const outDir = path.resolve(process.argv[2] || 'tests/screenshots/v19');
const quick = process.argv.includes('--quick');
const only = (process.argv.find(a => a.startsWith('--pages=')) || '').slice(8).split(',').filter(Boolean);
fs.mkdirSync(outDir, { recursive: true });
const PAGES = [
  ['today', '#/today'], ['courses', '#/courses'], ['exam', '#/exam?subject=math'], ['plan', '#/plan'], ['algo', '#/algo'],
  ['mistakes', '#/mistakes'], ['anki', '#/anki'], ['weread', '#/weread'], ['library', '#/library'], ['records', '#/records'],
  ['health', '#/health'], ['analytics', '#/analytics'], ['annual', '#/annual'], ['obsidian', '#/obsidian'], ['settings', '#/settings']
].filter(p => !only.length || only.includes(p[0]));
const PROFILES = quick
  ? [{ name: 'desktop-light', w: 1440, h: 900, theme: 'light' }, { name: 'mobile-light', w: 390, h: 844, theme: 'light', mobile: true }]
  : [
    { name: 'desktop-light', w: 1440, h: 900, theme: 'light' },
    { name: 'desktop-dark', w: 1440, h: 900, theme: 'dark' },
    { name: 'half-light', w: 960, h: 900, theme: 'light' },
    { name: 'tablet-light', w: 820, h: 1180, theme: 'light', mobile: true },
    { name: 'mobile-light', w: 390, h: 844, theme: 'light', mobile: true },
    { name: 'mobile-dark', w: 390, h: 844, theme: 'dark', mobile: true }
  ];
const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(fs.existsSync);
const { server, origin } = await startServer();
const browser = await chromium.launch({ executablePath: chrome, headless: true });
const report = [];
const errors = [];
try {
  for (const p of PROFILES) {
    const ctx = await browser.newContext({ viewport: { width: p.w, height: p.h }, deviceScaleFactor: 1, isMobile: !!p.mobile, hasTouch: !!p.mobile, colorScheme: p.theme });
    await ctx.addInitScript(t => { try { localStorage.setItem('study-tracker/theme', t); } catch { /* 忽略 */ } }, p.theme);
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(p.name + ' ' + (e.stack || e)));
    await mockWeRead(page);
    await page.goto(origin + '/#/today');
    await page.waitForSelector('.view.on', { timeout: 15000 });
    for (const [name, hash] of PAGES) {
      await page.evaluate(h => { location.hash = h; }, hash);
      await page.waitForFunction(n => document.querySelector('.view.on')?.id === 'view-' + n, name, { timeout: 10000 });
      await page.waitForTimeout(name === 'weread' || name === 'anki' || name === 'health' || name === 'analytics' || name === 'annual' ? 1400 : 500);
      await page.evaluate(() => window.scrollTo(0, 0));
      const info = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const off = [];
        for (const el of document.querySelectorAll('.view.on *, .topbar *, #cloudPanel *')) {
          const r = el.getBoundingClientRect();
          if (r.width && r.right > vw + 1 && getComputedStyle(el).position !== 'fixed') {
            let scrollParent = el.parentElement, clipped = false;
            while (scrollParent && scrollParent !== document.body) { const o = getComputedStyle(scrollParent).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') { clipped = true; break; } scrollParent = scrollParent.parentElement; }
            if (!clipped) off.push((el.className && String(el.className).slice(0, 40)) || el.tagName);
          }
        }
        const side = document.querySelector('#sidebar').getBoundingClientRect().right;
        const main = document.querySelector('#main').getBoundingClientRect().left;
        return { side, main, covered: main < side - 1, docW: document.documentElement.scrollWidth, vw, overflow: document.documentElement.scrollWidth > vw + 1, offenders: [...new Set(off)].slice(0, 8), height: document.documentElement.scrollHeight };
      });
      report.push({ profile: p.name, page: name, ...info });
      await page.screenshot({ path: path.join(outDir, p.name + '-' + name + '.png'), fullPage: true });
    }
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}
fs.writeFileSync(path.join(outDir, 'shots-report.json'), JSON.stringify({ generatedAt: new Date().toISOString(), errors, report }, null, 2));
const bad = report.filter(r => r.overflow);
console.log('截图 ' + report.length + ' 张，横向溢出 ' + bad.length + ' 处，页面异常 ' + errors.length + ' 条');
for (const b of bad) console.log('  溢出', b.profile, b.page, b.docW + '>' + b.vw, b.offenders.join(' | '));
for (const e of errors.slice(0, 5)) console.log('  异常', e.slice(0, 300));

const covered = report.filter(r=>r.covered);
console.log('侧栏遮挡',covered.length);
if(covered.length||bad.length||errors.length) process.exitCode=1;
