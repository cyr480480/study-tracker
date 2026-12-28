// V19.0 专项前端验收测试：
// 覆盖 21 档视口宽度、5 档缩放（100%~200%）、侧栏展开/收起、浅色/深色对比度、
// 长课程名/520 节课时不重叠不溢出、代码块内部滚动、弹窗焦点与键盘导航、全站搜索、空状态展示。
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, mockWeRead, LONG_TITLE } from './v19-fixture.mjs';

const respDir = path.resolve(process.argv[2] || 'dist/screenshots/responsive');
const reportOut = path.resolve(process.argv[3] || 'dist/screenshots/v19-ui-report.json');
fs.mkdirSync(respDir, { recursive: true });
fs.mkdirSync(path.dirname(reportOut), { recursive: true });

const WIDTHS = [320, 360, 375, 390, 414, 480, 560, 640, 720, 768, 820, 900, 960, 1024, 1100, 1280, 1366, 1440, 1536, 1920, 2560];
const ALL_VIEWS = [
  ['today', '#/today'], ['plan', '#/plan'], ['courses', '#/courses'], ['exam', '#/exam?subject=math'],
  ['algo', '#/algo'], ['mistakes', '#/mistakes'], ['anki', '#/anki'], ['weread', '#/weread'],
  ['library', '#/library'], ['obsidian', '#/obsidian'], ['records', '#/records'],
  ['analytics', '#/analytics'], ['health', '#/health'], ['annual', '#/annual'], ['settings', '#/settings']
];

const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(fs.existsSync);
assert.ok(chrome, '未找到本机 Chrome 或 Edge');

const checks = [];
const errors = [];
function pass(name, ok, detail = '') {
  checks.push({ name, ok: !!ok, detail: String(detail) });
  if (!ok) console.log('FAIL ' + name + (detail ? ' -> ' + detail : ''));
  assert.ok(ok, name + (detail ? ' -> ' + detail : ''));
  console.log('PASS ' + name);
}

const { server, origin } = await startServer();
const browser = await chromium.launch({ executablePath: chrome, headless: true });

try {
  // 1. 21 档 CSS 视口宽度全矩阵（核心页面横向溢出 + 课程卡长标题/按钮不重叠）
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });
    await ctx.addInitScript(() => { try { localStorage.setItem('study-tracker/theme', 'light'); } catch {} });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push('matrix: ' + (e.stack || e)));
    await mockWeRead(page);
    await page.goto(origin + '/#/courses');
    await page.waitForSelector('#view-courses .course-top', { timeout: 15000 });

    const matrixFailures = [];
    for (const w of WIDTHS) {
      await page.setViewportSize({ width: w, height: w <= 480 ? 844 : 900 });
      await page.waitForTimeout(80);
      const res = await page.evaluate(expectedTitle => {
        const problems = [];
        if (document.documentElement.scrollWidth > window.innerWidth + 1) {
          problems.push('横向溢出 ' + document.documentElement.scrollWidth + '>' + window.innerWidth);
        }
        const top = document.querySelector('#view-courses .course-top');
        const tr = top.getBoundingClientRect();
        const title = top.querySelector('.c-title');
        if (!title || title.textContent !== expectedTitle) problems.push('课程名异常');
        if (title && title.scrollWidth > title.clientWidth + 1) problems.push('课程名被裁剪');
        const titleRect = title.getBoundingClientRect();
        const btns = [...top.querySelectorAll('.c-acts .btn')].filter(b => {
          const r = b.getBoundingClientRect();
          return getComputedStyle(b).display !== 'none' && r.width > 0 && r.height > 0;
        });
        const ov = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
        for (const b of btns) {
          const r = b.getBoundingClientRect();
          if (ov(titleRect, r)) problems.push('标题与按钮重叠:' + b.textContent.trim());
          if (r.left < tr.left - 1 || r.right > tr.right + 1) problems.push('按钮越出卡片:' + b.textContent.trim());
          if (r.right > window.innerWidth + 1) problems.push('按钮越出视口:' + b.textContent.trim());
        }
        for (let i = 0; i < btns.length; i++) {
          for (let j = i + 1; j < btns.length; j++) {
            if (ov(btns[i].getBoundingClientRect(), btns[j].getBoundingClientRect())) {
              problems.push('按钮互叠:' + btns[i].textContent.trim() + '/' + btns[j].textContent.trim());
            }
          }
        }
        return problems;
      }, LONG_TITLE);
      if (res.length) matrixFailures.push(w + 'px: ' + res.join('; '));
      if ([320, 390, 640, 768, 960, 1280, 1920, 2560].includes(w)) {
        await page.screenshot({ path: path.join(respDir, `courses-${w}px-light.png`) });
      }
    }
    pass('21 档 CSS 视口宽度（320–2560px）课程卡零溢出零重叠', matrixFailures.length === 0, matrixFailures.join(' | '));

    // 检查 520 节课程列表内部滚动且高亮下一节
    const bigCourse = await page.evaluate(() => {
      const lists = [...document.querySelectorAll('#view-courses .ep-list.scrollable')];
      const nexts = document.querySelectorAll('#view-courses .ep.is-next').length;
      return { scrollableCount: lists.length, maxEpCount: Math.max(...lists.map(l => l.querySelectorAll('.ep').length)), nexts };
    });
    pass('520 节超长课程采用内部滚动容器且高亮当前下一节', bigCourse.scrollableCount >= 2 && bigCourse.maxEpCount >= 520 && bigCourse.nexts >= 1, JSON.stringify(bigCourse));

    // 2. 5 档系统/浏览器缩放验证（100%, 125%, 150%, 175%, 200%）于 1920 半屏（960px）及桌面（1366px）
    const zoomFailures = [];
    for (const scale of [1, 1.25, 1.5, 1.75, 2]) {
      const cssW = Math.round(1920 / scale);
      const halfW = Math.round(960 / scale);
      for (const [tag, w] of [['full', cssW], ['half', halfW]]) {
        const zCtx = await browser.newContext({ viewport: { width: Math.max(320, w), height: 860 }, deviceScaleFactor: scale, colorScheme: 'light' });
        const zPage = await zCtx.newPage();
        await zPage.goto(origin + '/#/courses');
        await zPage.waitForSelector('#view-courses .course-top', { timeout: 15000 });
        const ov = await zPage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
        if (ov) zoomFailures.push(`${scale * 100}%-${tag}(${w}px)`);
        if (tag === 'half' && (scale === 1.25 || scale === 1.5 || scale === 2)) {
          await zPage.screenshot({ path: path.join(respDir, `zoom-${Math.round(scale * 100)}pct-half-${Math.max(320, w)}px.png`) });
        }
        await zCtx.close();
      }
    }
    pass('5 档缩放（100%/125%/150%/175%/200%）桌面与半屏零横向溢出', zoomFailures.length === 0, zoomFailures.join(', '));

    // 3. 侧栏收起与展开 + 全站 15 页零横向溢出（桌面 + 手机）
    await page.setViewportSize({ width: 1280, height: 840 });
    await page.click('[data-act="side-toggle"]');
    await page.waitForFunction(() => document.documentElement.classList.contains('side-collapsed'));
    await page.waitForTimeout(240);
    const collapsedW = await page.evaluate(() => document.getElementById('sidebar').getBoundingClientRect().width);
    await page.screenshot({ path: path.join(respDir, 'sidebar-collapsed-1280px.png') });
    pass('侧栏收起至窄条模式（64–76px）且不遮挡正文', collapsedW >= 64 && collapsedW <= 76 && await page.evaluate(() => document.getElementById('main').getBoundingClientRect().left >= 64), 'sideW=' + collapsedW);
    await page.click('[data-act="side-toggle"]');

    const allOverflow = [];
    for (const [w, tag] of [[1440, 'desktop'], [960, 'half'], [390, 'mobile']]) {
      await page.setViewportSize({ width: w, height: w === 390 ? 844 : 900 });
      for (const [name, hash] of ALL_VIEWS) {
        await page.evaluate(h => { location.hash = h; }, hash);
        await page.waitForFunction(n => document.querySelector('.view.on')?.id === 'view-' + n, name, { timeout: 10000 });
        await page.waitForTimeout(260);
        const bad = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1 ? `${document.documentElement.scrollWidth}>${window.innerWidth}` : '');
        if (bad) allOverflow.push(`${tag}-${name}:${bad}`);
      }
    }
    pass('全站 15 页在桌面/半屏/手机三种视口下均零横向溢出', allOverflow.length === 0, allOverflow.join(', '));

    // 4. 浅色与深色模式可读性（WCAG 对比度校验）
    await page.setViewportSize({ width: 1366, height: 860 });
    await page.evaluate(() => { location.hash = '#/today'; });
    await page.waitForFunction(() => document.querySelector('.view.on')?.id === 'view-today');
    async function checkContrast(theme) {
      await page.evaluate(t => { document.documentElement.setAttribute('data-theme', t); }, theme);
      await page.waitForTimeout(120);
      return page.evaluate(() => {
        const parse = c => {
          const m = (c.match(/\d+(\.\d+)?/g) || [0, 0, 0]).map(Number);
          return [m[0] || 0, m[1] || 0, m[2] || 0, m.length >= 4 ? m[3] : 1];
        };
        const blend = (fg, bg) => {
          const a = fg[3];
          return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a), 1];
        };
        const lum = ([r, g, b]) => {
          const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
          return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
        };
        const ratio = (c1, c2) => { const l1 = lum(c1), l2 = lum(c2); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
        const effectiveBg = el => {
          const stack = [];
          let cur = el;
          while (cur && cur !== document.documentElement) {
            const bg = getComputedStyle(cur).backgroundColor;
            if (bg && bg !== 'transparent') {
              const p = parse(bg);
              if (p[3] > 0) stack.push(p);
            }
            cur = cur.parentElement;
          }
          let out = parse(getComputedStyle(document.body).backgroundColor);
          for (let i = stack.length - 1; i >= 0; i--) out = blend(stack[i], out);
          return out;
        };
        const targets = [
          ['标题', document.querySelector('#view-today h1')],
          ['统计数值', document.querySelector('#view-today .stat .v')],
          ['主按钮', document.querySelector('#quickTime')],
          ['侧栏导航', document.querySelector('#nav a.on')],
          ...['#view-today .stat .s','.nav-sec-toggle','#backupTime','.topbar-date','#view-today .sub'].map(selector=>[selector,document.querySelector(selector)])
        ];
        return targets.map(([name, el]) => {
          const cs = getComputedStyle(el);
          const bg = effectiveBg(el);
          const fg = blend(parse(cs.color), bg);
          return { name, ratio: +ratio(fg, bg).toFixed(2) };
        });
      });
    }
    const lightC = await checkContrast('light');
    const darkC = await checkContrast('dark');
    pass('浅色模式核心元素 WCAG 对比度均 ≥ 4.5', lightC.every(x => x.ratio >= 4.5), JSON.stringify(lightC));
    pass('深色模式核心元素 WCAG 对比度均 ≥ 4.5', darkC.every(x => x.ratio >= 4.5), JSON.stringify(darkC));

    // 5. 顶部主题快捷切换、Ctrl+K 搜索交互与焦点管理、弹窗尺寸
    const beforeT = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
    await page.click('#topThemeToggle');
    const afterT = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
    pass('全局顶部栏主题切换按钮生效', beforeT !== afterT, beforeT + ' -> ' + afterT);

    await page.keyboard.press('Control+k');
    await page.waitForSelector('#modal.on #siteQuery', { state: 'visible', timeout: 5000 });
    await page.fill('#siteQuery', '反转链表');
    await page.waitForSelector('#siteResults .ms-hit mark', { timeout: 8000 });
    const modalFits = await page.evaluate(() => {
      const r = document.querySelector('#modal .modal-box').getBoundingClientRect();
      return r.left >= 0 && r.right <= window.innerWidth && r.top >= 0 && r.bottom <= window.innerHeight;
    });
    pass('Ctrl+K 全站搜索高亮结果且弹窗不超出屏幕', modalFits && await page.locator('#siteResults .ms-hit mark').count() >= 1);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('#modal.on'));
    pass('Esc 正常关闭搜索弹窗', true);

    // 6. 算法代码块内部滚动与一键复制按钮
    await page.evaluate(() => { location.hash = '#/algo'; });
    await page.waitForSelector('#view-algo .algo-row');
    await page.click('#view-algo .algo-row .ar-main');
    await page.waitForSelector('#view-algo .ar-doc pre .md-copy');
    const codeCheck = await page.evaluate(() => {
      const pre = document.querySelector('#view-algo .ar-doc pre');
      return {
        pageOk: document.documentElement.scrollWidth <= window.innerWidth + 1,
        preOverflowX: getComputedStyle(pre).overflowX,
        hasCopy: !!pre.querySelector('.md-copy')
      };
    });
    pass('算法超长代码块内部横向滚动且提供一键复制按钮', codeCheck.pageOk && codeCheck.preOverflowX === 'auto' && codeCheck.hasCopy, JSON.stringify(codeCheck));

    // 7. 手机底部导航与安全区不遮挡正文按钮
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => { location.hash = '#/today'; });
    await page.waitForFunction(() => document.querySelector('.view.on')?.id === 'view-today');
    const mobileNav = await page.evaluate(() => {
      const bar = document.querySelector('.mobile-bar');
      const links = [...bar.querySelectorAll('a,button')].map(el => el.textContent.trim());
      const shell = document.querySelector('.workspace-shell');
      const padBottom = parseFloat(getComputedStyle(shell).paddingBottom);
      const barH = bar.getBoundingClientRect().height;
      return { links, padBottom, barH, ok: padBottom >= barH };
    });
    pass('手机底部导航含 5 项高频入口且底部留白不遮挡内容', mobileNav.links.length === 5 && mobileNav.ok, JSON.stringify(mobileNav));
    await ctx.close();
  }

  // 8. 空数据状态展示校验（零虚假业务数据、零报错、零溢出）
  const emptySrv = await startServer({ empty: true });
  try {
    const eCtx = await browser.newContext({ viewport: { width: 1366, height: 860 }, colorScheme: 'light' });
    const ePage = await eCtx.newPage();
    ePage.on('pageerror', e => errors.push('empty: ' + (e.stack || e)));
    await ePage.goto(emptySrv.origin + '/#/today');
    await ePage.waitForSelector('.view.on', { timeout: 15000 });
    const emptyIssues = [];
    for (const [name, hash] of [['today', '#/today'], ['courses', '#/courses'], ['plan', '#/plan'], ['algo', '#/algo'], ['mistakes', '#/mistakes'], ['library', '#/library'], ['records', '#/records']]) {
      await ePage.evaluate(h => { location.hash = h; }, hash);
      await ePage.waitForFunction(n => document.querySelector('.view.on')?.id === 'view-' + n, name);
      await ePage.waitForTimeout(160);
      const st = await ePage.evaluate(() => ({
        ov: document.documentElement.scrollWidth > window.innerWidth + 1,
        hasEmpty: !!document.querySelector('.view.on .empty, .view.on .help')
      }));
      if (name === 'today') await ePage.screenshot({ path: path.join(respDir, 'empty-state-today.png') });
      if (st.ov || !st.hasEmpty) emptyIssues.push(name + ':' + JSON.stringify(st));
    }

    pass('空账号 7 个核心页面空状态展示清晰且零报错零溢出', emptyIssues.length === 0, emptyIssues.join(', '));
    await eCtx.close();
  } finally {
    emptySrv.server.close();
  }

  pass('全流程无未捕获前端异常', errors.length === 0, errors.slice(0, 3).join(' || '));
} finally {
  await browser.close();
  server.close();
}

fs.writeFileSync(reportOut, JSON.stringify({ generatedAt: new Date().toISOString(), passed: checks.filter(c => c.ok).length, total: checks.length, checks, errors }, null, 2));
console.log(`\nV19.0 前端专项验收：${checks.filter(c => c.ok).length} / ${checks.length} 项通过`);
