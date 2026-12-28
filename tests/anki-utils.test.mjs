import test from 'node:test';
import assert from 'node:assert/strict';
import { ALGO_HOT100 } from '../web/js/core/algo-hot100.js';
import { hotForProblem, stripJavaCode } from '../web/js/core/anki-utils.js';

for (const h of ALGO_HOT100) {
  test(`Hot 100 匹配：${h.no}. ${h.title} 按完整 slug 精确命中`, () => {
    const p = {
      title: '完全不同的展示标题 ' + h.no,
      url: 'https://leetcode.cn/problems/' + h.slug + '/description/?envType=study-plan-v2'
    };
    assert.equal(hotForProblem(p)?.no, h.no);
  });
}

test('Hot 100 全部 100 题：只有标题时也能按标题精确匹配', () => {
  assert.equal(ALGO_HOT100.length, 100);
  for (const h of ALGO_HOT100) {
    assert.equal(hotForProblem({ title: h.title, url: '' })?.no, h.no, h.title);
    assert.equal(hotForProblem({ title: h.no + '. ' + h.title, url: '' })?.no, h.no, h.no + '. ' + h.title);
  }
});

test('Hot 100 匹配：相似题名 / 相似 slug 不再误配到前缀题', () => {
  assert.equal(hotForProblem({ title: '环形链表 II', url: 'https://leetcode.cn/problems/linked-list-cycle-ii/' })?.no, 142);
  assert.equal(hotForProblem({ title: '跳跃游戏 II', url: 'https://leetcode.cn/problems/jump-game-ii/description/' })?.no, 45);
  assert.equal(hotForProblem({ title: '两数之和 II', url: 'https://leetcode.cn/problems/two-sum-ii-input-array-is-sorted/' }), null);
  // URL 明确指向非 Hot 100 题时，不用标题回退到同名 Hot 100 题。
  assert.equal(hotForProblem({ title: '两数之和', url: 'https://leetcode.cn/problems/two-sum-ii/' }), null);
  assert.equal(hotForProblem({ title: '环形链表', url: 'https://leetcode.cn/problems/linked-list-cycle-iii/' }), null);
  assert.equal(hotForProblem({ title: '跳跃游戏', url: 'https://leetcode.cn/problems/jump-game-iii/' }), null);
  // 非 LeetCode 链接或空链接：只允许标题+题号严格匹配。
  assert.equal(hotForProblem({ title: '两数之和 II', url: '' }), null);
  assert.equal(hotForProblem({ title: '两数之和 III - 数据结构设计', url: 'https://example.com/two-sum-iii' }), null);
  assert.equal(hotForProblem({ title: '跳跃游戏 III', url: '' }), null);
  assert.equal(hotForProblem({ title: '环形链表 III', url: '' }), null);
  assert.equal(hotForProblem({ title: '142. 环形链表', url: '' }), null);
  assert.equal(hotForProblem({ title: '141. 环形链表 II', url: '' }), null);
  assert.equal(hotForProblem({ title: '两数之和', url: 'https://example.com/?q=/problems/two-sum-ii' })?.no, 1);
  assert.equal(hotForProblem({ title: '两数之和 II', url: 'https://leetcode.cn/problemset/' }), null);
  assert.equal(hotForProblem({ title: '两数之和', url: 'https://leetcode.cn/problems/two-sum/?from=hot' })?.no, 1);
  assert.equal(hotForProblem(null), null);
});

test('Anki 解析过滤：只移除 Java 代码，保留 text 示例/输入输出与其他说明', () => {
  const md = [
    '## 思路',
    '',
    '```text',
    '输入：nums = [2,7,11,15], target = 9',
    '输出：[0,1]',
    '```',
    '',
    '先解释思路，再给代码。',
    '',
    '```java',
    'class Solution { public int[] twoSum(int[] a, int t) { return null; } }',
    '```',
    '',
    '```Java',
    'class Another { }',
    '```',
    '',
    '```javascript',
    'const keep = "javascript 示例";',
    '```',
    '',
    '```',
    '无语言标记的输入输出示例',
    '```',
    '',
    '~~~java',
    'class TildeJava {}',
    '~~~',
    '',
    '结尾说明仍然保留。'
  ].join('\n');
  const out = stripJavaCode(md);
  assert.ok(out.includes('输入：nums = [2,7,11,15], target = 9'));
  assert.ok(out.includes('输出：[0,1]'));
  assert.ok(out.includes('先解释思路，再给代码。'));
  assert.ok(out.includes('const keep = "javascript 示例";'));
  assert.ok(out.includes('无语言标记的输入输出示例'));
  assert.ok(out.includes('结尾说明仍然保留。'));
  assert.ok(!out.includes('class Solution'));
  assert.ok(!out.includes('class Another'));
  assert.ok(!out.includes('class TildeJava'));
  assert.equal(stripJavaCode('```java\nclass OnlyCode {}\n```'), '');
  assert.equal(stripJavaCode('纯文字解析，没有代码'), '纯文字解析，没有代码');
});
