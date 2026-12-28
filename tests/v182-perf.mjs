// V18.2 全站-02 真实浏览器性能实测：PC(1366×768) 与手机(390×844) 各 5 次冷启动加载，
// 记录 FCP / LCP / CLS / 长任务（数量/总时长/最长）/ JS 堆内存，并取中位数输出报告。
// 仅在本地内存数据库运行，不访问线上站点。
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import worker from '../dist/server/index.js';
import { fixture } from './db.mjs';

const env = fixture(), errors = [];
const server = createServer(async (req, res) => {
  const body = []; for await (const part of req) body.push(part);
  const request = new Request(origin + req.url, {
    method: req.method,
    headers: { ...req.headers, 'oai-authenticated-user-id': 'perf-account' },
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
const wait = ms => new Promise(r => setTimeout(r, ms));
const median = list => { const a = [...list].sort((x, y) => x - y); const n = a.length; return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2; };

try {
  // 准备较真实的数据规模，避免空白页测量
  const days = {};
  for (let i = 0; i < 120; i++) { const d = new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10); days[d] = { minutes: 45, episodes: [], problems: [], focusSessions: [{ id: 'f' + i, minutes: 25, start: 1, end: 2 }], note: '第' + i + '天' }; }
  const seedState = {
    schema: 2, createdAt: 1700000000000, updatedAt: 1700000000000,
    settings: { dailyGoal: 5, targetDate: '2027-01-10' },
    courses: [{ id: 'pc1', title: 'Python+FastAPI+LangGraph多Agent搭建企业级AI应用', episodes: Array.from({ length: 60 }, (_, i) => ({ id: 'ep' + i, title: '第' + (i + 1) + '讲', done: i < 20 })) }],
    days, resources: [], tasks: Array.from({ length: 12 }, (_, i) => ({ id: 't' + i, date: new Date().toISOString().slice(0, 10), title: '今日任务 ' + (i + 1), done: i < 3 })),
    examLogs: Array.from({ length: 20 }, (_, i) => ({ id: 'el' + i, date: new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10), subject: 'math', title: '数学', kind: 'study', minutes: 30 })),
    mistakes: Array.from({ length: 120 }, (_, i) => ({ id: 'm' + i, title: '错题 ' + i, subject: 'math', chapter: '极限', topic: '洛必达', difficulty: 'medium', reasons: ['计算错误'], tags: ['高数'], createdAt: 1700000000000 + i, mastery: 'learning', wrongCount: 1, history: [], statement: '题目', analysis: '解析', note: '笔记' })),
    studyPlan: { done: {}, order: {}, locks: [] },
    algo: { problems: Array.from({ length: 80 }, (_, i) => ({ id: 'p' + i, title: '算法题 ' + i, difficulty: 'easy', tags: ['链表'], status: 'doing', training: [], createdAt: 1, attempts: 0 })), history: [] }
  };
  const seeded = await realFetch(origin + '/api/study', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Study-Account': 'perf-account' }, body: JSON.stringify({ revision: 0, state: seedState }) });
  assert.equal(seeded.status, 200, await seeded.text());
  const insH = env.sql.prepare('INSERT INTO health_days(account,day,collected,metrics) VALUES(?,?,?,?)');
  for (let i = 0; i < 90; i++) insH.run('perf-account', new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10), 1700000000000 + i * 60000, JSON.stringify({ steps: 5000 + i, sleep: 25000 }));
  env.sql.prepare('INSERT INTO anki_stats(account,collected,payload) VALUES(?,?,?)').run('perf-account', 1700000000000, JSON.stringify({ collected: 1700000000000, decks: [{ path: ['算法'], counts: [120, 10, 5, 0, 0, 0], days: [['2025-04-01', 20, 60000, 5, 5, 5, 5]] }] }));

  const profiles = [
    { name: 'desktop', viewport: { width: 1366, height: 768 }, isMobile: false, deviceScaleFactor: 1 },
    { name: 'mobile', viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 2, hasTouch: true }
  ];
  const all = {};
  const shotsDir = path.resolve('tests/screenshots/v182-perf');
  fs.mkdirSync(shotsDir, { recursive: true });
  for (const profile of profiles) {
    const runs = [];
    for (let i = 0; i < 5; i++) {
      const context = await browser.newContext({ viewport: profile.viewport, isMobile: profile.isMobile, hasTouch: !!profile.hasTouch, deviceScaleFactor: profile.deviceScaleFactor, colorScheme: 'light' });
      const page = await context.newPage();
      page.on('pageerror', e => errors.push(e.stack || String(e)));
      await page.addInitScript(() => {
        window.__perf = { fcp: 0, lcp: 0, cls: 0, longTasks: [] };
        window.__po = [];
        try {
          const o1 = new PerformanceObserver(list => { for (const e of list.getEntries()) if (e.name === 'first-contentful-paint') window.__perf.fcp = e.startTime; });
          o1.observe({ type: 'paint', buffered: true }); window.__po.push(o1);
          const o2 = new PerformanceObserver(list => { for (const e of list.getEntries()) window.__perf.lcp = e.renderTime || e.loadTime || e.startTime; });
          o2.observe({ type: 'largest-contentful-paint', buffered: true }); window.__po.push(o2);
          const o3 = new PerformanceObserver(list => { for (const e of list.getEntries()) if (!e.hadRecentInput) window.__perf.cls += e.value; });
          o3.observe({ type: 'layout-shift', buffered: true }); window.__po.push(o3);
          const o4 = new PerformanceObserver(list => { for (const e of list.getEntries()) window.__perf.longTasks.push(e.duration); });
          o4.observe({ type: 'longtask', buffered: true }); window.__po.push(o4);
        } catch { /* 不支持的长任务观察器忽略 */ }
      });
      await page.goto(origin + '/#/today', { waitUntil: 'load' });
      await page.waitForSelector('.view.on', { timeout: 15000 });
      await wait(2600);
      const data = await page.evaluate(() => {
        const p = window.__perf;
        const paints = performance.getEntriesByType('paint') || [];
        const fcpEntry = paints.find(x => x.name === 'first-contentful-paint');
        if (!p.fcp && fcpEntry) p.fcp = fcpEntry.startTime;
        const nav = performance.getEntriesByType('navigation')[0];
        const heap = performance.memory ? performance.memory.usedJSHeapSize / 1048576 : 0;
        const lt = p.longTasks || [];
        return {
          fcp: +p.fcp.toFixed(1), lcp: +p.lcp.toFixed(1), cls: +p.cls.toFixed(4),
          longTaskCount: lt.length, longTaskTotalMs: +lt.reduce((n, x) => n + x, 0).toFixed(1), longTaskMaxMs: +(lt.length ? Math.max(...lt) : 0).toFixed(1),
          heapMB: +heap.toFixed(1), domNodes: document.querySelectorAll('*').length,
          navDomContentLoadedMs: nav ? +(nav.domContentLoadedEventEnd - nav.startTime).toFixed(1) : 0,
          navLoadMs: nav ? +(nav.loadEventEnd - nav.startTime).toFixed(1) : 0,
          view: document.querySelector('.view.on')?.id || ''
        };
      });
      assert.ok(data.fcp > 0, profile.name + ' 第' + (i + 1) + '次 FCP 未记录');
      assert.ok(data.lcp > 0, profile.name + ' 第' + (i + 1) + '次 LCP 未记录');
      assert.ok(data.heapMB > 0, profile.name + ' 第' + (i + 1) + '次未读取到内存');
      runs.push(data);
      if (i === 0) await page.screenshot({ path: path.join(shotsDir, profile.name + '-today.png') });
      await context.close();
    }
    const stat = key => median(runs.map(r => r[key]));
    all[profile.name] = {
      viewport: profile.viewport, runs,
      median: { fcp: stat('fcp'), lcp: stat('lcp'), cls: stat('cls'), longTaskCount: stat('longTaskCount'), longTaskTotalMs: stat('longTaskTotalMs'), longTaskMaxMs: stat('longTaskMaxMs'), heapMB: stat('heapMB'), domNodes: stat('domNodes'), navDomContentLoadedMs: stat('navDomContentLoadedMs'), navLoadMs: stat('navLoadMs') }
    };
  }
  assert.equal(errors.length, 0, '页面存在未捕获异常：' + errors.slice(0, 2).join(' || '));
  const report = { generatedAt: new Date().toISOString(), browser: chrome, iterations: 5, environment: '本机 Chrome headless + 本地内存 D1 模拟服务', profiles: all };
  fs.writeFileSync('tests/v182-perf-report.json', JSON.stringify(report, null, 2));
  for (const name of Object.keys(all)) console.log(name, JSON.stringify(all[name].median));
  console.log('\nV18.2 性能实测完成：PC/手机各 5 次中位数已写入 tests/v182-perf-report.json');
} finally {
  await browser.close();
  server.close();
}
