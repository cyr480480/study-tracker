import {waitVisibleText} from './visible-text.mjs';
// V18.2 V16-02 微信读书批量/增量导出浏览器端到端验证。
// 使用本地内存数据库 + 本机 Chrome；只拦截 /api/weread 返回受控假数据，不连接真实微信读书。
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as fflate from 'fflate';
import worker from '../dist/server/index.js';
import { fixture } from './db.mjs';

const env = fixture(), errors = [];
const server = createServer(async (req, res) => {
  const body = []; for await (const part of req) body.push(part);
  const request = new Request(origin + req.url, {
    method: req.method,
    headers: { ...req.headers, 'oai-authenticated-user-id': 'wr-account' },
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
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'study-v182-weread-'));
const shotsDir = path.resolve('tests/screenshots/v182-weread');
fs.mkdirSync(shotsDir, { recursive: true });
const checks = [];
function check(name, ok, detail) {
  checks.push({ name, ok: !!ok });
  assert.ok(ok, name + (detail ? ' -> ' + detail : ''));
  console.log('PASS ' + name);
}
const _wait = ms => new Promise(r => setTimeout(r, ms));
const _today = new Date().toISOString().slice(0, 10);

try {
  // 写入本账号初始学习记录（页面首屏需要）
  const seedState = { schema: 2, settings: { dailyGoal: 3, targetDate: '' }, courses: [], days: {}, resources: [], examLogs: [], tasks: [], mistakes: [], studyPlan: { done: {}, order: {}, locks: [] }, algo: { problems: [], history: [] } };
  const seed = await realFetch(origin + '/api/study', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Study-Account': 'wr-account' }, body: JSON.stringify({ revision: 0, state: seedState }) });
  assert.equal(seed.status, 200, await seed.text());

  const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, colorScheme: 'light' });
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(e.stack || String(e)));
  let failBook = '';
  await page.route('**/api/weread*', async route => {
    const url = new URL(route.request().url());
    const json = body => route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body: JSON.stringify(body) });
    if (url.searchParams.has('progress')) return json({ progress: { percent: 20 } });
    if (url.searchParams.has('notes')) {
      const id = url.searchParams.get('notes') || '';
      const offset = Number(url.searchParams.get('offset') || 0);
      if (failBook && id === failBook) return route.fulfill({ status: 401, contentType: 'application/json; charset=utf-8', body: JSON.stringify({ error: 'auth', authExpired: true, message: '微信读书授权已失效，请重新连接' }) });
      if (id === 'b1') {
        if (offset === 0) return json({ notes: { snapshot: 'snap-b1', fetchedAt: 1700000001, counts: { bookmarks: 2, reviews: 1 }, loaded: { bookmarks: 2, reviews: 1 }, hasMore: true, chapters: [], bookmarks: [{ id: 'm1', text: '第一页划线', chapter: '第一章', createTime: 1700000100 }], reviews: [{ id: 'r1', content: '第一页想法', chapter: '第一章', createTime: 1700000200 }] } });
        return json({ notes: { snapshot: 'snap-b1', fetchedAt: 1700000001, counts: { bookmarks: 2, reviews: 1 }, loaded: { bookmarks: 2, reviews: 1 }, hasMore: false, chapters: [], bookmarks: [{ id: 'm2', text: '第二页划线', chapter: '第二章', createTime: 1700000300 }], reviews: [] } });
      }
      if (id === 'b2') return json({ notes: { snapshot: 'snap-b2', fetchedAt: 1700000002, counts: { bookmarks: 1, reviews: 0 }, loaded: { bookmarks: 1, reviews: 0 }, hasMore: false, chapters: [], bookmarks: [{ id: 'n1', text: '书二划线内容', chapter: '第一章', createTime: 1700000400 }], reviews: [] } });
      return json({ notes: { snapshot: 'snap-x', fetchedAt: 1700000000, counts: { bookmarks: 0, reviews: 0 }, loaded: { bookmarks: 0, reviews: 0 }, hasMore: false, chapters: [], bookmarks: [], reviews: [] } });
    }
    return json({
      connected: true, refreshedAt: 1700000000, keyHint: 'wrk-***',
      books: [
        { id: 'b1', title: '批量书一', author: '作者甲', last: 1700000000 },
        { id: 'b2', title: '批量书二', author: '作者乙', last: 1700000000 }
      ],
      articles: false, month: { seconds: 3600, days: 2, finished: 0 }, stats: null, stale: false, authExpired: false
    });
  });

  await page.goto(origin + '/#/weread');
  await page.waitForSelector('[data-act="wr-batch-md"]', { state: 'visible', timeout: 15000 });
  check('已连接微信读书时显示批量/增量/Obsidian 三个导出按钮', await page.locator('[data-act="wr-batch-md"]').count() === 1 && await page.locator('[data-act="wr-batch-inc"]').count() === 1 && await page.locator('[data-act="wr-batch-obs"]').count() === 1);

  // 1) 完整批量导出 Markdown ZIP
  const dlFull = page.waitForEvent('download', { timeout: 30000 });
  await page.click('[data-act="wr-batch-md"]');
  const fullZip = await dlFull;
  check('批量导出 Markdown 下载文件名含日期与 .zip', /^微信读书笔记批量导出-\d{4}-\d{2}-\d{2}\.zip$/.test(fullZip.suggestedFilename()), fullZip.suggestedFilename());
  const fullPath = path.join(workDir, 'full.zip'); await fullZip.saveAs(fullPath);
  const entries = fflate.unzipSync(new Uint8Array(fs.readFileSync(fullPath)));
  const keys = Object.keys(entries);
  const md1Key = keys.find(k => k.includes('批量书一'));
  const md2Key = keys.find(k => k.includes('批量书二'));
  const md1 = md1Key ? new TextDecoder().decode(entries[md1Key]) : '';
  const md2 = md2Key ? new TextDecoder().decode(entries[md2Key]) : '';
  check('批量 ZIP 含两本书的 Markdown 且合并全部分页（划线与想法去重完整）', keys.length === 2 && md1Key && md2Key && /第一页划线/.test(md1) && /第二页划线/.test(md1) && /第一页想法/.test(md1) && /书二划线内容/.test(md2) && /本次为完整已缓存笔记导出/.test(md1) && !/第一页划线/.test(md2), JSON.stringify({ keys, len1: md1.length, len2: md2.length }));
  await page.waitForSelector('#modal.on', { state: 'visible', timeout: 8000 });
  const report1 = await page.locator('#modal.on').innerText();
  check('批量导出完成报告显示共 2 本、成功 2、跳过 0、失败 0', /微信读书批量导出报告/.test(report1) && /共 2 本 · 成功 2 · 跳过 0 · 失败 0/.test(report1) && /Markdown ZIP/.test(report1), report1.slice(0, 260));
  await page.screenshot({ path: path.join(shotsDir, 'weread-batch-report.png') });
  const timesAfterFull = await page.evaluate(() => {
    const k = Object.keys(localStorage).find(x => x.startsWith('study-tracker/weread-export-times/'));
    const map = k ? JSON.parse(localStorage.getItem(k) || '{}') : {};
    return { key: k, map };
  });
  check('逐书导出时间按账号键写入 localStorage（b1/b2 均有时间戳）', !!timesAfterFull.key && timesAfterFull.map.b1 > 0 && timesAfterFull.map.b2 > 0, JSON.stringify(timesAfterFull));
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('#modal.on'));

  await page.evaluate(()=>{window.goodZip=window.fflate.zipSync;window.fflate.zipSync=()=>{throw Error('模拟打包失败');};});
  await page.click('[data-act="wr-batch-md"]');
  await page.waitForSelector('#modal.on');
  const afterZipFailure=await page.evaluate(k=>{window.fflate.zipSync=window.goodZip;return JSON.parse(localStorage.getItem(k));},timesAfterFull.key);
  check('压缩失败保留原有逐书增量进度',JSON.stringify(afterZipFailure)===JSON.stringify(timesAfterFull.map));
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>!document.querySelector('#modal.on'));
  // 2) 增量导出：笔记早于上次导出时间 → 全部跳过，不产生下载
  let incrementalDownloaded = false;
  const onDl = () => { incrementalDownloaded = true; };
  page.on('download', onDl);
  await page.click('[data-act="wr-batch-inc"]');
  await waitVisibleText(page,'#modal.on',async text=>/微信读书批量导出报告/.test(text || '') && /跳过 2/.test(text || ''),15000);
  const report2 = await page.locator('#modal.on').innerText();
  check('增量导出按逐书时间跳过无新笔记书籍并生成跳过报告', /共 2 本 · 成功 0 · 跳过 2 · 失败 0/.test(report2) && /增量导出/.test(report2) && /自上次导出后无新笔记/.test(report2) && !incrementalDownloaded, report2.slice(0, 260));
  page.off('download', onDl);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('#modal.on'));

  // 3) 单本失败：b2 授权失败，b1 仍成功，失败明细可见且 b2 时间不更新
  await page.evaluate(() => { const k = Object.keys(localStorage).find(x => x.startsWith('study-tracker/weread-export-times/')); const m = JSON.parse(localStorage.getItem(k) || '{}'); m.b2 = 12345; localStorage.setItem(k, JSON.stringify(m)); });
  failBook = 'b2';
  const dlFail = page.waitForEvent('download', { timeout: 30000 });
  await page.click('[data-act="wr-batch-md"]');
  const failZip = await dlFail;
  const failPath = path.join(workDir, 'fail.zip'); await failZip.saveAs(failPath);
  const failEntries = fflate.unzipSync(new Uint8Array(fs.readFileSync(failPath)));
  await waitVisibleText(page,'#modal.on',async text=>/微信读书批量导出报告/.test(text || '') && /失败 1/.test(text || ''),8000);
  const report3 = await page.locator('#modal.on').innerText();
  const timesAfterFail = await page.evaluate(() => {
    const k = Object.keys(localStorage).find(x => x.startsWith('study-tracker/weread-export-times/'));
    return JSON.parse(localStorage.getItem(k) || '{}');
  });
  check('批量导出单本失败不影响已成功书籍且失败明细写明原因、失败书不更新时间', Object.keys(failEntries).length === 1 && Object.keys(failEntries)[0].includes('批量书一') && /共 2 本 · 成功 1 · 跳过 0 · 失败 1/.test(report3) && /授权已失效|微信读书授权/.test(report3) && timesAfterFail.b2 === 12345 && timesAfterFail.b1 > 0, JSON.stringify({ keys: Object.keys(failEntries), times: timesAfterFail, report: report3.slice(0, 220) }));
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('#modal.on'));

  check('全程无未捕获页面异常', errors.length === 0, errors.slice(0, 2).join(' || '));
  const reportOut = { generatedAt: new Date().toISOString(), checks, passed: checks.length, failed: 0 };
  fs.writeFileSync('tests/v182-weread-e2e-report.json', JSON.stringify(reportOut, null, 2));
  console.log('\nV18.2 微信读书批量导出 E2E：' + checks.length + ' 项通过');
} finally {
  await browser.close();
  server.close();
  try { fs.rmSync(workDir, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 }); } catch { }
}
