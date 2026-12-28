import test from 'node:test';
import assert from 'node:assert/strict';
import { tokenize, buildSearchIndex, searchIndex, highlightHtml, snippetAround, invalidateSearchIndex } from '../web/js/core/search/index.js';

const doc = (i, type, title, body) => ({ type, title, body, route: 'algo', select: () => {} , index: i });

test('V18.1 V16 全站中文搜索：中文 n-gram、英文大小写、中英混排、多关键词 AND 与排名', () => {
  const items = [
    doc(1, '题库', '反转链表', '使用 Java 双指针实现链表反转，注意边界条件'),
    doc(2, 'Hot 100 题解', '反转链表 II', 'Python+FastAPI+LangGraph 环境与反转链表解析'),
    doc(3, '课程笔记', 'Python 环境搭建', 'FastAPI 与 LangGraph 多 Agent 企业级 AI 应用'),
    doc(4, '错题中心', '生存的障碍', '动态规划知识点混淆'),
    doc(5, '微信读书', '深入理解计算机系统', '作者：Randal Bryant')
  ];
  const idx = buildSearchIndex(items);
  assert.ok(tokenize('反转链表').includes('反转'));
  assert.ok(tokenize('Python+FastAPI+LangGraph').some(t => t === 'fastapi' || t === 'python'));
  const r1 = searchIndex(idx, '反转链表');
  assert.ok(r1.total >= 2);
  assert.ok(r1.groups.some(g => g.type === 'Hot 100 题解'));
  assert.equal(searchIndex(idx, 'PYTHON').total >= 1, true, '英文大小写不敏感');
  assert.equal(searchIndex(idx, 'python 环境').total, 2, '中英混排多关键词 AND 命中两个相关文档');
  assert.equal(searchIndex(idx, '链表 不存在关键词').total, 0);
  assert.ok(searchIndex(idx, '反转链表').groups.flatMap(g => g.items)[0].title.includes('反转链表'), '标题加权排名');
  assert.equal(searchIndex(idx, '生存的障碍').total, 1);
});

test('V18.1 V16 搜索安全：HTML 转义、无脚本执行、结果删除后旧索引失效', () => {
  const idx = buildSearchIndex([doc(1, '题库', '<img src=x onerror=alert(1)>', '内容 <script>alert(1)</script>')]);
  const out = highlightHtml('<img src=x onerror=alert(1)>', 'img');
  assert.ok(out.includes('&lt;') && !out.includes('<img'), '高亮必须转义原始 HTML');
  assert.ok(out.includes('<mark>img</mark>'));
  assert.ok(highlightHtml('<img src=x onerror=alert(1)>', 'x').includes('&lt;img'), '未命中部分完整转义');
  assert.ok(highlightHtml('普通文本', '文本').includes('<mark>文本</mark>'));
  assert.equal(typeof snippetAround('很长的内容'.repeat(30), '内容'), 'string');
  const invalid = invalidateSearchIndex(idx);
  assert.equal(invalid.docs.length, 0);
  assert.equal(searchIndex(invalid, 'img').total, 0, '删除记录后旧结果消失');
  assert.equal(searchIndex(buildSearchIndex([doc(2, '题库', '新笔记', '修改后可搜索内容')]), '修改后').total, 1);
});

test('V18.1 V16 大数据索引：10000 条文档构建与查询响应', () => {
  const items = Array.from({ length: 10000 }, (_, i) => doc(i, i % 5 ? '题库' : '错题中心', '第' + i + '题 数据结构', '知识点 链表 二叉树 动态规划 ' + (i % 7 === 0 ? '特殊标记ABC' : '普通内容')));
  const t0 = performance.now();
  const idx = buildSearchIndex(items);
  const buildMs = performance.now() - t0;
  assert.equal(idx.docs.length, 10000);
  const t1 = performance.now();
  const r = searchIndex(idx, '特殊标记ABC');
  const queryMs = performance.now() - t1;
  assert.equal(r.total, Math.ceil(10000 / 7));
  assert.ok(buildMs < 8000 && queryMs < 1000, '10000 条文档构建 ' + Math.round(buildMs) + ' ms、查询 ' + Math.round(queryMs) + ' ms');
  assert.equal(searchIndex(idx, '数据结构').total, 10000);
});
