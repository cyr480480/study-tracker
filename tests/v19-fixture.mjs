// V19.0 视觉验收夹具：只写入本地内存数据库，不访问线上、不读取真实学习记录。
// 数据为测试样例，覆盖长课程名、193/520 节课时、四科考研、错题、算法、健康、Anki 与微信读书。
import { createServer } from 'node:http';
import worker from '../dist/server/index.js';
import { fixture } from './db.mjs';

export const LONG_TITLE = 'Python+FastAPI+LangGraph多Agent搭建企业级AI应用';
export const ACCOUNT = 'v19-visual-account';
const DAY = 86400000;
const bj = ms => new Date(ms + 28800000).toISOString().slice(0, 10);

function lessons(prefix, n, doneCount, today) {
  return Array.from({ length: n }, (_, i) => ({
    id: prefix + '-' + i,
    title: '第' + String(i + 1).padStart(3, '0') + '讲 ' + ['环境搭建与项目结构', '依赖注入与路由设计', '状态图与节点编排', '多 Agent 协作与工具调用', 'Supercalifragilisticexpialidocious_LongEnglishIdentifier 处理'][i % 5],
    done: i < doneCount,
    doneAt: i < doneCount ? bj(Date.now() - DAY * Math.max(0, doneCount - i - 1) % 40) : '',
    time: i < doneCount ? '20:30' : '',
    note: i === 1 ? '这一讲的笔记非常长：'.repeat(20) : '',
    mastery: i < 3 ? 'mastered' : ''
  })).map(e => (e.doneAt === '' && e.done ? { ...e, doneAt: today } : e));
}

export function buildSeed(opts = {}) {
  const now = Date.now();
  const today = bj(now);
  const days = {};
  for (let i = 0; i < 75; i++) {
    if (i % 6 === 5) continue;
    const d = bj(now - DAY * i);
    days[d] = {
      minutes: 30 + ((i * 37) % 150),
      note: i === 0 ? '今天完成了 LangGraph 状态机的实现，并整理了错题。' : (i % 9 === 0 ? '复盘：' + '长笔记内容，'.repeat(30) : ''),
      episodes: [], problems: i < 6 ? ['p1'] : [],
      focusSessions: [{ id: 'f' + i, minutes: 25, start: Date.parse(d + 'T09:00:00+08:00'), end: Date.parse(d + 'T09:25:00+08:00') }]
    };
  }
  const plan = { studyDaysPerWeek: 7, examDate: '2027-12-20', weekdayMinutes: 180, weekendMinutes: 300, dailyMin: 30, dailyMax: 480, focusMinutes: 25,
    weights: { math: 30, english: 20, politics: 10, '408': 20, java: 10, algo: 10, anki: 0, reading: 0 },
    targets: { math: 0, english: 0, politics: 0, '408': 0, java: 0, algo: 0, anki: 0, reading: 0 } };
  const course = (id, title, n, done, extra = {}) => ({ id, title, platform: 'bilibili', url: 'https://www.bilibili.com/video/BV1' + id, note: '每晚学习 1 小时，周末复盘', color: extra.color || '#356ae6', createdAt: now - DAY * 30, lastStudied: today, episodes: lessons(id, n, done, today), ...extra });
  const empty = opts.empty;
  return {
    schema: 2, createdAt: now - DAY * 90,
    settings: { dailyGoal: 3, targetDate: '2027-12-20', studyPlan: plan },
    courses: empty ? [] : [
      course('c-long', LONG_TITLE, 193, 41),
      course('c-500', '数据结构与算法 · 从零到大厂面试全集（2027 版，含 520 节完整课时与配套练习）', 520, 233, { color: '#10b981' }),
      course('c-math', '张宇高数 36 讲 · 强化阶段', 36, 14, { examSubject: 'math', color: '#4f8ff7' }),
      course('c-eng', '考研英语 · 长难句与阅读理解', 48, 30, { examSubject: 'english', color: '#16ad87' }),
      course('c-pol', '肖秀荣政治精讲精练', 24, 3, { examSubject: 'politics', color: '#e56857' }),
      course('c-408', '王道 408 · 操作系统', 60, 22, { examSubject: '408', color: '#9971e6' }),
      { ...course('c-old', 'HTML + CSS 基础', 12, 12), archived: true, completedAt: bj(now - DAY * 40) }
    ],
    days: empty ? {} : days,
    resources: empty ? [] : [
      { id: 'r1', title: 'MDN Web 文档', url: 'https://developer.mozilla.org/zh-CN/', cat: 'doc', note: '前端 API 的权威手册', createdAt: now - DAY * 3 },
      { id: 'r2', title: '一份标题特别特别长的资源：分布式系统设计模式与工程实践完整指南（含案例）', url: 'https://example.com/a-very-long-url/path/to/resource?with=query&and=more', cat: 'site', note: '长文本笔记，'.repeat(25), createdAt: now - DAY * 2 },
      { id: 'r3', title: '《流畅的 Python》', url: '', cat: 'book', note: '进阶读物', createdAt: now }
    ],
    tasks: empty ? [] : [
      { id: 't1', title: '整理线程池笔记', subject: 'java', date: today, done: false },
      { id: 't2', title: '复盘极限错题', subject: 'math', date: today, done: true },
      { id: 't3', title: '背诵英语 List 12', subject: 'english', date: today, done: false }
    ],
    examLogs: empty ? [] : [
      { id: 'l1', subject: 'math', kind: '错题', title: '极限计算', date: today, minutes: 30, topic: '极限' },
      { id: 'l2', subject: 'english', kind: '阅读', title: '2019 Text 2', date: today, minutes: 40, topic: '阅读' },
      { id: 'l3', subject: '408', kind: '学习', title: '进程调度', date: bj(now - DAY), minutes: 50, topic: '操作系统' }
    ],
    mistakes: empty ? [] : Array.from({ length: 14 }, (_, i) => ({
      id: 'm' + i, title: ['死锁的四个必要条件', '洛必达法则的使用条件', '长难句：定语从句嵌套', 'TCP 三次握手为什么不是两次'][i % 4] + (i > 3 ? ' #' + i : ''),
      subject: ['java', 'math', 'english', '408'][i % 4], chapter: '第 ' + (i % 5 + 1) + ' 章', topic: ['并发', '极限', '长难句', '网络'][i % 4],
      difficulty: ['easy', 'medium', 'hard'][i % 3], source: '自测', url: '', tags: ['重点', '易错'].slice(0, i % 2 + 1),
      reasons: [['概念不清'], ['计算失误'], ['审题错误']][i % 3], statement: '题目描述：' + '这是一道需要仔细审题的题目，'.repeat(3),
      answer: '参考答案：互斥、请求并保持、不可剥夺、循环等待。', myAnswer: '只写了互斥', analysis: '四个条件需同时成立。\n\n```java\nboolean blocked = waiting && !available;\n```', note: '结合银行家算法复习',
      mastery: i % 3 ? 'learning' : 'new', favorite: i === 0, createdAt: now - DAY * i, updatedAt: now - DAY * i, history: []
    })),
    studyPlan: { done: {}, order: {}, locks: [] },
    algo: { problems: empty ? [] : [
      { id: 'p1', title: '反转链表', platform: 'leetcode', difficulty: 'easy', url: 'https://leetcode.cn/problems/reverse-linked-list/', status: 'review', tags: ['链表', '双指针'], note: '注意保存后继', attempts: 3, firstDone: bj(now - DAY * 5), lastAt: today, createdAt: now - DAY * 6,
        statement: '给你单链表的头节点 head ，请你反转链表，并返回反转后的链表。', analysis: '双指针迭代。\n\n```java\nclass Solution {\n    public ListNode reverseList(ListNode head) {\n        ListNode pre = null, cur = head;\n        while (cur != null) { ListNode next = cur.next; cur.next = pre; pre = cur; cur = next; }\n        return pre; // 这是一行非常长的注释，用来测试代码区域内部横向滚动而不会撑破整个页面的布局宽度 ......\n    }\n}\n```',
        training: [{ id: 'tr1', date: today, minutes: 12, result: '看提示', reason: '遗漏保存后继节点', code: 'return pre;' }], practiceNotes: [{ round: 1, date: today, note: '先存后继再断链' }], syncAttempts: [] },
      { id: 'p2', title: '有效的括号', platform: 'leetcode', difficulty: 'medium', url: '', status: 'mastered', tags: ['栈'], note: '', attempts: 2, firstDone: bj(now - DAY * 9), lastAt: bj(now - DAY * 2), createdAt: now - DAY * 9, statement: '有效括号', analysis: '用栈', training: [], practiceNotes: [], syncAttempts: [] },
      { id: 'p3', title: '接雨水（一个很长的题目名称用于测试换行与按钮不重叠的情况）', platform: 'leetcode', difficulty: 'hard', url: '', status: 'todo', tags: ['双指针', '单调栈', '动态规划'], note: '', attempts: 0, firstDone: '', lastAt: '', createdAt: now - DAY, statement: '', analysis: '', training: [], practiceNotes: [], syncAttempts: [] }
    ], history: [] }
  };
}

export function seedTables(env, account = ACCOUNT) {
  const now = Date.now();
  for (let i = 0; i < 30; i++) {
    const d = bj(now - DAY * i);
    if (i % 7 === 3) continue; // 留出缺失日期，验证“暂无记录”
    env.sql.prepare('INSERT INTO health_days VALUES(?,?,?,?)').run(account, d, now, JSON.stringify({ sleep: 22000 + (i * 911) % 6000, score: 70 + (i * 7) % 25, steps: 4000 + (i * 1733) % 9000, rhr: 52 + i % 7, hrv: 40 + (i * 3) % 20 }));
  }
  const dd = i => bj(now - DAY * i);
  const snapshot = { collected: now, decks: [
    { path: ['Java', '集合与并发（一个非常长的牌组名称用于测试表格列宽与换行）'], counts: [1200, 80, 300, 20, 6, 0], days: Array.from({ length: 20 }, (_, i) => [dd(i), 30 + i * 3, 600000 + i * 9000, 3, 4, 20, 5]) },
    { path: ['新概念英语', '第二册'], counts: [800, 120, 210, 9, 2, 0], days: Array.from({ length: 12 }, (_, i) => [dd(i), 18 + i, 300000, 2, 3, 10, 3]) },
    { path: ['未归属牌组'], counts: [0, 0, 0, 0, 0, 0], days: [[dd(0), 0, 15000, 0, 1, 0, 0], [dd(1), 0, 30000, 1, 0, 1, 0]] }
  ] };
  env.sql.prepare('INSERT INTO anki_stats VALUES(?,?,?)').run(account, snapshot.collected, JSON.stringify(snapshot));
}

export const WEREAD_BOOKS = [
  { id: 'b1', title: '三体', author: '刘慈欣', last: 1700000000, progress: 42 },
  { id: 'b2', title: '活着', author: '余华', last: 1699000000, progress: 100, finished: true },
  { id: 'b3', title: '一本书名非常非常长的书：关于分布式系统、数据密集型应用与软件架构的深入思考', author: 'Martin Kleppmann', last: 1698000000, progress: 7 },
  { id: 'b4', title: '置身事内', author: '兰小欢', last: 1697000000, progress: 63 }
];

export async function mockWeRead(page) {
  await page.route('**/api/weread*', async route => {
    const url = new URL(route.request().url());
    const json = body => route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body: JSON.stringify(body) });
    if (url.searchParams.has('progress')) return json({ progress: { percent: 42 } });
    if (url.searchParams.has('notes')) return json({ notes: { snapshot: 's', fetchedAt: 1700000001, counts: { bookmarks: 2, reviews: 1 }, loaded: { bookmarks: 2, reviews: 1 }, hasMore: false, chapters: [], bookmarks: [{ id: 'm1', text: '弱小和无知不是生存的障碍，傲慢才是。', chapter: '第一章 科学边界', createTime: 1700000100 }, { id: 'm2', text: '给岁月以文明，而不是给文明以岁月。'.repeat(4), chapter: '第二章 台球', createTime: 1700000300 }], reviews: [{ id: 'r1', content: '这句话值得反复读。', abstract: '给岁月以文明', chapter: '第二章 台球', createTime: 1700000200 }] } });
    return json({ connected: true, refreshedAt: 1766804400000, keyHint: 'wrk-***', books: WEREAD_BOOKS, articles: false, month: { seconds: 36000, days: 12, finished: 1 }, stats: null, stale: false, authExpired: false });
  });
}

export async function startServer({ empty = false } = {}) {
  const env = fixture();
  let origin = '';
  const server = createServer(async (req, res) => {
    const body = []; for await (const part of req) body.push(part);
    const request = new Request(origin + req.url, { method: req.method, headers: { ...req.headers, 'oai-authenticated-user-id': ACCOUNT }, body: body.length ? Buffer.concat(body) : undefined });
    const out = await worker.fetch(request, env);
    res.writeHead(out.status, Object.fromEntries(out.headers));
    res.end(Buffer.from(await out.arrayBuffer()));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + server.address().port;
  const seed = await fetch(origin + '/api/study', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Study-Account': ACCOUNT }, body: JSON.stringify({ revision: 0, state: buildSeed({ empty }) }) });
  if (seed.status !== 200) throw new Error('种子写入失败 ' + await seed.text());
  if (!empty) seedTables(env);
  return { env, server, origin };
}
