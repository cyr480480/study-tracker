// V18.2 P2：半屏课程卡原始场景布局矩阵。
// 在本地内存数据库 + 本机 Chrome/Edge 运行，不访问线上、不读真实学习记录。
// 覆盖 20 个视口宽度、侧栏展开/收起、手机导航、明暗主题、OS 缩放(deviceScaleFactor)
// 与浏览器缩放(等效 CSS 视口缩小)，并对按钮矩形做重叠/越界检测，输出分类截图与 JSON 报告。
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import worker from '../dist/server/index.js';
import { fixture } from './db.mjs';

const env = fixture(), errors = [];
const server = createServer(async (req, res) => {
  const body = []; for await (const part of req) body.push(part);
  const request = new Request(origin + req.url, {
    method: req.method,
    headers: { ...req.headers, 'oai-authenticated-user-id': 'layout-account' },
    body: body.length ? Buffer.concat(body) : undefined
  });
  const out = await worker.fetch(request, env);
  res.writeHead(out.status, Object.fromEntries(out.headers));
  res.end(Buffer.from(await out.arrayBuffer()));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
const realFetch = globalThis.fetch;

const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(fs.existsSync);
assert.ok(chrome, '未找到本机 Chrome 或 Edge');
const browser = await chromium.launch({ executablePath: chrome, headless: true });

const outDir = path.resolve('tests/screenshots/v182-layout');
const shotDirs = { desktop: path.join(outDir, '侧栏展开'), collapsed: path.join(outDir, '侧栏收起'), mobile: path.join(outDir, '手机导航'), zoom: path.join(outDir, '缩放'), dark: path.join(outDir, '深色主题') };
for (const d of Object.values(shotDirs)) fs.mkdirSync(d, { recursive: true });
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'study-v182-layout-'));

const LONG_TITLE = 'Python+FastAPI+LangGraph多Agent搭建企业级AI应用';
const EPISODES = Array.from({ length: 193 }, (_, i) => ({ id: 'ep-' + i, title: '第' + String(i + 1).padStart(3, '0') + '讲 章节内容', done: false }));
const seedState = {
  schema: 2, createdAt: Date.now() - 86400000 * 10,
  settings: { dailyGoal: 3, targetDate: '2027-01-10' },
  courses: [{
    id: 'c-long', title: LONG_TITLE, platform: 'bilibili',
    url: 'https://www.bilibili.com/video/BV1layouttest', note: '每晚学习 1 小时，周末复盘，注意 Agent 编排与状态持久化',
    color: '#4f8ff7', createdAt: Date.now() - 86400000 * 5, episodes: EPISODES
  }],
  days: {}, resources: [], tasks: [], examLogs: [], mistakes: [], algo: { problems: [], history: [] }
};
const seed = await realFetch(origin + '/api/study', {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json', 'X-Study-Account': 'layout-account' },
  body: JSON.stringify({ revision: 0, state: seedState })
});
assert.equal(seed.status, 200, '种子数据写入失败 ' + (await seed.text()));

// 20 个宽度矩阵：覆盖手机、半屏、平板、桌面宽屏；含 820/821 响应式断点两侧。
const widths = [320, 360, 375, 390, 414, 480, 520, 560, 600, 640, 720, 768, 820, 821, 900, 960, 1024, 1100, 1280, 1366, 1920];
const results = [];
const failures = [];

async function inspect(page) {
  return page.evaluate(() => {
    const rect = el => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height }; };
    const overlap = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
    const top = document.querySelector('#view-courses .course-top');
    if (!top) return { error: 'course-top 不存在' };
    const tr = rect(top);
    const title = top.querySelector('.c-title');
    const meta = top.querySelector('.c-meta');
    const progress = top.querySelector('.c-progress');
    const acts = top.querySelector('.c-acts');
    const headRight = top.querySelector('.c-head-right');
    const buttons = [...(acts ? acts.querySelectorAll('.btn') : [])].map(b => ({
      act: b.getAttribute('data-act') || (b.tagName === 'A' ? 'link-course' : ''),
      text: (b.textContent || '').trim(), ...rect(b),
      displayed: getComputedStyle(b).display !== 'none' && getComputedStyle(b).visibility !== 'hidden'
    }));
    const visibleButtons = buttons.filter(b => b.displayed && b.w > 0 && b.h > 0);
    const problems = [];
    if (!title) problems.push('缺少课程名元素');
    if (title && title.textContent !== 'Python+FastAPI+LangGraph多Agent搭建企业级AI应用') problems.push('课程名被截断或改写');
    if (title && title.scrollWidth > title.clientWidth + 1) problems.push('课程名发生溢出裁剪');
    const titleRect = title ? rect(title) : null;
    const metaRect = meta ? rect(meta) : null;
    const progressRect = progress ? rect(progress) : null;
    for (const b of visibleButtons) {
      const br = b;
      if (titleRect && overlap(titleRect, br)) problems.push('按钮与课程名重叠：' + b.text);
      if (metaRect && overlap(metaRect, br)) problems.push('按钮与元信息重叠：' + b.text);
      if (progressRect && overlap(progressRect, br)) problems.push('按钮与进度条重叠：' + b.text);
      if (br.left < tr.left - 1 || br.right > tr.right + 1) problems.push('按钮超出卡片边界：' + b.text);
      if (br.right > innerWidth + 1) problems.push('按钮超出视口：' + b.text);
    }
    for (let i = 0; i < visibleButtons.length; i++) {
      for (let j = i + 1; j < visibleButtons.length; j++) {
        if (overlap(visibleButtons[i], visibleButtons[j])) problems.push('按钮互相重叠：' + visibleButtons[i].text + ' / ' + visibleButtons[j].text);
      }
    }
    // 关键按钮必须保留（打开课程链接在窄屏按设计隐藏，已在元信息中保留）。
    const requiredActs = ['ep-add', 'course-edit', 'course-local', 'course-done', 'course-more'];
    const actsSet = new Set(buttons.map(b => b.act));
    for (const a of requiredActs) if (!actsSet.has(a)) problems.push('缺少操作按钮：' + a);
    if (headRight && headRight.scrollWidth > headRight.clientWidth + 2) problems.push('操作区横向溢出');
    if (top.scrollWidth > top.clientWidth + 2) problems.push('卡片头部横向溢出');
    if (document.documentElement.scrollWidth > innerWidth + 1) problems.push('页面出现横向滚动');
    const main = document.querySelector('.main');
    if (main && main.scrollWidth > main.clientWidth + 2) problems.push('主区域横向溢出');
    const sidebar = document.querySelector('#sidebar');
    const sideW = sidebar ? rect(sidebar).w : 0;
    const nav = document.querySelector('#nav');
    return {
      problems: [...new Set(problems)],
      innerWidth, docScrollWidth: document.documentElement.scrollWidth,
      card: tr, title: titleRect, sideW,
      navVisible: !!(nav && getComputedStyle(nav).display !== 'none'),
      buttons: buttons.map(b => ({ act: b.act, text: b.text, w: Math.round(b.w), h: Math.round(b.h), displayed: b.displayed })),
      visibleButtonCount: visibleButtons.length,
      titleScrollWidth: title ? title.scrollWidth : 0, titleClientWidth: title ? title.clientWidth : 0,
      text: (document.querySelector('#view-courses .course') || {}).textContent || ''
    };
  });
}

async function runCase(cfg) {
  const context = await browser.newContext({
    viewport: { width: cfg.width, height: cfg.height || 900 },
    deviceScaleFactor: cfg.dsf || 1,
    isMobile: !!cfg.mobile, hasTouch: !!cfg.mobile,
    colorScheme: cfg.theme === 'light' ? 'light' : 'dark'
  });
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(e.stack || String(e)));
  const init = {
    'study-tracker/theme': cfg.theme === 'light' ? 'light' : 'dark',
    'study-tracker/sidebar': JSON.stringify({ w: 236, c: !!cfg.collapsed, ec: false })
  };
  await page.addInitScript(o => { for (const [k, v] of Object.entries(o)) localStorage.setItem(k, v); }, init);
  try {
    await page.goto(origin + '/#/courses' + (cfg.zoom ? '?zoom=' + cfg.zoom : ''));
    await page.waitForSelector('#view-courses.on .course-top', { timeout: 15000 });
    // 浏览器缩放：Chrome 的页面缩放等价于 CSS 视口按倍率缩小，用等效视口覆盖并显式记录。
    if (cfg.zoom) {
      const cdp = await context.newCDPSession(page);
      await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: cfg.zoom });
    }
    await page.waitForTimeout(120);
    const info = await inspect(page);
    const label = cfg.label || (cfg.width + 'px/' + (cfg.collapsed ? '侧栏收起' : cfg.width <= 820 ? '手机导航' : '侧栏展开') + '/' + cfg.theme + (cfg.dsf ? '/dsf' + cfg.dsf : '') + (cfg.zoom ? '/zoom' + cfg.zoom : ''));
    const entry = { label, width: cfg.width, height: cfg.height || 900, sidebar: cfg.collapsed ? 'collapsed' : (cfg.width <= 820 ? 'mobile' : 'expanded'), theme: cfg.theme, dsf: cfg.dsf || 1, zoom: cfg.zoom || 1, ...info };
    results.push(entry);
    if (info.error || info.problems.length) failures.push({ label, problems: info.problems || [info.error] });
    // 侧栏展开的原始场景必须提供专门截图（不能仅提供 720px 手机截图）。
    const shouldShot = cfg.shot || cfg.width === 960 || cfg.width === 720 || cfg.width === 1366 || cfg.width === 390;
    if (shouldShot) {
      const dir = cfg.zoom ? shotDirs.zoom : cfg.theme === 'dark' ? shotDirs.dark : cfg.collapsed ? shotDirs.collapsed : cfg.width <= 820 ? shotDirs.mobile : shotDirs.desktop;
      await page.screenshot({ path: path.join(dir, 'courses-' + label.replace(/[^\w\u4e00-\u9fa5.-]+/g, '_') + '.png'), fullPage: false });
    }
    // 侧栏语义校验
    if (cfg.width > 820 && !cfg.collapsed && info.sideW < 180 && !cfg.zoom) failures.push({ label, problems: ['侧栏展开状态宽度不足：' + info.sideW] });
    if (cfg.width > 820 && cfg.collapsed && info.sideW > 90) failures.push({ label, problems: ['侧栏收起状态宽度异常：' + info.sideW] });
    console.log((info.problems && info.problems.length ? 'FAIL ' : 'PASS ') + label + (info.problems && info.problems.length ? ' → ' + info.problems.join(' | ') : ''));
  } finally {
    await context.close();
  }
}

try {
  // 主矩阵：21 个宽度，侧栏展开原始场景（<=820 为手机/平板导航），浅色主题。
  for (const w of widths) await runCase({ width: w, theme: 'light' });
  // 侧栏收起/展开对照（桌面半屏宽度为关键原始场景）。
  for (const w of [821, 900, 960, 1024, 1280, 1366]) await runCase({ width: w, theme: 'light', collapsed: true, shot: w === 960 });
  // 深色主题复查。
  for (const w of [390, 720, 960, 1366]) await runCase({ width: w, theme: 'dark', shot: w === 960 || w === 720 });
  // Windows 系统缩放（deviceScaleFactor，不改变 CSS 布局宽度）。
  for (const [w, dsf] of [[960, 1.25], [1024, 1.5], [720, 2]]) await runCase({ width: w, theme: 'light', dsf, shot: true });
  // 浏览器缩放（等效 CSS 视口变化 + pageScaleFactor 视觉缩放），单独记录。
  for (const [w, zoom] of [[960, 1.25], [1280, 1.5]]) await runCase({ width: w, theme: 'light', zoom, shot: true });

  // 内容语义断言：193 课时、B站、未开始、0 / 193。
  const base = results.find(r => r.width === 960 && r.sidebar === 'expanded' && r.theme === 'light');
  assert.ok(base, '缺少 960px 侧栏展开基准场景');
  for (const t of ['193 节', 'B站', '未开始', '0 / 193']) assert.ok(base.text.includes(t), '基准场景缺少：' + t);
  assert.ok(base.navVisible, '侧栏展开时导航不可见');

  const report = {
    generatedAt: new Date().toISOString(),
    longTitle: LONG_TITLE, episodes: 193,
    matrix: widths,
    cases: results.length,
    failures,
    summary: { desktopExpanded: results.filter(r => r.sidebar === 'expanded').length, collapsed: results.filter(r => r.sidebar === 'collapsed').length, mobile: results.filter(r => r.sidebar === 'mobile').length, dark: results.filter(r => r.theme === 'dark').length, zoomOrDsf: results.filter(r => r.zoom !== 1 || r.dsf !== 1).length },
    results
  };
  fs.writeFileSync(path.join(outDir, 'layout-matrix.json'), JSON.stringify(report, null, 2));
  assert.equal(failures.length, 0, '布局矩阵存在 ' + failures.length + ' 个失败场景：' + JSON.stringify(failures.slice(0, 5)));
  assert.equal(errors.length, 0, '存在未捕获异常：' + errors.slice(0, 3).join(' || '));
  console.log('\nV18.2 布局矩阵：' + results.length + ' 个场景通过；截图与报告 tests/screenshots/v182-layout/');
} finally {
  await browser.close();
  server.close();
  try { fs.rmSync(workDir, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 }); } catch { }
}
