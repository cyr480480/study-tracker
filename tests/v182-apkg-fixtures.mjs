// V18.2 P1-02：生成浏览器端与 Python export_wrong.py 双向交叉导入夹具（100 题）。
// 用法：node tests/v182-apkg-fixtures.mjs <输出目录>
import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import * as fflate from 'fflate';
import initSqlJs from 'sql.js';
import { buildApkg } from '../web/js/features/anki-package/builder.js';
import { guidFor } from '../web/js/features/anki-package/guid.js';

const out = process.argv[2];
if (!out) throw new Error('需要输出目录参数');
fs.mkdirSync(out, { recursive: true });
const SQL = await initSqlJs({ wasmBinary: gunzipSync(fs.readFileSync('web/vendor/sql-wasm.wasm.gz')) });
const libs = { SQL, fflate };
const timestamp = Date.now() - 10000;
const problems = [];
for (let i = 1; i <= 100; i++) {
  problems.push({
    id: 'cross-' + i,
    title: '交叉导入题 ' + i,
    url: 'https://example.invalid/q/' + i,
    platform: 'leetcode',
    difficulty: i % 3 === 0 ? 'easy' : (i % 3 === 1 ? 'medium' : 'hard'),
    tags: ['数组', i % 2 ? '链表' : '动态规划'],
    front: '<div class="card-title">' + i + '. 交叉导入题 ' + i + ' 中文😀</div>',
    back: '<div>解析 &lt;code&gt;if (a &lt; b)&lt;/code&gt; &amp; Java · ' + i + '</div>'
  });
}
const updated = problems.map((p, i) => i === 0 ? { ...p, back: '<div>Python 交叉更新解析 v2</div>' } : p);
// 站点浏览器导出接口产出的错题 JSON（Python export_wrong.py 的输入格式）
const exportJson = (list) => ({ version: 1, problems: list });
fs.writeFileSync(path.join(out, 'problems.json'), JSON.stringify(exportJson(problems), null, 2));
fs.writeFileSync(path.join(out, 'updated.json'), JSON.stringify(exportJson(updated), null, 2));
// 含无效条目/重复提交：用于验证双向跳过与重复导入策略（D 场景）
const mixed = [problems[0], problems[1], null, { id: 'no-front', title: '缺正面', front: '', back: 'x' }, { id: 'no-back', title: '缺背面', front: 'x', back: '   ' }, problems[2]];
fs.writeFileSync(path.join(out, 'mixed.json'), JSON.stringify({ version: 1, problems: mixed }, null, 2));
// 浏览器端导出的错题 JSON 同构输入（字段与 features/anki-export.js 的 buildAnkiExport 输出一致）
fs.writeFileSync(path.join(out, 'browser-export.json'), JSON.stringify(exportJson(problems), null, 2));

async function write(name, list, ts) {
  const r = await buildApkg(list, { timestamp: ts || timestamp, libraries: libs });
  const bytes = Buffer.from(r.bytes);
  fs.writeFileSync(path.join(out, name), bytes);
  return { name, bytes: bytes.length, count: r.count, skipped: r.skipped };
}
const files = [];
files.push(await write('browser-full.apkg', problems));
files.push(await write('browser-updated.apkg', updated, timestamp + 12000));
files.push(await write('browser-mixed.apkg', mixed, timestamp + 2000));
const keys = problems.map(p => p.id);
const guids = await Promise.all(keys.map(k => guidFor('study-tracker-wrong', k)));
fs.writeFileSync(path.join(out, 'fixtures.json'), JSON.stringify({ files, keys, guids, count: problems.length, timestamp }, null, 2));
console.log(JSON.stringify({ files, count: problems.length }));
