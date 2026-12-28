/* =========================================================
 * 全局常量：存储键、掌握程度、资源分类、算法难度/状态/平台/标签、配色、每日一句
 * 由 legacy/split.mjs 从原 app.js 按行切分而来，函数体未改写
 * =======================================================*/
/* ---------------- 常量 ---------------- */
// 原私有站点的首个账号沿用已有缓存。之后即使在同一浏览器切换账号也不会混用学习记录。
var KEY = 'java-learning-tracker/v1';
const accountKey = typeof document !== 'undefined' && document.documentElement ? document.documentElement.dataset.account : '';
try {
  if (accountKey && !localStorage.getItem(KEY + '/owner')) localStorage.setItem(KEY + '/owner', accountKey);
  if (!accountKey || localStorage.getItem(KEY + '/owner') !== accountKey) KEY += '/' + (accountKey || 'offline');
} catch { KEY += '/' + (accountKey || 'offline'); }
var THEME_KEY = 'study-tracker/theme';       // 主题偏好（独立保存）
var BACKUP_KEY = 'study-tracker/last-backup'; // 上次备份时间（独立保存）
var BRAND = '学习打卡';
var EXAM_SUBJECTS = [
  { id: 'math', name: '高数', symbol: '∫', color: '#4f8ff7', topics: ['函数与极限', '导数与微分', '积分及其应用'] },
  { id: 'english', name: '英语', symbol: 'Aa', color: '#16ad87', topics: ['核心词汇', '长难句', '阅读理解', '写作'] },
  { id: 'politics', name: '政治', symbol: '政', color: '#e56857', topics: ['知识点梳理', '选择题练习', '分析题复习'] },
  { id: '408', name: '408', symbol: '</>', color: '#9971e6', topics: ['数据结构', '计算机组成原理', '操作系统', '计算机网络'] }
];
function examSubject(id) {
  return EXAM_SUBJECTS.find(function (s) { return s.id === id; });
}
var MASTERY = [
  { v: 'mastered', label: '完全听懂', short: '听懂', cls: 'ok', icon: '✓', desc: '一遍就懂，不用回看' },
  { v: 'review', label: '需要复习', short: '复习', cls: 'gold', icon: '↻', desc: '大概懂了，找时间再过一遍' },
  { v: 'focus', label: '重点关注', short: '重点', cls: 'blue', icon: '★', desc: '重要考点/难点，重点标记' },
  { v: 'fuzzy', label: '还有疑问', short: '疑问', cls: 'bad', icon: '?', desc: '没看懂，需要再查资料' }
];
var MASTERY_MAP = {};
MASTERY.forEach(function (m) { MASTERY_MAP[m.v] = m; });
// 资源库分类
var RES_CATS = [
  { v:'baidu',label:'百度网盘',icon:'cloud' },
  { v: 'site', label: '学习网站', icon: 'globe' },
  { v: 'doc', label: '文档手册', icon: 'doc' },
  { v: 'tool', label: '工具软件', icon: 'tool' },
  { v: 'book', label: '书单资料', icon: 'library' },
  { v: 'video', label: '视频课程', icon: 'video' },
  { v: 'local', label: '本地文件', icon: 'folder' },
  { v: 'other', label: '其他', icon: 'clip' }
];
var RES_CAT_MAP = {};
RES_CATS.forEach(function (c) { RES_CAT_MAP[c.v] = c; });

// 算法刷题
var DIFFS = [
  { v: 'easy', label: '简单', cls: 'ok' },
  { v: 'medium', label: '中等', cls: 'gold' },
  { v: 'hard', label: '困难', cls: 'bad' }
];
var DIFF_MAP = {};
DIFFS.forEach(function (d) { DIFF_MAP[d.v] = d; });
var ALGO_STATUS = [
  { v: 'todo', label: '未开始', cls: '' },
  { v: 'doing', label: '在练', cls: 'blue' },
  { v: 'review', label: '待复习', cls: 'gold' },
  { v: 'mastered', label: '已掌握', cls: 'ok' }
];
var ALGO_STATUS_MAP = {};
ALGO_STATUS.forEach(function (s) { ALGO_STATUS_MAP[s.v] = s; });
var ALGO_PLATFORMS = [
  { v: 'leetcode', label: 'LeetCode' },
  { v: 'nowcoder', label: '牛客' },
  { v: 'luogu', label: '洛谷' },
  { v: 'codeforces', label: 'Codeforces' },
  { v: 'other', label: '其他' }
];
var ALGO_PLATFORM_MAP = {};
ALGO_PLATFORMS.forEach(function (p) { ALGO_PLATFORM_MAP[p.v] = p; });
var ALGO_TAGS = ['数组', '链表', '哈希表', '双指针', '滑动窗口', '栈', '队列', '字符串',
  '二分查找', '排序', '递归', '回溯', '贪心', '动态规划', '树', '图', '堆', '位运算',
  '数学', '并查集', '前缀和', '模拟'];
var COLORS = ['#4f8ff7', '#3ddc97', '#f7b955', '#c084fc', '#fb7185', '#22d3ee', '#f97316', '#a3e635'];
var PLATFORM_TAGS = { baidu:'百度网盘', bilibili: 'B站', other: '其他' };
var QUOTES = [
  '今天多学一节，明天少慌一分。',
  '代码是敲出来的，不是看出来的。',
  '把大目标拆成一个个小章节，就够了。',
  '看视频只是输入，动手写才算学会。',
  '进度条不会骗人，坚持打卡就会变绿。',
  '别追求一天学完，追求一天都别断。'
];
export {
  KEY, THEME_KEY, BACKUP_KEY, BRAND, EXAM_SUBJECTS, examSubject,
  MASTERY, MASTERY_MAP, RES_CATS, RES_CAT_MAP,
  DIFFS, DIFF_MAP, ALGO_STATUS, ALGO_STATUS_MAP,
  ALGO_PLATFORMS, ALGO_PLATFORM_MAP, ALGO_TAGS, COLORS,
  PLATFORM_TAGS, QUOTES
};
