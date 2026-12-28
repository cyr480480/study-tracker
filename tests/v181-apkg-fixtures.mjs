// 为真实 Anki 导入验证生成浏览器端 .apkg 夹具（站点自身 builder，非 genanki）。
// 用法：node tests/v181-apkg-fixtures.mjs <输出目录>
import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import * as fflate from 'fflate';
import initSqlJs from 'sql.js';
import { buildApkg } from '../web/js/features/anki-package/builder.js';
import { ALGO_HOT100 } from '../web/js/core/algo-hot100.js';
import { guidFor } from '../web/js/features/anki-package/guid.js';

const out = process.argv[2];
if (!out) throw new Error('需要输出目录参数');
fs.mkdirSync(out, { recursive: true });
const SQL = await initSqlJs({ wasmBinary: gunzipSync(fs.readFileSync('web/vendor/sql-wasm.wasm.gz')) });
const libs = { SQL, fflate };
const timestamp = Date.UTC(2026, 11, 26, 2, 0, 0);

const full = ALGO_HOT100.map(h => ({
  id: 'h' + h.no, title: h.title,
  front: '<div class="card-title">' + h.no + '. ' + h.title + ' 中文😀</div>',
  back: '<div>解析 &lt;code&gt;if (a &lt; b)&lt;/code&gt; &amp; Java · ' + h.no + '</div>',
  tags: ['学习打卡', '算法错题', '数据结构']
}));
// 只改第一条的背面，其余完全一致（GUID 必须不变）。
const updated = full.map((p, i) => i === 0 ? { ...p, back: '<div>更新后的解析（真实导入验证）</div>' } : p);
const subset = full.slice(0, 20);
const special = [
  { id: 'sp-1', title: '特殊字符', front: '<div>中文 😀 "引号" &lt;script&gt;alert(1)&lt;/script&gt;</div>', back: '<pre><code>if (a &lt; b) { return "x"; }</code></pre>', tags: ['A B', '#标签^'] },
  { id: '', title: '', front: '', back: 'back', tags: [] },
  null,
  { id: 'sp-empty-back', title: 't', front: 'front', back: '   ' }
];

async function write(name, problems, ts) {
  const r = await buildApkg(problems, { timestamp: ts || timestamp, libraries: libs });
  const bytes = Buffer.from(r.bytes);
  fs.writeFileSync(path.join(out, name), bytes);
  return { name, bytes: bytes.length, count: r.count, skipped: r.skipped };
}
const files = [];
const custom={id:'custom-1',front:'极限题',back:'答案',custom:true,tags:['数学']};
await write('cloze.apkg',[{...custom,id:'fill',front:'甲 ==乙== {{c2::丙::提示}}'}],timestamp+9000);
await write('subjects.apkg',[custom],timestamp+6000);
await write('subjects-updated.apkg',[{...custom,back:'新答案'}],timestamp+8000);
files.push(await write('full.apkg', full));
files.push(await write('updated.apkg', updated, timestamp + 1000));
files.push(await write('subset.apkg', subset, timestamp + 2000));
files.push(await write('special.apkg', special, timestamp + 3000));
// 损坏文件：ZIP 头但不是合法 apkg；以及空文件。
fs.writeFileSync(path.join(out, 'broken.apkg'), Buffer.from('PK\u0003\u0004not-a-real-apkg'));
fs.writeFileSync(path.join(out, 'empty.apkg'), Buffer.alloc(0));
const keys = full.map(p => String(p.id));
const guids = await Promise.all(keys.map(k => guidFor('study-tracker-wrong', k)));
fs.writeFileSync(path.join(out, 'fixtures.json'), JSON.stringify({ files, keys, guids, timestamp }, null, 2));
console.log(JSON.stringify({ files, keys: keys.length }));
