/* =========================================================
 * 示例数据：?demo=1 与「载入示例」
 * 由 legacy/split.mjs 从原 app.js 按行切分而来，函数体未改写
 * =======================================================*/
import { COLORS } from '../core/config.js';
import { dstr, shiftDay, nowMs, toast } from '../core/util.js';
import { newState, migrateCourseToFlat, save } from '../core/store.js';
import { render } from '../ui/shell.js';

/* ---------------- 示例数据 ---------------- */
function jp(prefix, titles) {
  var stamp = nowMs().toString(36);
  return titles.map(function (t, i) {
    return { id: prefix + '_' + stamp + '_' + i, title: t, url: '', done: false, doneAt: '', time: '', note: '', mastery: '' };
  });
}

function loadDemo() {
  if (!save(buildDemo())) return false;
  toast('示例数据已载入', 'ok');
  render();
}

function buildDemo() {
  var now = new Date();
  var t = dstr(now);
  var base = { id: 'c_base', title: 'Python 零基础入门', platform: 'bilibili', url: 'https://www.bilibili.com/video/BV1qW4y1a7fU', color: COLORS[0], note: '配套资料在合集简介里', createdAt: nowMs() - 86400000 * 12, lastStudied: t, archived: false, completedAt: '', demo: true, chapters: [] };
  base.chapters = [
    { id: 'ch_b1', title: '入门与开发环境', episodes: jp('e_b1', ['课程介绍与学习路线', 'Python 下载与安装', '配置环境变量', '第一个程序 Hello World', 'PyCharm 的安装与使用', '注释、变量与命名规范']) },
    { id: 'ch_b2', title: '基础语法', episodes: jp('e_b2', ['数字与字符串', '列表与元组', '字典与集合', '条件判断 if', '循环 for / while', '函数定义与参数', '模块与包']) },
    { id: 'ch_b3', title: '面向对象', episodes: jp('e_b3', ['类与对象', '封装与属性', '继承', '多态与魔术方法', '异常处理', '文件读写', '常用标准库']) }
  ];
  // 第 1、2 节前天完成，第 3 节昨天完成，第 4 节今天完成 -> 演示连续 3 天
  base.chapters[0].episodes.slice(0, 4).forEach(function (e, i) {
    e.done = true;
    e.doneAt = shiftDay(t, -(3 - i));
    e.time = (20 + i) + ':30';
  });
  // 演示课时笔记与掌握程度标记
  base.chapters[0].episodes[0].mastery = 'mastered';
  base.chapters[0].episodes[0].note = '先记结论：学任何语言都从环境 + Hello World 开始，别急着看语法。';
  base.chapters[0].episodes[2].mastery = 'review';
  base.chapters[0].episodes[2].note = 'PATH 要指向 bin 目录，改完记得重开终端。';
  base.chapters[0].episodes[3].mastery = 'focus';
  base.chapters[0].episodes[3].note = 'print 是函数，不是关键字；字符串可以用单/双引号。';

  var other = { id: 'c_eng', title: '考研英语 · 词汇突破', platform: 'bilibili', url: '', color: COLORS[1], note: '每天背 1 个 list，配合基础课一起学', createdAt: nowMs(), lastStudied: '', archived: false, completedAt: '', demo: true, chapters: [] };
  other.chapters = [
    { id: 'ch_e1', title: '核心词汇 unit 1', episodes: jp('e_e1', ['List 1 高频词', 'List 2 高频词', 'List 3 形近词', 'List 4 熟词僻义', 'List 5 真题例句', '阶段小测']) }
  ];

  var ds = { id: 'c_ds', title: '数据结构与算法', platform: 'bilibili', url: '', color: COLORS[2], note: '学完基础语法再开始', createdAt: nowMs(), lastStudied: '', archived: false, completedAt: '', demo: true, chapters: [] };
  ds.chapters = [
    { id: 'ch_d1', title: '入门', episodes: jp('e_d1', ['复杂度分析', '数组与链表', '栈与队列', '哈希表']) }
  ];

  // 一门已学完的课程（历史学习演示）
  var old = { id: 'c_old', title: 'HTML + CSS 基础', platform: 'other', url: '', color: COLORS[3], note: '2026 年上半年学完', createdAt: nowMs() - 86400000 * 180, lastStudied: shiftDay(t, -40), archived: true, completedAt: shiftDay(t, -40), demo: true, chapters: [] };
  old.chapters = [
    { id: 'ch_o1', title: 'HTML 基础', episodes: jp('e_o1', ['标签与结构', '表单', '语义化']) },
    { id: 'ch_o2', title: 'CSS 基础', episodes: jp('e_o2', ['选择器', '盒模型', 'Flex 布局', '响应式']) }
  ];
  old.chapters.forEach(function (ch) {
    ch.episodes.forEach(function (e) {
      e.done = true;
      e.doneAt = old.completedAt;
      e.mastery = 'mastered';
    });
  });

  var s = newState();
  s.courses = [base, other, ds, old];
  // v3：示例课程同样拍平为「课程 → 课时」
  s.courses.forEach(migrateCourseToFlat);
  s.resources = [
    { id: 'r_demo1', title: 'MDN Web 文档', url: 'https://developer.mozilla.org/zh-CN/', cat: 'doc', note: '前端 API 的权威手册，遇到 CSS / JS 问题先查这里', createdAt: nowMs() - 86400000 * 3 },
    { id: 'r_demo2', title: 'LeetCode 力扣', url: 'https://leetcode.cn/', cat: 'site', note: '刷算法题，配合数据结构课一起用', createdAt: nowMs() - 86400000 * 2 },
    { id: 'r_demo3', title: 'Python 官方教程（中文）', url: 'https://docs.python.org/zh-cn/3/tutorial/', cat: 'doc', note: '比视频更准确地查语法细节', createdAt: nowMs() - 86400000 },
    { id: 'r_demo4', title: '《流畅的 Python》', url: '', cat: 'book', note: '进阶读物，等基础过完再看', createdAt: nowMs() }
  ];
  s.days[shiftDay(t, -2)] = {
    minutes: 90,
    note: '装好了 Python 和 PyCharm，第一次跑通 Hello World，环境变量踩了坑。',
    episodes: [
      { ep: base.episodes[0].id, course: base.title, title: base.episodes[0].title, t: '20:30' },
      { ep: base.episodes[1].id, course: base.title, title: base.episodes[1].title, t: '21:05' }
    ]
  };
  s.days[shiftDay(t, -1)] = {
    minutes: 60,
    note: 'PyCharm 快捷键还不太熟，明天继续看注释和命名规范。',
    episodes: [
      { ep: base.episodes[2].id, course: base.title, title: base.episodes[2].title, t: '19:40' }
    ]
  };
  s.days[t] = {
    minutes: 45,
    note: '今天跑通了第一个程序，也搞清楚了 py 文件是怎么被解释执行的。',
    episodes: [
      { ep: base.episodes[3].id, course: base.title, title: base.episodes[3].title, t: '20:10' }
    ],
    problems: ['p_demo1', 'p_demo2']
  };
  // 算法题库示例
  s.algo = {
    problems: [
      { id: 'p_demo1', title: '两数之和', platform: 'leetcode', difficulty: 'easy', url: 'https://leetcode.cn/problems/two-sum/', status: 'mastered', tags: ['数组', '哈希表'], note: '用哈希表存「值 → 下标」，边遍历边查 target - x，O(n)。易错：先查再存，避免把自己算进去。', attempts: 3, firstDone: shiftDay(t, -20), lastAt: t, createdAt: nowMs() - 86400000 * 20 },
      { id: 'p_demo2', title: '有效的括号', platform: 'leetcode', difficulty: 'easy', url: 'https://leetcode.cn/problems/valid-parentheses/', status: 'mastered', tags: ['栈', '字符串'], note: '左括号入栈，右括号和栈顶配对；最后栈必须为空。空串算合法。', attempts: 2, firstDone: shiftDay(t, -15), lastAt: t, createdAt: nowMs() - 86400000 * 15 },
      { id: 'p_demo3', title: '最长回文子串', platform: 'leetcode', difficulty: 'medium', url: 'https://leetcode.cn/problems/longest-palindromic-substring/', status: 'review', tags: ['字符串', '动态规划'], note: '中心扩展法好写：每个位置按奇偶两种中心展开，记录最长区间。DP 版本要处理长度 1、2 的边界。', attempts: 4, firstDone: shiftDay(t, -9), lastAt: shiftDay(t, -6), createdAt: nowMs() - 86400000 * 9 },
      { id: 'p_demo4', title: '三数之和', platform: 'leetcode', difficulty: 'medium', url: 'https://leetcode.cn/problems/3sum/', status: 'doing', tags: ['数组', '双指针'], note: '先排序，固定第一个数，剩下两数用双指针；跳过重复元素去重。去重逻辑容易写错。', attempts: 2, firstDone: shiftDay(t, -4), lastAt: shiftDay(t, -1), createdAt: nowMs() - 86400000 * 4 },
      { id: 'p_demo5', title: '接雨水', platform: 'leetcode', difficulty: 'hard', url: 'https://leetcode.cn/problems/trapping-rain-water/', status: 'todo', tags: ['双指针', '栈'], note: '', attempts: 0, firstDone: '', lastAt: '', createdAt: nowMs() - 86400000 * 2 },
      { id: 'p_demo6', title: '二叉树的最大深度', platform: 'nowcoder', difficulty: 'easy', url: '', status: 'review', tags: ['树', '递归'], note: '递归返回 1 + max(左, 右)；也可以用层序遍历数层数。', attempts: 1, firstDone: shiftDay(t, -7), lastAt: shiftDay(t, -7), createdAt: nowMs() - 86400000 * 7 }
    ]
  };
  s.algo.problems.forEach(function (p) { p.practiceNotes = []; });
  return s;
}
export {
  jp, buildDemo, loadDemo
};
