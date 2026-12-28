import test from 'node:test';
import assert from 'node:assert/strict';
import { OBS_START, OBS_END, obsWrapGenerated, obsParseFile, obsHashText, obsPlanFile, obsCopyPath, obsBaselineScope, obsBaselineMap, obsBaselineWith } from '../web/js/features/obsidian/conflict.js';

const raw = '---\ntype: "学习打卡/算法"\n---\n\n# 算法刷题\n\n网站生成内容\n';
const manual = '\n## 我的个人补充\n\n这里的内容永久保留。\n';

test('Obsidian：生成区标记保留 Front Matter，手写尾段可解析', () => {
  const wrapped = obsWrapGenerated(raw);
  assert.ok(wrapped.startsWith('---\ntype: "学习打卡/算法"\n---\n' + OBS_START), wrapped.slice(0, 80));
  assert.ok(wrapped.endsWith(OBS_END + '\n'));
  const parsed = obsParseFile(wrapped + manual);
  assert.equal(parsed.marked, true);
  assert.equal(parsed.generated, wrapped.trimEnd());
  assert.equal(parsed.after, '\n' + manual);
  assert.ok(parsed.generated.includes('网站生成内容'));
  assert.equal(parsed.after.includes('永久保留'), true);
});

test('Obsidian：新文件直接写入带标记内容', () => {
  const plan = obsPlanFile(raw, null, '');
  assert.equal(plan.action, 'write');
  assert.equal(plan.kind, 'new');
  assert.equal(plan.status, '新增');
  assert.equal(plan.write, obsWrapGenerated(raw));
});

test('Obsidian：旧版未编辑文件可无冲突升级，同名手写文件首次同步必须判冲突', () => {
  const upgrade = obsPlanFile(raw, raw, '');
  assert.equal(upgrade.action, 'write');
  assert.equal(upgrade.kind, 'update');
  assert.equal(upgrade.write, obsWrapGenerated(raw));

  const custom = '# 我自己的算法笔记\n\n不要覆盖我。\n';
  const conflict = obsPlanFile(raw, custom, '');
  assert.equal(conflict.action, 'conflict');
  assert.equal(conflict.reason, 'non-generated');
  assert.equal(conflict.legacy, true);
  assert.equal(conflict.write, obsWrapGenerated(raw));
  assert.ok(!conflict.write.includes('不要覆盖我'));
});

test('Obsidian：标记后手写内容在数据更新时原样保留，且重复同步未变', () => {
  const first = obsWrapGenerated(raw);
  const onDisk = first + manual;
  const baseline = obsHashText(obsParseFile(first).generated);
  const nextRaw = raw.replace('网站生成内容', '网站更新后的内容');
  const plan = obsPlanFile(nextRaw, onDisk, baseline);
  assert.equal(plan.action, 'write');
  assert.equal(plan.kind, 'update');
  assert.ok(plan.write.includes('网站更新后的内容'));
  assert.ok(plan.write.endsWith(manual), plan.write.slice(-80));
  assert.equal(obsPlanFile(nextRaw, plan.write, plan.hash).action, 'none');
});

test('Obsidian：手改生成区被判冲突，覆盖时仍保留手写尾段，可另存副本名', () => {
  const first = obsWrapGenerated(raw);
  const baseline = obsHashText(obsParseFile(first).generated);
  const edited = first.replace('网站生成内容', '我手改的生成区内容') + manual;
  const nextRaw = raw.replace('网站生成内容', '网站新内容');
  const plan = obsPlanFile(nextRaw, edited, baseline);
  assert.equal(plan.action, 'conflict');
  assert.equal(plan.reason, 'edited-generated');
  assert.equal(plan.legacy, false);
  assert.ok(plan.write.includes('网站新内容'));
  assert.ok(!plan.write.includes('我手改的生成区内容'));
  assert.ok(plan.write.endsWith(manual));
  assert.equal(obsCopyPath('课程/高数.md'), '课程/高数 (同步副本).md');
  assert.equal(obsCopyPath('算法刷题.md'), '算法刷题 (同步副本).md');
});

test('Obsidian：同步基线按账号 / 仓库 / 根目录 / 相对路径隔离', () => {
  const keys = [
    obsBaselineScope('account-a', 'vault-1', '学习打卡'),
    obsBaselineScope('account-b', 'vault-1', '学习打卡'),
    obsBaselineScope('account-a', 'vault-2', '学习打卡'),
    obsBaselineScope('account-a', 'vault-1', '学习打卡2')
  ];
  assert.equal(new Set(keys).size, 4);
  const scopeA = keys[0], scopeB = keys[1];
  let baseline = obsBaselineWith({scopes: {}}, scopeA, {'算法刷题.md': 'hash-a1'});
  assert.deepEqual(obsBaselineMap(baseline, scopeA), {'算法刷题.md': 'hash-a1'});
  assert.deepEqual(obsBaselineMap(baseline, scopeB), {});
  baseline = obsBaselineWith(baseline, scopeB, {'算法刷题.md': 'hash-b1'});
  // 写入另一个作用域不会覆盖前一个作用域里的同名相对路径。
  assert.deepEqual(obsBaselineMap(baseline, scopeA), {'算法刷题.md': 'hash-a1'});
  assert.deepEqual(obsBaselineMap(baseline, scopeB), {'算法刷题.md': 'hash-b1'});
  const updated = obsBaselineWith(baseline, scopeA, {'算法刷题.md': 'hash-a2'});
  assert.deepEqual(obsBaselineMap(updated, scopeA), {'算法刷题.md': 'hash-a2'});
  assert.deepEqual(obsBaselineMap(updated, scopeB), {'算法刷题.md': 'hash-b1'});
  // 旧版扁平 baseline 不再被误用。
  assert.deepEqual(obsBaselineMap({'算法刷题.md': 'legacy'}, scopeA), {});
});
