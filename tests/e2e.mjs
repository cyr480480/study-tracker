import {waitVisibleText} from './visible-text.mjs';
// 功能级端到端验收：用 Playwright 驱动本机 Chrome/Edge，覆盖构建产物首屏、微信读书统计与笔记、Anki 错题导出、多视口双主题截图与 PWA。
import {chromium} from 'playwright-core';
import {createServer} from 'node:http';
import {setTimeout as wait} from 'node:timers/promises';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import worker from '../dist/server/index.js';
import {fixture} from './db.mjs';
import {obsWrapGenerated} from '../web/js/features/obsidian/conflict.js';

const env = fixture();
const errors = [];
const gatewayCalls = [];
const e2eB2ExtraReviews = [];
const e2eB2DeletedReviews = new Set();
const realFetch = globalThis.fetch;
const gateway = 'https://i.weread.qq.com/api/agent/gateway';
globalThis.fetch = async (url, init) => {
  if (String(url) !== gateway) return realFetch(url, init);
  const payload = JSON.parse(init.body);
  gatewayCalls.push(payload.api_name + ':' + (payload.mode || payload.bookId || payload.bookid || ''));
  assert.equal(init.headers.Authorization, 'Bearer wrk-e2e-key-1234');
  const ok = data => Response.json(data);
  if (payload.api_name === '/shelf/sync') return ok({
    bookCount: 2, books: [
      {bookId: 'b1', title: '三体', author: '刘慈欣', readUpdateTime: 1700000500, finishReading: 0, readerLink: 'https://weread.qq.com/web/reader/abc'},
      {bookId: 'b2', title: '活着', author: '余华', readUpdateTime: 1700000400, finishReading: 1}
    ], albums: [], mp: {}
  });
  if (payload.api_name === '/readdata/detail') return ok({
    weekly: {totalReadTime: 3600, readDays: 3},
    monthly: {totalReadTime: 9300, readDays: 6, shareInfo: {finishReadingCount: 1}},
    annually: {totalReadTime: 72000, readDays: 50, shareInfo: {finishReadingCount: 5}},
    overall: {totalReadTime: 360000, readDays: 200, shareInfo: {finishReadingCount: 12}}
  }[payload.mode] || {});
  if (payload.api_name === '/book/readinfo') return ok({readingProgress: 42, readingTime: 3600, readDetail: {totalReadDay: 4}});
  if (payload.api_name === '/book/bookmarklist') {
    if (payload.bookId === 'b2') return ok({
      updated: Array.from({length: 205}, (_, i) => ({
        bookmarkId: 'b2m' + i, bookId: 'b2', chapterUid: i % 2 ? 20 : 21,
        markText: i === 204 ? '这是一条很长的划线内容，'.repeat(12) + '第205条' : '第二本书划线' + (i + 1),
        createTime: 1700001000 + i
      })),
      chapters: [{chapterUid: 20, title: '第三章 黑暗森林'}, {chapterUid: 21, title: '第四章 面壁者'}]
    });
    return ok({updated: [
      {bookmarkId: 'm1', bookId: 'b1', chapterUid: 10, markText: '弱小和无知不是生存的障碍', createTime: 1700000000},
      {bookmarkId: 'm2', bookId: 'b1', chapterUid: 11, markText: '给岁月以文明，而不是给文明以岁月', createTime: 1700000100}
    ], chapters: [{chapterUid: 10, title: '第一章 科学边界'}, {chapterUid: 11, title: '第二章 台球'}]});
  }
  if (payload.api_name === '/review/list/mine') {
    if (payload.bookid === 'b2') {
      const reviews = [
        ...Array.from({length: 25}, (_, i) => ({review: {
          reviewId: 'b2r' + i, content: '第二本书的想法' + (i + 1), abstract: '原文摘录' + (i + 1),
          chapterName: i % 2 ? '第三章 黑暗森林' : '第四章 面壁者', createTime: 1700002000 + i, star: 1
        }})),
        ...e2eB2ExtraReviews
      ].filter(item => !e2eB2DeletedReviews.has(item.review.reviewId));
      return ok({reviews, hasMore: 0, totalCount: reviews.length});
    }
    return ok({reviews: [
      {review: {reviewId: 'r1', content: '这句话值得反复读', abstract: '给岁月以文明', chapterName: '第二章 台球', createTime: 1700000200, star: -1}}
    ], hasMore: 0, totalCount: 1});
  }
  throw Error('unexpected gateway call ' + payload.api_name);
};

const server = createServer(async (req, res) => {
  const body = [];
  for await (const part of req) body.push(part);
  const request = new Request(origin + req.url, {method: req.method, headers: {
    ...req.headers, 'oai-authenticated-user-id': 'test-account'
  }, body: body.length ? Buffer.concat(body) : undefined});
  const out = await worker.fetch(request, env);
  res.writeHead(out.status, Object.fromEntries(out.headers));
  res.end(Buffer.from(await out.arrayBuffer()));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;

const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(fs.existsSync);
assert.ok(chrome, '未找到本机 Chrome 或 Edge');
const browser = await chromium.launch({executablePath: chrome, headless: true});
const shotsDir = path.resolve('tests/screenshots');
fs.mkdirSync(shotsDir, {recursive: true});
const artifactsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'study-e2e-'));
let passed = 0;
function check(name, ok, detail) {
  if (!ok) { console.log('FAIL ' + name + (detail !== undefined ? ' → ' + detail : '')); throw new Error(name); }
  passed++;
  console.log('PASS ' + name);
}

async function makePage(options = {}) {
  const context = await browser.newContext({viewport: {width: 1366, height: 900}, acceptDownloads: true, ...options});
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.stack || String(error)));
  page.on('console', message => {
    if (message.type() !== 'error') return;
    const text = message.text();
    if (!/favicon|ERR_NAME_NOT_RESOLVED|ERR_INTERNET|Failed to load resource|ERR_FAILED/.test(text)) errors.push(text);
  });
  return {context, page};
}
const visible = (page, selector) => page.waitForSelector(selector, {state: 'visible'});
const shot = async (page, name) => { await page.screenshot({path: path.join(shotsDir, name)}); };
async function setTheme(page, theme) {
  await page.evaluate(() => { location.hash = '#/settings'; });
  await visible(page, '[data-theme-val="' + theme + '"]');
  await page.click('[data-theme-val="' + theme + '"]');
  await page.waitForFunction(t => document.documentElement.dataset.theme === t, theme);
}
async function go(page, route) {
  await page.evaluate(r => { location.hash = r; }, route);
  await page.waitForFunction(r => document.querySelector('.view.on')?.id === 'view-' + r.split('?')[0], route.split('?')[0]);
}

try {
  // 云端初始状态：两道错题 / 待复习题，一道已掌握题
  const today = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Shanghai'}).format(new Date());
  const state = {
    schema: 2, settings: {dailyGoal: 3}, courses: [], resources: [], days: {},
    algo: {problems: [
      {id: 'p1', title: '反转链表', platform: 'leetcode', difficulty: 'easy', url: 'https://leetcode.cn/problems/reverse-linked-list/',
        status: 'doing', tags: ['链表', '递归'], note: '注意断链顺序', attempts: 1, firstDone: today, lastAt: today, createdAt: Date.now(),
        statement: ['给你单链表的头节点 `head`，请反转链表。', '', '```text', '输入：1 → 2 → 3', '输出：3 → 2 → 1', '```'].join('\n'),
        analysis: ['## 双指针', '', '用 `pre` 记录前驱，逐个反转指针。', '', '```java', 'class Solution {', '  public ListNode reverseList(ListNode head) {', '    ListNode pre = null;', '    while (head != null) { ListNode next = head.next; head.next = pre; pre = head; head = next; }', '    return pre;', '  }', '}', '```'].join('\n'),
        training: [{id: 't1', date: today, minutes: 12, result: '看提示', reason: '遗漏保存后继节点', code: 'return pre;'}],
        practiceNotes: [{round: 1, date: today, note: '先存后继再断链'}], syncAttempts: []},
      {id: 'p2', title: '有效括号', platform: 'leetcode', difficulty: 'medium', url: '', status: 'review', tags: ['栈'],
        note: '', attempts: 2, firstDone: today, lastAt: today, createdAt: Date.now(), statement: '给定一个只包括括号的字符串，判断是否有效。', analysis: '',
        training: [{id: 't2', date: today, minutes: 20, result: '未通过', reason: '边界没处理', code: ''}], practiceNotes: [], syncAttempts: []},
      {id: 'p3', title: '两数之和', platform: 'leetcode', difficulty: 'easy', url: '', status: 'mastered', tags: ['哈希表'],
        note: '', attempts: 1, firstDone: today, lastAt: today, createdAt: Date.now(), statement: '', analysis: '哈希表一次遍历。',
        training: [{id: 't3', date: today, minutes: 8, result: '独立完成', reason: '', code: ''}], practiceNotes: [], syncAttempts: []}
    ], history: []}
  };
  const seed = await realFetch(origin + '/api/study', {
    method: 'PUT', headers: {'Content-Type': 'application/json', 'X-Study-Account': 'test-account'},
    body: JSON.stringify({revision: 0, state})
  });
  assert.equal(seed.status, 200, '种子数据写入失败');

  const {page} = await makePage();
  await page.goto(origin + '/#/algo');
  await visible(page, '#view-algo.on');

  // ---------- 构建产物：首屏打包与动态 chunk ----------
  const initial = await page.evaluate(() => performance.getEntriesByType('resource').filter(r => r.name.includes('/js/')).map(r => r.name.split('/').pop()));
  check('首屏只加载打包后的主包与共享 chunk', initial.filter(f=>f==='boot.js').length===1 && initial.filter(f=>/^main-[\w-]+\.js$/.test(f)).length===1 && initial.filter(f=>f!=='boot.js').length<=3, initial.join(','));
  check('首屏不加载第三方脚本或源模块', !initial.includes('hot-lessons.js') && initial.every(f => /^(boot|(?:main|chunk)-[\w-]+)\.js$/.test(f)), initial.join(','));
  await page.selectOption('#algoSet', 'hot100');
  await page.waitForSelector('[data-act="hot-doc"]');
  await page.click('[data-act="hot-doc"]');
  await page.waitForSelector('.hot-preview', {timeout: 8000});
  await wait(250);
  const afterDoc = await page.evaluate(() => performance.getEntriesByType('resource').filter(r => r.name.includes('/js/')).map(r => r.name.split('/').pop()));
  check('打开题解时才按需加载题解 chunk', afterDoc.length > initial.length, afterDoc.join(','));
  await page.selectOption('#algoSet', 'mine');
  await page.waitForSelector('#view-algo .algo-row');
  await wait(250);

  // ---------- Anki 错题导出 ----------
  await page.click('[data-act="algo-anki"]');
  await visible(page, '#ankiExport .anki-item');
  const items = await page.locator('#ankiExport .anki-item').count();
  const modalText = await page.locator('#ankiExport').innerText();
  check('Anki 弹窗默认列出错题与待复习题（2 题）', items === 2, items);
  check('错题列表显示标题与错因摘要', /反转链表/.test(modalText) && /有效括号/.test(modalText) && /看提示/.test(modalText) && /未通过/.test(modalText) && /待复习/.test(modalText), modalText.slice(0, 200));
  await page.click('[data-anki-scope="all"]');
  await page.waitForFunction(() => document.querySelectorAll('#ankiExport .anki-item').length === 3);
  check('切到全部题目列出 3 题', await page.locator('#ankiExport .anki-item').count() === 3);
  await page.click('[data-anki-scope="weak"]');
  await page.waitForFunction(() => document.querySelectorAll('#ankiExport .anki-item').length === 2);
  await page.uncheck('#ankiAll');
  check('取消全选后已选 0 题', await page.locator('#ankiExport [data-anki-id]:checked').count() === 0 && /已选 0 \/ 2 题/.test(await page.locator('#ankiCount').innerText()));
  await page.check('#ankiAll');
  check('全选恢复 2 题', await page.locator('#ankiExport [data-anki-id]:checked').count() === 2 && /已选 2 \/ 2 题/.test(await page.locator('#ankiCount').innerText()));
  const exportFile = path.join(artifactsDir, 'anki-export.json');
  await page.click('details:has(#ankiJsonBtn) summary');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#ankiJsonBtn')]);
  await download.saveAs(exportFile);
  await page.click('#modalFoot [data-act=close-modal]');
  check('下载文件名含日期', /^学习打卡-错题-\d{4}-\d{2}-\d{2}\.json$/.test(download.suggestedFilename()), download.suggestedFilename());
  const exported = JSON.parse(fs.readFileSync(exportFile, 'utf8'));
  const card1 = exported.problems.find(p => p.title === '反转链表');
  const card2 = exported.problems.find(p => p.title === '有效括号');
  check('导出 JSON 含 2 道错题且结构完整', exported.version === 1 && exported.problems.length === 2 && !!card1 && !!card2 && !exported.problems.some(p => p.title === '两数之和'), JSON.stringify(exported.problems.map(p => p.title)));
  check('卡片正面包含题面与题目描述', card1.front.includes('反转链表') && card1.front.includes('给你单链表的头节点') && card1.front.includes('输入：1 → 2 → 3'), card1.front.slice(0, 120));
  check('卡片背面包含解析、错因、代码与心得', card1.back.includes('双指针') && card1.back.includes('遗漏保存后继节点') && card1.back.includes('return pre;') && card1.back.includes('先存后继再断链') && card2.back.includes('边界没处理') && card2.back.includes('还没有填写解析'), card1.back.slice(0, 160));
  check('卡片标签含学习打卡 / 错题 / 知识标签', ['学习打卡', '算法错题', '错题', '链表'].every(t => card1.tags.includes(t)), card1.tags.join(','));

  // genanki 脚本：浏览器下载的 JSON → .apkg，并验证 sqlite 内容与可重复导入的稳定 GUID
  const python = [process.env.PYTHON,'python','python3'].filter(Boolean).find(p=>{
    try{execFileSync(p,['--version'],{stdio:'ignore'});return true;}catch{return false;}
  });
  if (python) {
    const script = path.resolve('tools/anki-local/export_wrong.py');
    if (fs.existsSync(script)) {
      const envPy = {...process.env, PYTHONIOENCODING: 'utf-8'};
      const apkg = path.join(artifactsDir, 'wrong.apkg');
      const run = execFileSync(python, ['-X', 'utf8', '-B', script, exportFile, '--out', apkg], {encoding: 'utf8', env: envPy});
      check('genanki 脚本生成 .apkg 卡包', fs.existsSync(apkg) && /已生成卡包/.test(run) && /共 2 张卡片/.test(run), run.trim());
      const verifyPy = `
import json, sqlite3, tempfile, zipfile, pathlib, sys
z = zipfile.ZipFile(sys.argv[1])
with tempfile.TemporaryDirectory() as d:
    db = pathlib.Path(d) / 'c.anki2'
    db.write_bytes(z.read('collection.anki2'))
    con = sqlite3.connect(str(db))
    notes = con.execute('select guid, tags, flds from notes order by id').fetchall()
    cards = con.execute('select count(*) from cards').fetchone()[0]
    models = con.execute('select models from col').fetchone()[0]
    decks = con.execute('select decks from col').fetchone()[0]
    con.close()
print(json.dumps({'notes': len(notes), 'cards': cards, 'guids': [n[0] for n in notes],
  'tags': [n[1] for n in notes], 'fields': [n[2].split('\\x1f') for n in notes],
  'models': list(json.loads(models).values()), 'decks': list(json.loads(decks).values())}, ensure_ascii=False))
`;
      const info = JSON.parse(execFileSync(python, ['-X', 'utf8', '-c', verifyPy, apkg], {encoding: 'utf8', env: envPy}));
      const model = info.models.find(m => m.name === '学习打卡错题');
      const deck = info.decks.find(d => d.name === '学习打卡::算法错题');
      check('apkg 内含 2 张卡片、自定义模型与牌组', info.notes === 2 && info.cards === 2 && !!model && !!deck && model.flds.length === 2, JSON.stringify({notes: info.notes, cards: info.cards}));
      const fieldsJoined = info.fields.map(f => f.join('\n')).join('\n');
      check('apkg 字段保留题目、解析与错因', fieldsJoined.includes('反转链表') && fieldsJoined.includes('双指针') && fieldsJoined.includes('遗漏保存后继节点') && fieldsJoined.includes('有效括号'), fieldsJoined.slice(0, 120));
      const apkg2 = path.join(artifactsDir, 'wrong-2.apkg');
      execFileSync(python, ['-X', 'utf8', '-B', script, exportFile, '--out', apkg2], {encoding: 'utf8', env: envPy});
      const info2 = JSON.parse(execFileSync(python, ['-X', 'utf8', '-c', verifyPy, apkg2], {encoding: 'utf8', env: envPy}));
      check('重复导出 GUID 稳定，Anki 重复导入会更新原卡片', JSON.stringify(info2.guids) === JSON.stringify(info.guids), info2.guids.join(','));
    } else {
      console.log('SKIP genanki 脚本不在预期路径：' + script);
    }
  } else {
    console.log('SKIP 未找到 Python，跳过 genanki 脚本验证');
  }

  // ---------- 微信读书：连接、统计、划线/想法 ----------
  await go(page, 'weread');
  await visible(page, '#wrKey');
  await page.fill('#wrKey', 'wrk-e2e-key-1234');
  await page.click('[data-act="wr-connect"]');
  await visible(page, '#view-weread .wr-stats .wr-stat');
  check('连接后显示书架 2 项', await page.locator('#view-weread .wr-slot').count() === 2);
  const order = await page.evaluate(() => [...document.querySelectorAll('#view-weread > .card, #view-weread > .stat-grid')].map(el => el.classList.contains('stat-grid') ? 'stats4' : el.querySelector('#wrList') ? 'shelf' : el.classList.contains('wr-stats-card') ? 'reading-stats' : 'other'));
  check('书架保持原位置：位于 4 张统计卡之后，阅读统计卡放在书架下方', JSON.stringify(order) === JSON.stringify(['stats4', 'shelf', 'reading-stats']), JSON.stringify(order));
  const statsText = (await page.locator('#view-weread .wr-stats').innerText()).replace(/\s+/g, ' ');
  check('阅读统计显示本周/本月/今年/累计四个周期', /本周/.test(statsText) && /1 小时 0 分钟/.test(statsText) && /本月/.test(statsText) && /2 小时 35 分钟/.test(statsText) && /今年/.test(statsText) && /20 小时 0 分钟/.test(statsText) && /累计/.test(statsText) && /100 小时 0 分钟/.test(statsText), statsText);
  check('统计同时显示阅读天数', /3 天/.test(statsText) && /6 天/.test(statsText) && /50 天/.test(statsText) && /200 天/.test(statsText), statsText);
  check('页面不回显 API Key，只显示尾号', !(await page.content()).includes('wrk-e2e-key-1234') && /wrk-…1234/.test(await page.locator('#view-weread .sub').innerText()));
  await page.click('#view-weread .wr-slot');
  await visible(page, '#modal.on .wr-thought');
  await page.waitForFunction(() => /42%/.test(document.querySelector('#modal.on .wr-progress b')?.textContent || ''));
  const notesText = (await page.locator('#modal.on .wr-notes').innerText()).replace(/\s+/g, ' ');
  check('书籍详情显示单书进度 42%', /42%/.test(await page.locator('#modal.on .wr-progress b').innerText()));
  check('书籍详情显示划线（含章节）', /弱小和无知不是生存的障碍/.test(notesText) && /给岁月以文明，而不是给文明以岁月/.test(notesText) && /第一章 科学边界/.test(notesText) && /第二章 台球/.test(notesText), notesText);
  check('书籍详情显示想法（含原文与章节）', /这句话值得反复读/.test(notesText) && /划线 \/ 想法/.test(notesText) && /划线 2 · 想法 1/.test(notesText), notesText);
  const notesBefore = gatewayCalls.filter(c => c.startsWith('/book/bookmarklist')).length;
  await page.click('#modal.on [data-act="wr-notes"]');
  await page.waitForFunction(() => /更新笔记/.test(document.querySelector('#modal.on .wr-notes-head button')?.textContent || '') && !document.querySelector('#modal.on .wr-notes-head button')?.disabled);
  await wait(150);
  check('「更新笔记」会强制重新拉取划线', gatewayCalls.filter(c => c.startsWith('/book/bookmarklist')).length > notesBefore, gatewayCalls.join(','));
  await wait(500);
  await shot(page, 'desktop-weread-detail-light.png');
  await page.click('#modalFoot [data-act="close-modal"]');

  // ---------- 微信读书第二本书：笔记分页 / 筛选 / 长文展开 / 截断提示 ----------
  const callsBeforeNotes = gatewayCalls.filter(c => c.startsWith('/book/bookmarklist')).length;
  await page.click('#view-weread .wr-slot[data-index="1"]');
  await visible(page, '#modal.on .wr-thought');
  await page.waitForFunction(() => /划线 205 · 想法 25/.test(document.querySelector('#modal.on .wr-notes')?.textContent || ''));
  const b2NotesText = (await page.locator('#modal.on .wr-notes').innerText()).replace(/\s+/g, ' ');
  check('笔记头部显示完整数量与截断提示', /划线 205 · 想法 25/.test(b2NotesText) && /内容较多/.test(b2NotesText) && /已保留最新 200 条/.test(b2NotesText), b2NotesText.slice(0, 180));
  check('首屏只加载 20 条划线与 20 条想法并提供加载更多', await page.locator('#modal.on .wr-mark').count() === 20 && await page.locator('#modal.on .wr-thought').count() === 20 && await page.locator('#modal.on [data-act="wr-notes-more"]').count() === 1);
  const longMark = page.locator('#modal.on .wr-mark .wr-note-text.long').first();
  check('长划线默认折叠并可展开查看', await longMark.count() === 1 && await page.locator('#modal.on .wr-mark [data-act="wr-note-toggle"]').first().innerText() === '展开全文');
  await page.locator('#modal.on .wr-mark [data-act="wr-note-toggle"]').first().click();
  check('点击展开后长文完整显示', await longMark.evaluate(el => el.classList.contains('expanded')) && await page.locator('#modal.on .wr-mark [data-act="wr-note-toggle"]').first().innerText() === '收起');
  await page.fill('#wrNotesSearch', '第205条');
  await page.waitForFunction(() => document.querySelectorAll('#modal.on .wr-mark').length === 1);
  check('搜索可过滤划线与想法', await page.locator('#modal.on .wr-thought').count() === 0 && /第205条/.test(await page.locator('#modal.on .wr-mark').innerText()));
  // 搜索不再局限于已加载的前 20 条：第 30 条划线在完整缓存里但不在首屏。
  await page.fill('#wrNotesSearch', '第二本书划线30');
  await waitVisibleText(page,'#modal.on .wr-notes-list-wrap',async text=>(await page.locator('#modal.on .wr-mark').count()) === 1 && /第二本书划线30/.test(text || ''));
  check('搜索覆盖完整缓存而非仅已加载的 20 条', await page.locator('#modal.on .wr-mark').count() === 1 && /完整缓存筛选：划线 1 条 · 想法 0 条/.test(await page.locator('#modal.on .wr-notes-list-wrap').innerText().then(t => t.replace(/\s+/g, ' '))));
  await page.fill('#wrNotesSearch', '');
  await page.waitForFunction(() => document.querySelectorAll('#modal.on .wr-mark').length === 20 && document.querySelectorAll('#modal.on .wr-thought').length === 20);
  await page.selectOption('#wrNotesChapter', '第四章 面壁者');
  await page.waitForFunction(() => document.querySelectorAll('#modal.on .wr-mark').length === 20 && document.querySelectorAll('#modal.on .wr-thought').length === 13);
  const chapterInfo = (await page.locator('#modal.on .wr-notes-list-wrap').innerText()).replace(/\s+/g, ' ');
  check('按章节筛选覆盖完整缓存并返回该章节全部匹配分页', /第二本书划线187/.test(chapterInfo) && /完整缓存筛选：划线 100 条 · 想法 13 条/.test(chapterInfo), chapterInfo.slice(0, 200));
  await page.selectOption('#wrNotesChapter', '');
  await page.waitForFunction(() => document.querySelectorAll('#modal.on .wr-mark').length === 20 && document.querySelectorAll('#modal.on .wr-thought').length === 20);
  const callsBeforeMore = gatewayCalls.filter(c => c.startsWith('/book/bookmarklist')).length;
  await page.click('#modal.on [data-act="wr-notes-more"]');
  await page.waitForFunction(() => document.querySelectorAll('#modal.on .wr-mark').length === 40 && document.querySelectorAll('#modal.on .wr-thought').length === 25);
  const moreText = (await page.locator('#modal.on .wr-notes-more').innerText()).replace(/\s+/g, ' ');
  check('加载更多追加下一页且不重复请求网关', await page.locator('#modal.on .wr-mark').count() === 40 && await page.locator('#modal.on .wr-thought').count() === 25 && /已加载 划线 40 条 · 想法 25 条/.test(moreText) && callsBeforeMore === callsBeforeNotes + 1 && gatewayCalls.filter(c => c.startsWith('/book/bookmarklist')).length === callsBeforeMore, moreText + ' / ' + callsBeforeMore + '→' + gatewayCalls.filter(c => c.startsWith('/book/bookmarklist')).length);
  await page.evaluate(() => { const body = document.querySelector('#modalBody'); if (body) body.scrollTop = 0; });
  await wait(300);
  await shot(page, 'desktop-weread-notes-light.png');
  await page.click('#modalFoot [data-act="close-modal"]');

  // 搜索 / 章节筛选下更新笔记后继续加载更多，必须保持同一查询条件，不能混入未筛选分页。
  await page.click('#view-weread .wr-slot[data-index="1"]');
  await visible(page, '#modal.on .wr-thought');
  await page.waitForFunction(() => document.querySelectorAll('#modal.on .wr-mark').length === 20 && document.querySelectorAll('#modal.on .wr-thought').length === 20);
  await page.fill('#wrNotesSearch', '第二本书划线');
  await page.waitForFunction(() => document.querySelectorAll('#modal.on .wr-mark').length === 20 &&
    document.querySelectorAll('#modal.on .wr-thought').length === 0 &&
    /完整缓存筛选：划线 199 条 · 想法 0 条/.test(document.querySelector('#modal.on .wr-notes-list-wrap')?.textContent || '') &&
    !document.querySelector('#modal.on .wr-notes-head [data-act="wr-notes"]')?.disabled);
  const callsBeforeFilteredUpdate = gatewayCalls.filter(c => c.startsWith('/book/bookmarklist')).length;
  await page.click('#modal.on .wr-notes-head [data-act="wr-notes"]');
  await page.waitForFunction(() => {
    const input = document.querySelector('#wrNotesSearch');
    const btn = document.querySelector('#modal.on .wr-notes-head [data-act="wr-notes"]');
    return input?.value === '第二本书划线' && /更新笔记/.test(btn?.textContent || '') && !btn?.disabled &&
      document.querySelectorAll('#modal.on .wr-mark').length === 20 &&
      document.querySelectorAll('#modal.on .wr-thought').length === 0 &&
      /完整缓存筛选：划线 199 条 · 想法 0 条/.test(document.querySelector('#modal.on .wr-notes-list-wrap')?.textContent || '');
  });
  check('搜索状态下更新笔记保留关键词与筛选结果并强制拉取', gatewayCalls.filter(c => c.startsWith('/book/bookmarklist')).length > callsBeforeFilteredUpdate && await page.inputValue('#wrNotesSearch') === '第二本书划线');
  await page.click('#modal.on [data-act="wr-notes-more"]');
  await page.waitForFunction(() => document.querySelectorAll('#modal.on .wr-mark').length === 40 &&
    document.querySelectorAll('#modal.on .wr-thought').length === 0 &&
    /已加载 划线 40 条 · 想法 0 条/.test(document.querySelector('#modal.on .wr-notes-more')?.textContent || ''));
  const filteredMarks = await page.evaluate(() => [...document.querySelectorAll('#modal.on .wr-mark')].map(el => el.textContent || ''));
  check('搜索状态下更新后加载更多仍用同一查询条件，不混入未筛选笔记', filteredMarks.length === 40 && filteredMarks.every(text => text.includes('第二本书划线')));
  await page.fill('#wrNotesSearch', '');
  await page.waitForFunction(() => document.querySelectorAll('#modal.on .wr-mark').length === 20 && document.querySelectorAll('#modal.on .wr-thought').length === 20);
  await page.selectOption('#wrNotesChapter', '第四章 面壁者');
  await page.waitForFunction(() => document.querySelectorAll('#modal.on .wr-mark').length === 20 &&
    document.querySelectorAll('#modal.on .wr-thought').length === 13 &&
    /完整缓存筛选：划线 100 条 · 想法 13 条/.test(document.querySelector('#modal.on .wr-notes-list-wrap')?.textContent || ''));
  const callsBeforeChapterUpdate = gatewayCalls.filter(c => c.startsWith('/book/bookmarklist')).length;
  await page.click('#modal.on .wr-notes-head [data-act="wr-notes"]');
  await page.waitForFunction(() => {
    const chapter = document.querySelector('#wrNotesChapter');
    const btn = document.querySelector('#modal.on .wr-notes-head [data-act="wr-notes"]');
    return chapter?.value === '第四章 面壁者' && /更新笔记/.test(btn?.textContent || '') && !btn?.disabled &&
      document.querySelectorAll('#modal.on .wr-mark').length === 20 &&
      document.querySelectorAll('#modal.on .wr-thought').length === 13 &&
      /完整缓存筛选：划线 100 条 · 想法 13 条/.test(document.querySelector('#modal.on .wr-notes-list-wrap')?.textContent || '');
  });
  check('章节筛选状态下更新笔记保留章节条件与筛选结果并强制拉取', gatewayCalls.filter(c => c.startsWith('/book/bookmarklist')).length > callsBeforeChapterUpdate && await page.inputValue('#wrNotesChapter') === '第四章 面壁者');
  await page.click('#modal.on [data-act="wr-notes-more"]');
  await page.waitForFunction(() => document.querySelectorAll('#modal.on .wr-mark').length === 40 &&
    document.querySelectorAll('#modal.on .wr-thought').length === 13 &&
    /已加载 划线 40 条 · 想法 13 条/.test(document.querySelector('#modal.on .wr-notes-more')?.textContent || ''));
  const chapterMarks = await page.evaluate(() => [...document.querySelectorAll('#modal.on .wr-mark')].map(el => el.textContent || ''));
  check('章节筛选状态下更新后加载更多仍保持章节条件', chapterMarks.length === 40 && chapterMarks.every(text => text.includes('第四章 面壁者')));
  await page.click('#modalFoot [data-act="close-modal"]');
  await page.reload();
  await visible(page, '#view-weread .wr-stats .wr-stat');
  check('刷新页面后无需重连直接显示统计与书架', (await page.locator('#wrKey').count()) === 0 && await page.locator('#view-weread .wr-slot').count() === 2 && await page.locator('#view-weread .wr-stat').count() === 4);

  // 跨设备刷新缓存后分页：手机端仍停留在旧快照，加载更多必须检测版本变化并重取第一页。
  const refreshOtherDeviceNotes = async () => {
    const res = await realFetch(origin + '/api/weread?notes=b2&fresh=1', {headers: {'oai-authenticated-user-id': 'test-account'}});
    assert.equal(res.status, 200);
    return (await res.json()).notes;
  };
  await page.click('#view-weread .wr-slot[data-index="1"]');
  await visible(page, '#modal.on .wr-thought');
  await page.waitForFunction(() => document.querySelectorAll('#modal.on .wr-mark').length === 20 && document.querySelectorAll('#modal.on .wr-thought').length === 20);
  await page.fill('#wrNotesSearch', '第二本书的想法');
  await page.waitForFunction(() => document.querySelectorAll('#modal.on .wr-mark').length === 0 &&
    document.querySelectorAll('#modal.on .wr-thought').length === 20 &&
    /完整缓存筛选：划线 0 条 · 想法 25 条/.test(document.querySelector('#modal.on .wr-notes-list-wrap')?.textContent || ''));
  e2eB2ExtraReviews.push({review: {
    reviewId: 'b2new26', content: '第二本书的想法26（其他设备新增）', abstract: '其他设备新增摘要',
    chapterName: '第四章 面壁者', createTime: 1700003000, star: 1
  }});
  const insertedCache = await refreshOtherDeviceNotes();
  assert.equal(insertedCache.reviews[0].content, '第二本书的想法26（其他设备新增）');
  await page.click('#modal.on [data-act="wr-notes-more"]');
  await page.waitForFunction(() => {
    const notice = document.querySelector('#modal.on .wr-notes-notice');
    const input = document.querySelector('#wrNotesSearch');
    return /笔记已更新/.test(notice?.textContent || '') && /已重新加载第一页/.test(notice?.textContent || '') &&
      input?.value === '第二本书的想法' &&
      document.querySelectorAll('#modal.on .wr-mark').length === 0 &&
      document.querySelectorAll('#modal.on .wr-thought').length === 20 &&
      /想法 26/.test(document.querySelector('#modal.on .wr-notes-head')?.textContent || '');
  });
  const reloadedInsertTexts = await page.evaluate(() => [...document.querySelectorAll('#modal.on .wr-thought')].map(el => el.textContent || ''));
  check('其他设备新增笔记后加载更多检测到缓存版本变化，保留关键词并提示重载第一页',
    reloadedInsertTexts.length === 20 && new Set(reloadedInsertTexts).size === 20 &&
    reloadedInsertTexts[0].includes('其他设备新增') && await page.inputValue('#wrNotesSearch') === '第二本书的想法');
  await page.click('#modal.on [data-act="wr-notes-more"]');
  await page.waitForFunction(() => document.querySelectorAll('#modal.on .wr-thought').length === 26 &&
    document.querySelectorAll('#modal.on .wr-mark').length === 0 &&
    !document.querySelector('#modal.on .wr-notes-notice'));
  const insertedTexts = await page.evaluate(() => [...document.querySelectorAll('#modal.on .wr-thought')].map(el => el.textContent || ''));
  check('重载第一页后继续加载更多得到新版本全部笔记且无重复',
    insertedTexts.length === 26 && new Set(insertedTexts).size === 26 &&
    insertedTexts.filter(text => text.includes('其他设备新增')).length === 1);
  await page.fill('#wrNotesSearch', '');
  await page.waitForFunction(() => document.querySelectorAll('#modal.on .wr-mark').length === 20 && document.querySelectorAll('#modal.on .wr-thought').length === 20);
  await page.selectOption('#wrNotesChapter', '第四章 面壁者');
  await page.waitForFunction(() => document.querySelectorAll('#modal.on .wr-mark').length === 20 &&
    document.querySelectorAll('#modal.on .wr-thought').length === 14 &&
    /完整缓存筛选：划线 100 条 · 想法 14 条/.test(document.querySelector('#modal.on .wr-notes-list-wrap')?.textContent || ''));
  e2eB2DeletedReviews.add('b2r24');
  const deletedCache = await refreshOtherDeviceNotes();
  assert.equal(deletedCache.counts.reviews, 25);
  await page.click('#modal.on [data-act="wr-notes-more"]');
  await page.waitForFunction(() => {
    const notice = document.querySelector('#modal.on .wr-notes-notice');
    const chapter = document.querySelector('#wrNotesChapter');
    return /笔记已更新/.test(notice?.textContent || '') && /已重新加载第一页/.test(notice?.textContent || '') &&
      chapter?.value === '第四章 面壁者' &&
      document.querySelectorAll('#modal.on .wr-mark').length === 20 &&
      document.querySelectorAll('#modal.on .wr-thought').length === 13 &&
      /想法 25/.test(document.querySelector('#modal.on .wr-notes-head')?.textContent || '') &&
      /完整缓存筛选：划线 100 条 · 想法 13 条/.test(document.querySelector('#modal.on .wr-notes-list-wrap')?.textContent || '');
  });
  const reloadedDeleteThoughts = await page.evaluate(() => [...document.querySelectorAll('#modal.on .wr-thought')].map(el => el.textContent || ''));
  check('其他设备删除笔记后加载更多检测到缓存版本变化，保留章节筛选且不显示已删除笔记',
    reloadedDeleteThoughts.length === 13 && new Set(reloadedDeleteThoughts).size === 13 &&
    !reloadedDeleteThoughts.some(text => text.includes('第二本书的想法25')) &&
    await page.inputValue('#wrNotesChapter') === '第四章 面壁者');
  await page.click('#modal.on [data-act="wr-notes-more"]');
  await page.waitForFunction(() => document.querySelectorAll('#modal.on .wr-mark').length === 40 &&
    document.querySelectorAll('#modal.on .wr-thought').length === 13 &&
    !document.querySelector('#modal.on .wr-notes-notice'));
  const deletedChapterMarks = await page.evaluate(() => [...document.querySelectorAll('#modal.on .wr-mark')].map(el => el.textContent || ''));
  check('删除后重载第一页再加载更多仍保持章节条件且不重复',
    deletedChapterMarks.length === 40 && new Set(deletedChapterMarks).size === 40 &&
    deletedChapterMarks.every(text => text.includes('第四章 面壁者')) &&
    await page.inputValue('#wrNotesChapter') === '第四章 面壁者');
  await page.selectOption('#wrNotesChapter', '');
  await page.waitForFunction(() => document.querySelectorAll('#modal.on .wr-mark').length === 20 && document.querySelectorAll('#modal.on .wr-thought').length === 20);
  await page.click('#modalFoot [data-act="close-modal"]');

  // ---------- 多视口 / 双主题截图 ----------
  await setTheme(page, 'light');
  await go(page, 'today'); await visible(page, '#view-today.on');
  await shot(page, 'desktop-today-light.png');
  await go(page, 'weread'); await visible(page, '#view-weread .wr-slot'); await wait(700);
  await shot(page, 'desktop-weread-light.png');
  await go(page, 'algo'); await visible(page, '#view-algo.on');
  await page.click('[data-act="algo-anki"]'); await visible(page, '#ankiExport'); await wait(450);
  await shot(page, 'desktop-anki-light.png');
  await page.click('#modalFoot [data-act="close-modal"]'); await wait(200);

  await setTheme(page, 'dark');
  await go(page, 'today'); await visible(page, '#view-today.on');
  await shot(page, 'desktop-today-dark.png');
  await go(page, 'weread'); await visible(page, '#view-weread .wr-slot'); await wait(700);
  await shot(page, 'desktop-weread-dark.png');
  await page.click('#view-weread .wr-slot[data-index="1"]');
  await visible(page, '#modal.on .wr-thought'); await wait(500);
  await page.evaluate(() => { const body = document.querySelector('#modalBody'); if (body) body.scrollTop = 0; });
  check('深色主题下笔记详情分页与筛选正常显示', await page.locator('#modal.on .wr-notes-tools').count() === 1 && await page.locator('#modal.on .wr-mark').count() === 20);
  await shot(page, 'desktop-weread-notes-dark.png');
  await page.click('#modalFoot [data-act="close-modal"]');
  await wait(150);
  await go(page, 'algo'); await visible(page, '#view-algo.on');
  await page.click('[data-act="algo-anki"]'); await visible(page, '#ankiExport'); await wait(450);
  await shot(page, 'desktop-anki-dark.png');
  await page.click('#modalFoot [data-act="close-modal"]'); await wait(200);

  // 平板宽度
  await page.setViewportSize({width: 820, height: 1180});
  await setTheme(page, 'light');
  await go(page, 'weread'); await visible(page, '#view-weread .wr-slot'); await wait(700);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '平板宽度溢出');
  await shot(page, 'tablet-weread-light.png');
  await page.setViewportSize({width: 1366, height: 900});

  // 手机视口
  const phone = await makePage({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, deviceScaleFactor: 2});
  await phone.page.goto(origin + '/#/weread');
  await visible(phone.page, '#view-weread .wr-slot'); await wait(700);
  check('手机宽度下微信读书不横向溢出', await phone.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await shot(phone.page, 'mobile-weread-light.png');
  await phone.page.click('#view-weread .wr-slot');
  await visible(phone.page, '#modal.on .wr-thought'); await wait(700);
  await shot(phone.page, 'mobile-weread-detail-light.png');
  await phone.page.click('#modalFoot [data-act="close-modal"]');
  await setTheme(phone.page, 'dark');
  await go(phone.page, 'weread'); await visible(phone.page, '#view-weread .wr-slot'); await wait(700);
  await shot(phone.page, 'mobile-weread-dark.png');
  await go(phone.page, 'algo'); await visible(phone.page, '#view-algo.on');
  check('手机宽度下算法页不横向溢出', await phone.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await phone.page.click('[data-act="algo-anki"]'); await visible(phone.page, '#ankiExport'); await wait(500);
  check('手机宽度下 Anki 弹窗不横向溢出', await phone.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await shot(phone.page, 'mobile-anki-dark.png');
  await phone.page.click('#modalFoot [data-act="close-modal"]');
  await go(phone.page, 'today'); await visible(phone.page, '#view-today.on');
  check('手机宽度下今日页不横向溢出', await phone.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await shot(phone.page, 'mobile-today-dark.png');
  await phone.context.close();

  // ---------- PWA：manifest、图标、Service Worker 离线兜底 ----------
  const pwa = await makePage({viewport: {width: 1024, height: 800}});
  await pwa.page.goto(origin + '/#/today');
  await pwa.page.waitForFunction(() => document.querySelector('#cloudPanel')?.dataset.status === 'ok');
  const manifest = await pwa.page.evaluate(async () => {
    const res = await fetch('/manifest.webmanifest');
    return {status: res.status, json: await res.json()};
  });
  check('manifest 可访问并声明图标', manifest.status === 200 && manifest.json.icons.length >= 2 && manifest.json.name.length > 0);
  const iconOk = await pwa.page.evaluate(async () => {
    const res = await fetch('/icon-192.png');
    return res.ok && (res.headers.get('content-type') || '').startsWith('image/png');
  });
  check('PWA 图标返回 image/png', iconOk);
  await pwa.page.evaluate(() => navigator.serviceWorker.ready.then(reg => !!reg.active));
  await pwa.page.reload();
  await pwa.page.waitForSelector('#cloudPanel');
  await pwa.page.waitForFunction(() => !!navigator.serviceWorker.controller);
  check('Service Worker 已激活并接管页面', true);
  await pwa.context.setOffline(true);
  await pwa.page.reload({waitUntil: 'domcontentloaded'});
  await pwa.page.waitForFunction(() => document.body.textContent.includes('离线模式'));
  check('断网刷新保留今日页且提示本机保存', await pwa.page.locator('#view-today.on').count()===1 && /修改保存在本机/.test(await pwa.page.locator('body').innerText()));
  await pwa.context.setOffline(false);
  await pwa.page.reload();
  await pwa.page.waitForFunction(() => document.querySelector('#cloudPanel')?.dataset.status === 'ok');
  check('恢复联网后重新进入应用', await pwa.page.locator('#view-today.on').count() === 1);
  await pwa.context.close();
  await page.context().close();

  // ---------- Anki：自动到期题、导出筛选与 Hot 100 内置题解 ----------
  const currentStudy = await (await realFetch(origin + '/api/study', {headers: {'X-Study-Account': 'test-account'}})).json();
  check('云端已存在可追加的学习快照', !!currentStudy.state && currentStudy.revision >= 1, JSON.stringify(currentStudy).slice(0, 120));
  const yesterday = new Date(Date.parse(today + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
  const extraState = JSON.parse(JSON.stringify(currentStudy.state));
  const hot2 = extraState.algo.problems.find(p => p.id === 'p2');
  hot2.title = '有效的括号';
  hot2.url = 'https://leetcode.cn/problems/valid-parentheses/';
  extraState.algo.problems.push({
    id: 'p4', title: '自动到期题', platform: 'leetcode', difficulty: 'medium', url: '', status: 'doing', tags: ['动态规划'],
    note: '', statement: '自动到期题面描述', analysis: '自动到期题解析内容',
    attempts: 1, firstDone: yesterday, lastAt: yesterday, createdAt: Date.now(),
    training: [{id: 't4', date: yesterday, minutes: 10, result: '独立完成', reason: '', code: ''}],
    practiceNotes: [], syncAttempts: []
  });
  const putExtra = await realFetch(origin + '/api/study', {
    method: 'PUT', headers: {'Content-Type': 'application/json', 'X-Study-Account': 'test-account'},
    body: JSON.stringify({revision: currentStudy.revision, state: extraState})
  });
  check('追加自动到期题并更新 Hot 100 题目成功', putExtra.status === 200, putExtra.status);
  const extra = await makePage();
  await extra.page.goto(origin + '/#/algo');
  await visible(extra.page, '#view-algo.on');
  await extra.page.click('[data-act="algo-anki"]');
  await visible(extra.page, '#ankiExport .anki-item');
  const scopeText = (await extra.page.locator('#ankiExport .anki-scope').innerText()).replace(/\s+/g, ' ');
  check('导出筛选拆分为错题/今日待复习/看提示/历史错题/全部', /错题与待复习 3/.test(scopeText) && /今日待复习 2/.test(scopeText) && /看提示完成 1/.test(scopeText) && /历史错题 2/.test(scopeText) && /全部题目 4/.test(scopeText), scopeText);
  check('默认错题列表包含自动到期题', await extra.page.locator('#ankiExport .anki-item').count() === 3 && /自动到期题/.test(await extra.page.locator('#ankiList').innerText()));
  await extra.page.click('[data-anki-scope="due"]');
  await extra.page.waitForFunction(() => document.querySelectorAll('#ankiExport .anki-item').length === 2);
  const dueText = await extra.page.locator('#ankiList').innerText();
  check('今日待复习包含自动到期与手动标记题', /自动到期题/.test(dueText) && /今日到期/.test(dueText) && /有效的括号/.test(dueText) && /待复习/.test(dueText), dueText.slice(0, 160));
  await extra.page.click('[data-anki-scope="history"]');
  await extra.page.waitForFunction(() => document.querySelectorAll('#ankiExport .anki-item').length === 2);
  check('历史错题仅列做过错的题，不含自动到期题', /反转链表/.test(await extra.page.locator('#ankiList').innerText()) && !/自动到期题/.test(await extra.page.locator('#ankiList').innerText()));
  await extra.page.click('[data-anki-scope="hint"]');
  await extra.page.waitForFunction(() => document.querySelectorAll('#ankiExport .anki-item').length === 1);
  check('看提示完成独立成项', /反转链表/.test(await extra.page.locator('#ankiList').innerText()));
  await extra.page.click('[data-anki-scope="weak"]');
  await extra.page.waitForFunction(() => document.querySelectorAll('#ankiExport .anki-item').length === 3);
  await extra.page.check('#ankiBuiltin');
  await waitVisibleText(extra.page,'#ankiPreview .anki-card-back',async text=>/期待闭合的栈/.test(text || ''));
  const previewText = await extra.page.locator('#ankiPreview').innerText();
  check('卡片预览可用，未填解析的题自动补充 Hot 100 内置题解', /有效的括号/.test(previewText) && /给定一个只包括括号的字符串/.test(previewText) && /期待闭合的栈/.test(previewText) && /Hot 100 内置/.test(previewText) && /Deque/.test(previewText), previewText.slice(0, 180));
  await extra.page.uncheck('#ankiCode');
  await waitVisibleText(extra.page,'#ankiPreview .anki-card-back',async text=>!/Deque|stack\.push/.test(text || ''));
  check('关闭「包含 Java 代码」后预览去掉内置代码', !/Deque|stack\.push/.test(await extra.page.locator('#ankiPreview .anki-card-back').innerText()));
  const noCodeText = (await extra.page.locator('#ankiPreview').innerText()).replace(/\s+/g, ' ');
  check('关闭 Java 代码后仍保留题干与文字解析', /给定一个只包括括号的字符串/.test(noCodeText) && /期待闭合的栈/.test(noCodeText) && /记忆口诀/.test(noCodeText), noCodeText.slice(0, 260));
  await extra.page.check('#ankiCode');
  await waitVisibleText(extra.page,'#ankiPreview .anki-card-back',async text=>/Deque/.test(text || ''));
  await wait(300);
  await shot(extra.page, 'desktop-anki-builtin-light.png');
  await extra.page.click('details:has(#ankiJsonBtn) summary');
  const [builtinDl] = await Promise.all([extra.page.waitForEvent('download'), extra.page.click('#ankiJsonBtn')]);
  const builtinFile = path.join(artifactsDir, 'anki-builtin.json');
  await builtinDl.saveAs(builtinFile);
  const builtinExport = JSON.parse(fs.readFileSync(builtinFile, 'utf8'));
  const cardByTitle = Object.fromEntries(builtinExport.problems.map(p => [p.title, p]));
  check('内置题解导出 3 题，个人解析仍优先且内置解析非空', builtinExport.problems.length === 3 && !!cardByTitle['有效的括号'] && cardByTitle['有效的括号'].back.includes('期待闭合的栈') && !cardByTitle['有效的括号'].back.includes('还没有填写解析') && cardByTitle['有效的括号'].front.includes('给定一个只包括括号的字符串') && cardByTitle['自动到期题'].back.includes('自动到期题解析') && cardByTitle['反转链表'].back.includes('双指针'), JSON.stringify(builtinExport.problems.map(p => p.title)));
  await extra.context.close();

  // 相似题名 / 相似 slug 的集成回归：142 环 II、45 跳 II 不能配到 141/55；两数之和 II/III 不能配到两数之和
  const current2 = await (await realFetch(origin + '/api/study', {headers: {'X-Study-Account': 'test-account'}})).json();
  const matchState = JSON.parse(JSON.stringify(current2.state));
  matchState.algo.problems.push(
    {id: 'm142', title: '环形链表 II', platform: 'leetcode', difficulty: 'medium', url: 'https://leetcode.cn/problems/linked-list-cycle-ii/', status: 'doing', tags: ['链表'], note: '', statement: '', analysis: '', attempts: 0, training: [], practiceNotes: [], syncAttempts: []},
    {id: 'm45', title: '跳跃游戏 II', platform: 'leetcode', difficulty: 'medium', url: 'https://leetcode.cn/problems/jump-game-ii/description/', status: 'doing', tags: ['贪心'], note: '', statement: '', analysis: '', attempts: 0, training: [], practiceNotes: [], syncAttempts: []},
    {id: 'm2ii', title: '两数之和 II - 输入有序数组', platform: 'leetcode', difficulty: 'medium', url: 'https://leetcode.cn/problems/two-sum-ii-input-array-is-sorted/', status: 'doing', tags: ['数组'], note: '', statement: '', analysis: '', attempts: 0, training: [], practiceNotes: [], syncAttempts: []},
    {id: 'm2iii', title: '两数之和 III - 数据结构设计', platform: 'leetcode', difficulty: 'easy', url: '', status: 'doing', tags: ['哈希表'], note: '', statement: '', analysis: '', attempts: 0, training: [], practiceNotes: [], syncAttempts: []}
  );
  const putMatch = await realFetch(origin + '/api/study', {
    method: 'PUT', headers: {'Content-Type': 'application/json', 'X-Study-Account': 'test-account'},
    body: JSON.stringify({revision: current2.revision, state: matchState})
  });
  check('追加相似题名测试题成功', putMatch.status === 200, putMatch.status);
  const matchPage = await makePage();
  await matchPage.page.goto(origin + '/#/algo');
  await visible(matchPage.page, '#view-algo.on');
  await matchPage.page.click('[data-act="algo-anki"]');
  await visible(matchPage.page, '#ankiExport .anki-item');
  await matchPage.page.click('[data-anki-scope="all"]');
  await matchPage.page.waitForFunction(() => document.querySelectorAll('#ankiExport .anki-item').length === 8);
  const metaByTitle = await matchPage.page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#ankiExport .anki-item')].map(el => [el.querySelector('b')?.textContent || '', el.querySelector('em')?.textContent || ''])));
  check('142 环形链表 II 与 45 跳跃游戏 II 命中内置题解，两数之和 II/III 不误配', metaByTitle['环形链表 II'].includes('有内置题解') && metaByTitle['跳跃游戏 II'].includes('有内置题解') && metaByTitle['两数之和 II - 输入有序数组'].includes('无解析') && !metaByTitle['两数之和 II - 输入有序数组'].includes('有内置题解') && metaByTitle['两数之和 III - 数据结构设计'].includes('无解析'), JSON.stringify(metaByTitle));
  await matchPage.page.uncheck('#ankiAll');
  await matchPage.page.check('[data-anki-id="m142"]');
  await matchPage.page.check('#ankiBuiltin');
  await waitVisibleText(matchPage.page,'#ankiPreview',async text=>/LeetCode 142\. 环形链表 II/.test(text || ''));
  const preview142 = await matchPage.page.locator('#ankiPreview').innerText();
  check('环形链表 II 导出预览使用 142 的内置题解而非 141', /LeetCode 142\. 环形链表 II/.test(preview142) && !/LeetCode 141\./.test(preview142) && /Hot 100 内置/.test(preview142), preview142.slice(0, 160));
  await matchPage.page.uncheck('#ankiCode');
  await waitVisibleText(matchPage.page,'#ankiPreview .anki-card-back',async text=>!/class Solution|Deque|ListNode/.test(text || ''));
  const strip142 = await matchPage.page.locator('#ankiPreview').innerText();
  check('关闭 Java 代码后 142 的 text 输入输出示例与解析文字仍保留', /LeetCode 142\. 环形链表 II/.test(strip142) && /输入/.test(strip142) && /输出/.test(strip142) && /从相遇点找入口/.test(strip142) && !/class Solution/.test(strip142), strip142.slice(0, 240));
  await matchPage.page.check('#ankiCode');
  await matchPage.page.uncheck('[data-anki-id="m142"]');
  await matchPage.page.check('[data-anki-id="m2ii"]');
  await waitVisibleText(matchPage.page,'#ankiPreview .anki-card-back',async text=>/还没有填写解析/.test(text || ''));
  const preview2ii = await matchPage.page.locator('#ankiPreview').innerText();
  check('两数之和 II 打开内置题解选项也不会误用两数之和的内置题解', /还没有填写解析/.test(preview2ii) && !/Hot 100 内置/.test(preview2ii) && !/LeetCode 1\. 两数之和/.test(preview2ii), preview2ii.slice(0, 180));
  await matchPage.context.close();

  // ---------- Obsidian：同步预览、生成区标记、手写内容保护与冲突选择 ----------
  const obsCtx = await browser.newContext({viewport: {width: 1366, height: 900}});
  await obsCtx.addInitScript(() => {
    const vault = {files: {}, dirs: new Set(), aborted: [], failPath: ''};
    window.__vault = vault;
    function makeDir(prefix) {
      return {
        name: prefix ? prefix.split('/').pop() : '测试仓库',
        async getDirectoryHandle(name, opts) {
          const full = (prefix ? prefix + '/' : '') + name;
          const exists = vault.dirs.has(full) || Object.keys(vault.files).some(p => p === full || p.startsWith(full + '/'));
          if (!exists && !(opts && opts.create)) { const e = new Error('NotFoundError'); e.name = 'NotFoundError'; throw e; }
          vault.dirs.add(full);
          return makeDir(full);
        },
        async getFileHandle(name, opts) {
          const full = (prefix ? prefix + '/' : '') + name;
          if (!Object.hasOwn(vault.files, full) && !(opts && opts.create)) { const e = new Error('NotFoundError'); e.name = 'NotFoundError'; throw e; }
          return {
            async getFile() { return {async text() { return vault.files[full] ?? ''; }}; },
            async createWritable() {
              let buffer = '';
              return {
                async write(data) {
                  if (vault.failPath && vault.failPath === full) {
                    const error = new Error('disk full'); error.name = 'QuotaExceededError'; throw error;
                  }
                  buffer = String(data);
                },
                async close() { vault.files[full] = buffer; },
                async abort() { vault.aborted.push(full); }
              };
            }
          };
        },
        async requestPermission() { return 'granted'; },
        async queryPermission() { return 'granted'; }
      };
    }
    window.showDirectoryPicker = async () => makeDir('');
  });
  const obsPage = await obsCtx.newPage();
  obsPage.on('pageerror', error => errors.push(error.stack || String(error)));
  obsPage.on('console', message => {
    if (message.type() !== 'error') return;
    const text = message.text();
    if (!/favicon|ERR_NAME_NOT_RESOLVED|ERR_INTERNET|Failed to load resource|ERR_FAILED/.test(text)) errors.push(text);
  });
  await obsPage.goto(origin + '/?debug=1#/obsidian');
  await visible(obsPage, '#view-obsidian.on');
  await obsPage.waitForFunction(() => !!window.__obs);
  const rawFiles = await obsPage.evaluate(() => window.__obs.build());
  const rawOverview = rawFiles.find(f => f.path === '学习打卡总览.md').content;
  const customLibrary = '# 我自己写的资料清单\n\n不能被同步覆盖。\n';
  await obsPage.evaluate(({overview, custom}) => {
    window.__vault.files['学习打卡/学习打卡总览.md'] = overview;
    window.__vault.files['学习打卡/资源库.md'] = custom;
  }, {overview: obsWrapGenerated(rawOverview) + '\n## 我的个人补充\n\n第一次手写，永久保留。\n', custom: customLibrary});
  await obsPage.click('[data-act="obs-pick"]');
  await waitVisibleText(obsPage,'#view-obsidian',async text=>/已连接：测试仓库/.test(text || ''));
  await obsPage.click('[data-act="obs-sync"]');
  await visible(obsPage, '#obsPreview');
  const plan1 = await obsPage.locator('#obsPreview').innerText();
  check('Obsidian 同步前先预览：新增 7 / 未变 1 / 冲突 1（含错题中心、FSRS 计划与周/月/年度报告）', /新增 7/.test(plan1) && /未变 1/.test(plan1) && /冲突 1/.test(plan1) && /资源库\.md/.test(plan1) && /另存副本/.test(plan1) && /确认覆盖/.test(plan1), plan1.slice(0, 240));
  await wait(300);
  await shot(obsPage, 'desktop-obsidian-preview-light.png');
  await obsPage.click('[data-act="obs-preview-apply"]');
  await obsPage.waitForFunction(() => !document.querySelector('#modal.on'));
  await waitVisibleText(obsPage,'#view-obsidian',async text=>/跳过/.test(text || ''));
  const vault1 = await obsPage.evaluate(() => window.__vault.files);
  check('Obsidian 首次遇到同名手写文件默认跳过，不覆盖', vault1['学习打卡/资源库.md'] === customLibrary, vault1['学习打卡/资源库.md']);
  check('Obsidian 生成文件带标记并保留标记后的手写内容', /STUDY-TRACKER:START/.test(vault1['学习打卡/算法刷题.md']) && /STUDY-TRACKER:END/.test(vault1['学习打卡/算法刷题.md']) && vault1['学习打卡/学习打卡总览.md'].includes('第一次手写，永久保留'));
  await waitVisibleText(obsPage,'#view-obsidian .obs-log-row',(_,rows)=>{

    return rows.some(t => t.includes('跳过')) && rows.some(t => t.includes('新增')) && rows.some(t => t.includes('未变'));
  });
  check('Obsidian 同步结果区展示新增/未变/跳过', /均跳过|跳过/.test(await obsPage.locator('#view-obsidian .obs-log').innerText()));
  const storedObs = await obsPage.evaluate(() => JSON.parse(localStorage.getItem('study-tracker/obsidian')));
  check('Obsidian 同步基线按账号/仓库/根目录作用域保存', storedObs.baseline && storedObs.baseline.scopes && Object.keys(storedObs.baseline.scopes).length === 1 && !Object.hasOwn(storedObs.baseline, '算法刷题.md') && /学习打卡/.test(Object.keys(storedObs.baseline.scopes)[0]), JSON.stringify(storedObs.baseline).slice(0, 160));

  // 手写尾段 + 数据变化：更新时保留手写；旧冲突改选另存副本
  await obsPage.evaluate(() => {
    window.__vault.files['学习打卡/学习打卡总览.md'] += '\n第二段手写补充。\n';
    window.__vault.files['学习打卡/算法刷题.md'] += '\n## 算法手写补充\n\n保留我。\n';
  });
  await go(obsPage, 'today');
  await visible(obsPage, '#view-today.on');
  await obsPage.fill('#logMinutes', '35');
  await obsPage.click('[data-act="save-log"]');
  await wait(350);
  await go(obsPage, 'obsidian');
  await visible(obsPage, '#view-obsidian.on');
  await obsPage.click('[data-act="obs-sync"]');
  await visible(obsPage, '#obsPreview');
  const plan2 = await obsPage.locator('#obsPreview').innerText();
  check('Obsidian 数据变化后预览列出新增 1 / 更新 4 / 未变 4 / 冲突 1', /新增 1/.test(plan2) && /更新 4/.test(plan2) && /未变 4/.test(plan2) && /冲突 1/.test(plan2), plan2.slice(0, 220));
  await obsPage.check('#obsPreview input[type="radio"][value="copy"]');
  await obsPage.click('[data-act="obs-preview-apply"]');
  await obsPage.waitForFunction(() => !document.querySelector('#modal.on'));
  await waitVisibleText(obsPage,'#view-obsidian',async text=>/副本/.test(text || ''));
  const vault2 = await obsPage.evaluate(() => window.__vault.files);
  check('Obsidian 更新保留标记后的全部手写内容', vault2['学习打卡/学习打卡总览.md'].includes('第一次手写，永久保留') && vault2['学习打卡/学习打卡总览.md'].includes('第二段手写补充') && vault2['学习打卡/算法刷题.md'].includes('保留我。'));
  check('Obsidian 冲突选另存副本：原文件保留、副本带标记、每日记录已生成', vault2['学习打卡/资源库.md'] === customLibrary && /STUDY-TRACKER:START/.test(vault2['学习打卡/资源库 (同步副本).md'] || '') && Object.keys(vault2).some(k => k.includes('/每日记录/') && /STUDY-TRACKER:START/.test(vault2[k])), Object.keys(vault2).join(','));

  // 手改生成区 → 冲突；选择确认覆盖后写回网站内容并保留手写尾段
  await obsPage.evaluate(() => {
    delete window.__vault.files['学习打卡/资源库.md'];
    const key = '学习打卡/算法刷题.md';
    window.__vault.files[key] = window.__vault.files[key].replace('# 算法刷题', '# 我手改的标题');
  });
  await obsPage.click('[data-act="obs-sync"]');
  await visible(obsPage, '#obsPreview');
  await waitVisibleText(obsPage,'#obsPreview',async text=>/冲突 1/.test(text || ''));
  const plan3 = await obsPage.locator('#obsPreview').innerText();
  check('Obsidian 手改生成区会被判冲突并展示对比预览', /冲突 1/.test(plan3) && /算法刷题\.md/.test(plan3) && /生成区域被手动修改/.test(plan3) && /查看对比预览/.test(plan3), plan3.slice(0, 240));
  await obsPage.check('#obsPreview input[type="radio"][value="overwrite"]');
  await obsPage.click('[data-act="obs-preview-apply"]');
  await obsPage.waitForFunction(() => !document.querySelector('#modal.on'));
  await waitVisibleText(obsPage,'#view-obsidian',async text=>/覆盖/.test(text || ''));
  const vault3 = await obsPage.evaluate(() => window.__vault.files);
  check('Obsidian 确认覆盖后写回网站内容并保留手写尾段', vault3['学习打卡/算法刷题.md'].includes('# 算法刷题') && !vault3['学习打卡/算法刷题.md'].includes('# 我手改的标题') && vault3['学习打卡/算法刷题.md'].includes('保留我。'), (vault3['学习打卡/算法刷题.md'] || '').slice(0, 160));
  check('Obsidian 恢复新资源库文件带标记', /STUDY-TRACKER:START/.test(vault3['学习打卡/资源库.md'] || ''));

  // 预览后磁盘追加手写尾段 → 确认写入仍保留最新手写内容
  await go(obsPage, 'today');
  await visible(obsPage, '#view-today.on');
  await obsPage.fill('#logMinutes', '40');
  await obsPage.click('[data-act="save-log"]');
  await wait(350);
  await go(obsPage, 'obsidian');
  await visible(obsPage, '#view-obsidian.on');
  await obsPage.click('[data-act="obs-sync"]');
  await visible(obsPage, '#obsPreview');
  const planAppend = await obsPage.locator('#obsPreview').innerText();
  check('数据变化后预览包含更新文件', /更新/.test(planAppend), planAppend.slice(0, 180));
  const overviewPath = '学习打卡/学习打卡总览.md';
  await obsPage.evaluate(p => { window.__vault.files[p] += '\n## 预览后追加的手写内容\n\n必须保留 A。\n'; }, overviewPath);
  await obsPage.click('[data-act="obs-preview-apply"]');
  await obsPage.waitForFunction(() => !document.querySelector('#modal.on'));
  await waitVisibleText(obsPage,'#view-obsidian',async text=>/更新/.test(text || ''));
  const afterAppend = await obsPage.evaluate(p => window.__vault.files[p], overviewPath);
  check('预览后磁盘追加手写尾段：确认同步仍保留最新手写内容', afterAppend.includes('预览后追加的手写内容') && afterAppend.includes('必须保留 A。') && afterAppend.includes('STUDY-TRACKER:END') && afterAppend.trimEnd().endsWith('必须保留 A。'), afterAppend.slice(-260));

  // 预览时不存在、确认时新建的同名手写文件 → 重新判冲突，不能覆盖
  await obsPage.evaluate(() => { delete window.__vault.files['学习打卡/资源库.md']; });
  await obsPage.click('[data-act="obs-sync"]');
  await visible(obsPage, '#obsPreview');
  const planNew = await obsPage.locator('#obsPreview').innerText();
  check('资源库删除后预览显示为新增', /新增 1/.test(planNew) && /资源库\.md/.test(planNew), planNew.slice(0, 160));
  const freshManual = '# 我刚新建的手写文件\n\n不能覆盖。\n';
  await obsPage.evaluate(content => { window.__vault.files['学习打卡/资源库.md'] = content; }, freshManual);
  await obsPage.click('[data-act="obs-preview-apply"]');
  await obsPage.waitForFunction(() => !document.querySelector('#modal.on'));
  await waitVisibleText(obsPage,'#view-obsidian',async text=>/冲突/.test(text || ''));
  const afterNew = await obsPage.evaluate(() => window.__vault.files['学习打卡/资源库.md']);
  check('预览时不存在、确认时新建的同名手写文件不会被覆盖', afterNew === freshManual, afterNew.slice(0, 120));

  // 写入失败时中止写入流，原文件保持不变
  await go(obsPage, 'today');
  await visible(obsPage, '#view-today.on');
  await obsPage.fill('#logMinutes', '45');
  await obsPage.click('[data-act="save-log"]');
  await wait(350);
  await go(obsPage, 'obsidian');
  await visible(obsPage, '#view-obsidian.on');
  await obsPage.click('[data-act="obs-sync"]');
  await visible(obsPage, '#obsPreview');
  const dailyKey = await obsPage.evaluate(() => Object.keys(window.__vault.files).find(k => k.includes('/每日记录/')));
  const dailyBefore = await obsPage.evaluate(k => window.__vault.files[k], dailyKey);
  await obsPage.evaluate(k => { window.__vault.aborted = []; window.__vault.failPath = k; }, dailyKey);
  await obsPage.click('[data-act="obs-preview-apply"]');
  await obsPage.waitForFunction(() => !document.querySelector('#modal.on'));
  await waitVisibleText(obsPage,'#view-obsidian',async text=>/失败/.test(text || ''));
  const aborted = await obsPage.evaluate(() => window.__vault.aborted);
  const dailyAfter = await obsPage.evaluate(k => window.__vault.files[k], dailyKey);
  check('写入失败会中止写入流且不修改原文件', aborted.includes(dailyKey) && dailyAfter === dailyBefore, JSON.stringify({aborted, same: dailyAfter === dailyBefore}));
  await obsPage.evaluate(() => { window.__vault.failPath = ''; });
  await obsPage.setViewportSize({width: 390, height: 844});
  await obsPage.click('[data-act="obs-sync"]');
  await visible(obsPage, '#obsPreview');
  await wait(300);
  check('手机宽度下 Obsidian 同步预览不横向溢出', await obsPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await shot(obsPage, 'mobile-obsidian-preview-light.png');
  await obsPage.click('#modalFoot [data-act="obs-preview-cancel"]');
  await obsCtx.close();

  // ---------- 全站北京时间（东京设备）与跨午夜专注计时 ----------
  const tz = await makePage({timezoneId: 'Asia/Tokyo'});
  await tz.page.clock.install({time: new Date('2026-12-26T15:50:00Z')});
  await tz.page.goto(origin + '/#/today');
  await visible(tz.page, '#view-today.on');
  const tzSub = await tz.page.locator('#view-today .page-head .sub').innerText();
  check('东京时区设备上今日页显示北京时间 12-26', tzSub.includes('2026年12月26日 星期六') && await tz.page.evaluate(() => new Date().getDate()) === 27, tzSub);
  const readFocusState = () => tz.page.evaluate(() => {
    let state = null;
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith('java-learning-tracker/v1')) continue;
      try { const value = JSON.parse(localStorage.getItem(key)); if (value && value.schema === 2) { state = value; break; } } catch (_e) { /* 非状态键 */ }
    }
    if (!state) return null;
    const timerKey = Object.keys(localStorage).find(k => k.startsWith('java-learning-tracker/v1') && k.endsWith('/focus'));
    return {
      d1: state.days?.['2026-12-26']?.minutes || 0,
      d2: state.days?.['2026-12-27']?.minutes || 0,
      timer: timerKey ? localStorage.getItem(timerKey) : null
    };
  });
  const beforeFocus = await readFocusState();
  await tz.page.click('[data-focus="start"]');
  await tz.page.waitForFunction(() => document.querySelector('[data-focus="finish"]') !== null);
  await tz.page.clock.fastForward(25 * 60 * 1000);
  let afterFocus = null;
  for (let i = 0; i < 30; i++) {
    afterFocus = await readFocusState();
    if (afterFocus && beforeFocus && afterFocus.d1 - beforeFocus.d1 === 10 && afterFocus.d2 - beforeFocus.d2 === 15) break;
    await tz.page.clock.fastForward(1000);
    await wait(80);
  }
  const added1 = afterFocus && beforeFocus ? afterFocus.d1 - beforeFocus.d1 : null;
  const added2 = afterFocus && beforeFocus ? afterFocus.d2 - beforeFocus.d2 : null;
  check('跨午夜专注按北京时间拆为 12-26 的 10 分钟与 12-27 的 15 分钟', added1 === 10 && added2 === 15 && afterFocus.timer === null, JSON.stringify({beforeFocus, afterFocus}));
  await tz.context.close();

  // ---------- 跨午夜专注（暂停后隔天结算 / 关页后隔天重开自动结算） ----------
  const readFocusDays = page => page.evaluate(() => {
    let state = null;
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith('java-learning-tracker/v1')) continue;
      try { const value = JSON.parse(localStorage.getItem(key)); if (value && value.schema === 2) { state = value; break; } } catch (_e) { /* 非状态键 */ }
    }
    if (!state) return null;
    const timerKey = Object.keys(localStorage).find(k => k.startsWith('java-learning-tracker/v1') && k.endsWith('/focus'));
    return {
      d1: state.days?.['2026-12-26']?.minutes || 0,
      d2: state.days?.['2026-12-27']?.minutes || 0,
      timer: timerKey ? localStorage.getItem(timerKey) : null
    };
  });

  // A) 23:50 开始，次日 00:05 暂停；隔一天重新打开后结束 → 10 + 5 分钟
  const pauseCtx = await browser.newContext({viewport: {width: 1200, height: 800}, timezoneId: 'Asia/Tokyo'});
  let pPause = await pauseCtx.newPage();
  await pPause.clock.install({time: new Date('2026-12-26T15:50:00Z')});
  await pPause.goto(origin + '/#/today');
  await visible(pPause, '#view-today.on');
  const pauseBefore = await readFocusDays(pPause);
  await pPause.click('[data-focus="start"]');
  await pPause.waitForFunction(() => document.querySelector('[data-focus="toggle"]')?.textContent === '暂停');
  await pPause.clock.fastForward(15 * 60 * 1000);
  await pPause.click('[data-focus="toggle"]');
  await pPause.waitForFunction(() => {
    const key = Object.keys(localStorage).find(k => k.startsWith('java-learning-tracker/v1') && k.endsWith('/focus'));
    return key && JSON.parse(localStorage.getItem(key))?.start === 0;
  });
  const pausedTimer = await readFocusDays(pPause);
  await pPause.close();
  pPause = await pauseCtx.newPage();
  await pPause.clock.install({time: new Date('2026-12-27T04:00:00Z')});
  await pPause.goto(origin + '/#/today');
  await visible(pPause, '#view-today.on');
  await pPause.waitForSelector('[data-focus="finish"]');
  await pPause.click('[data-focus="finish"]');
  await pPause.waitForFunction(() => Object.keys(localStorage).every(k => !(k.startsWith('java-learning-tracker/v1') && k.endsWith('/focus'))));
  const pauseAfter = await readFocusDays(pPause);
  check('23:50 开始次日 00:05 暂停、隔天结束 → 12-26 增 10 分钟、12-27 增 5 分钟', !!pausedTimer.timer && /"segments"/.test(pausedTimer.timer) && pauseAfter.d1 - pauseBefore.d1 === 10 && pauseAfter.d2 - pauseBefore.d2 === 5, JSON.stringify({pauseBefore, pausedTimer, pauseAfter}));
  await pauseCtx.close();

  // B) 23:50 开始 25 分钟，未完成就关闭页面；隔一天重新打开自动结算 → 10 + 15 分钟
  const delayedCtx = await browser.newContext({viewport: {width: 1200, height: 800}, timezoneId: 'Asia/Tokyo'});
  let pDelay = await delayedCtx.newPage();
  await pDelay.clock.install({time: new Date('2026-12-26T15:50:00Z')});
  await pDelay.goto(origin + '/#/today');
  await visible(pDelay, '#view-today.on');
  const delayedBefore = await readFocusDays(pDelay);
  await pDelay.click('[data-focus="start"]');
  await pDelay.waitForFunction(() => document.querySelector('[data-focus="finish"]') !== null);
  await pDelay.close();
  pDelay = await delayedCtx.newPage();
  await pDelay.clock.install({time: new Date('2026-12-27T04:00:00Z')});
  await pDelay.goto(origin + '/#/today');
  await visible(pDelay, '#view-today.on');
  let delayedAfter = null;
  for (let i = 0; i < 40; i++) {
    delayedAfter = await readFocusDays(pDelay);
    if (delayedAfter && delayedAfter.timer === null) break;
    await pDelay.clock.fastForward(1000);
    await wait(80);
  }
  check('23:50 开始 25 分钟、关页隔天重开自动结算 → 12-26 增 10 分钟、12-27 增 15 分钟', !!delayedAfter && delayedAfter.timer === null && delayedAfter.d1 - delayedBefore.d1 === 10 && delayedAfter.d2 - delayedBefore.d2 === 15, JSON.stringify({delayedBefore, delayedAfter}));
  await delayedCtx.close();

  check('全程无未捕获异常或非预期控制台错误', errors.length === 0, errors.slice(0, 4).join(' || '));
  console.log('\n结果：' + passed + ' 项通过；截图目录 tests/screenshots/');
} finally {
  await browser.close().catch(() => {});
  server.close();
  fs.rmSync(artifactsDir, {recursive: true, force: true, maxRetries: 4, retryDelay: 100});
}
