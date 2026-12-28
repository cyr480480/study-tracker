import test from 'node:test';
import assert from 'node:assert/strict';
import { obsPlanFile, obsWrapGenerated, obsParseFile, obsHashText, obsCopyPath, obsBaselineScope, obsBaselineMap, obsBaselineWith, OBS_START, OBS_END } from '../web/js/features/obsidian/conflict.js';
import { mergeWereadMarked, wereadGeneratedShrink, START, END } from '../web/js/core/weread-export.js';

test('V18.1 V16 Obsidian V12 保护：手写尾段、生成区手工修改检测、无标记旧文件与副本', () => {
  assert.equal(START, OBS_START);
  assert.equal(END, OBS_END);
  const raw = '# 标题\n\n生成内容 A';
  const first = obsPlanFile(raw, null, '');
  assert.equal(first.action, 'write');
  assert.equal(first.status, '新增');
  const hand = first.write + '\n个人手写内容';
  assert.equal(obsPlanFile(raw, hand, first.hash).action, 'none', '未变');
  const changed = obsPlanFile('# 标题\n\n生成内容 B', hand, first.hash);
  assert.equal(changed.action, 'write');
  assert.equal(changed.status, '更新');
  assert.match(changed.write, /个人手写内容/, '更新仍保留手写尾段');
  // 生成区被手工修改且基线不匹配 → 冲突
  const edited = hand.replace('生成内容 A', '手工修改生成区');
  const conflict = obsPlanFile('# 标题\n\n生成内容 B', edited, first.hash);
  assert.equal(conflict.action, 'conflict');
  assert.equal(conflict.reason, 'edited-generated');
  assert.match(conflict.write, /个人手写内容/);
  // 无标记旧文件
  assert.equal(obsPlanFile(raw, '无标记的旧内容', '').action, 'conflict');
  assert.equal(obsPlanFile(raw, '无标记的旧内容', '').legacy, true);
  assert.equal(obsPlanFile(raw, raw, '').action, 'write', '无标记但与生成内容一致时可升级');
  assert.equal(obsPlanFile(raw, null, '').write.includes(OBS_START), true);
  assert.equal(obsParseFile(first.write).marked, true);
  assert.equal(obsCopyPath('微信读书/书名.md'), '微信读书/书名 (同步副本).md');
  assert.match(obsHashText('abc'), /^[0-9a-f]+-3$/);
});

test('V18.1 V16 Obsidian 基线按账号/仓库/根目录隔离', () => {
  const k1 = obsBaselineScope('u', 'vault-1', '学习打卡');
  const k2 = obsBaselineScope('u2', 'vault-1', '学习打卡');
  const k3 = obsBaselineScope('u', 'vault-1', '其他根目录');
  assert.notEqual(k1, k2);
  assert.notEqual(k1, k3);
  const b = obsBaselineWith(null, k1, { 'a.md': 'hash1' });
  assert.equal(obsBaselineMap(b, k1)['a.md'], 'hash1');
  assert.deepEqual(obsBaselineMap(b, k2), {});
  const b2 = obsBaselineWith(b, k2, { 'a.md': 'hash2' });
  assert.equal(obsBaselineMap(b2, k1)['a.md'], 'hash1');
  assert.equal(obsBaselineMap(b2, k2)['a.md'], 'hash2');
});

test('V18.1 V16 微信读书导出复用标记体系：空文件、重复标记、删除标记异常', () => {
  assert.equal(mergeWereadMarked('', '正文'), START + '\n正文\n' + END + '\n');
  const one = mergeWereadMarked('', '第一版');
  const two = mergeWereadMarked(one + '\n手写', '第二版');
  assert.match(two, /第二版/);
  assert.match(two, /手写/);
  assert.equal((two.match(new RegExp(START.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length, 1, '不重复插入标记');
  assert.equal(mergeWereadMarked('无标记文件', '正文'), null);
  const broken = START + '\n只有开始标记';
  assert.equal(wereadGeneratedShrink(broken, '正文').noMarker, true);
  assert.equal(obsWrapGenerated('---\ntitle: x\n---\n正文').startsWith('---'), true, 'Front Matter 保留在最前');
});
