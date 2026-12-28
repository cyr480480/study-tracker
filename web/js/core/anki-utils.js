/* =========================================================
 * Anki 导出纯函数：Hot 100 精确匹配、仅移除 Java 围栏代码
 * =======================================================*/
import { ALGO_HOT100 } from './algo-hot100.js';

function hotNormTitle(title) {
  return String(title || '').toLowerCase()
    .replace(/^\s*\d+[\.\、:：\s]*/, '')
    .replace(/[\s·\-—_()（）]/g, '')
    .replace(/结点/g, '节点');
}

const HOT_BY_SLUG = new Map(ALGO_HOT100.map(h => [h.slug, h]));
const HOT_BY_TITLE = new Map(ALGO_HOT100.map(h => [hotNormTitle(h.title), h]));

function hotSlugFromUrl(raw) {
  try {
    const u = new URL(String(raw || '').trim());
    if (!/(^|\.)leetcode\.(cn|com)$/i.test(u.hostname)) return null;
    const m = /^\/problems\/([^/]+)(?:\/|$)/i.exec(u.pathname);
    if (!m) return null;
    return decodeURIComponent(m[1]).toLowerCase();
  } catch {
    return null;
  }
}

function hotTitleNumber(title) {
  const m = /^\s*(\d+)\s*[\.\、:：\s]/.exec(String(title || ''));
  return m ? Number(m[1]) : null;
}

// URL 指向 LeetCode 题目时只按完整 slug 精确匹配；无题目 slug 时才用标题精确匹配。
function hotForProblem(problem) {
  if (!problem) return null;
  const url = String(problem.url || '').trim();
  if (url) {
    const slug = hotSlugFromUrl(url);
    if (slug) return HOT_BY_SLUG.get(slug) || null;
  }
  const h = HOT_BY_TITLE.get(hotNormTitle(problem.title));
  if (!h) return null;
  const no = hotTitleNumber(problem.title);
  if (no != null && no !== h.no) return null;
  return h;
}

// 仅移除带 java 标记的围栏代码块；text / 输入输出示例 / 普通说明等全部保留。
function stripJavaCode(markdown) {
  return String(markdown || '')
    .replace(/```[ \t]*java\b[^\n]*\r?\n[\s\S]*?```[ \t]*(?:\r?\n)?/gi, '')
    .replace(/~~~[ \t]*java\b[^\n]*\r?\n[\s\S]*?~~~[ \t]*(?:\r?\n)?/gi, '')
    .trim();
}

export { hotNormTitle, hotSlugFromUrl, hotForProblem, stripJavaCode };
