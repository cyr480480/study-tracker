import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {spawnSync} from 'node:child_process';
import * as fflate from 'fflate';
import initSqlJs from 'sql.js';
import {ALGO_HOT100} from '../web/js/core/algo-hot100.js';
import {guidFor} from '../web/js/features/anki-package/guid.js';
import {buildApkg,DECK_ID,MODEL_ID,DECK_NAME,MODEL_NAME} from '../web/js/features/anki-package/builder.js';

function pythonPath(){
  const cands=[process.env.PYTHON,process.env.LOCALAPPDATA+'/Programs/Python/Python312/python.exe','python','python3'].filter(Boolean);
  for(const p of cands){const r=spawnSync(p,['-c','import genanki'],{encoding:'utf8',stdio:'pipe'});if(r.status===0)return p;}
  throw new Error('找不到已安装 genanki 的 Python，无法执行 GUID 对照测试');
}
async function loadSQL(){
  const wasm=gunzipSync(fs.readFileSync('web/vendor/sql-wasm.wasm.gz'));
  return initSqlJs({wasmBinary:wasm});
}
test('V13 APKG：GUID 与 genanki 向量及 Hot 100 全部 100 题一致',async()=>{
  assert.equal(await guidFor('study-tracker-wrong','1'),'u)cbyj1X8I');
  const problems=ALGO_HOT100.map((h,_i)=>({id:'h'+h.no,title:h.title,front:'<b>'+h.no+'. '+h.title+' 中文😀</b>',back:'<p>解析 &lt;code&gt;</p>',tags:['学习打卡','算法错题']}));
  const py=pythonPath();
  const keys=problems.map(p=>String(p.id||p.title||p.front).slice(0,200));
  const script='import sys,json,genanki\nkeys=json.load(sys.stdin)\nprint(json.dumps([genanki.guid_for("study-tracker-wrong",k) for k in keys]))';
  const res=spawnSync(py,['-X','utf8','-B','-c',script],{input:JSON.stringify(keys),encoding:'utf8'});
  assert.equal(res.status,0,res.stderr);
  const expected=JSON.parse(res.stdout);
  const actual=await Promise.all(keys.map(k=>guidFor('study-tracker-wrong',k)));
  assert.deepEqual(actual,expected);
  assert.equal(new Set(actual).size,100);
});
test('V13 APKG：100 题真实生成 SQLite/ZIP，模型牌组字段与重复更新一致',async()=>{
  const SQL=await loadSQL();
  const timestamp=Date.UTC(2026,11,26,2,0,0);
  const problems=ALGO_HOT100.map(h=>({id:'h'+h.no,title:h.title,front:'<div class="card-title">'+h.no+' '+h.title+'</div>',back:'<div>中文解析 😀 &amp; Java</div>',tags:['学习打卡','算法错题','数据结构']}));
  const out=await buildApkg(problems,{timestamp,libraries:{SQL,fflate}});
  assert.equal(out.count,100);assert.equal(out.skipped,0);
  assert.ok(out.bytes.length>10000);
  assert.deepEqual(Array.from(out.bytes.slice(0,2)),[0x50,0x4b]);
  const files=fflate.unzipSync(out.bytes);
  assert.ok(files['collection.anki2']&&files['media']);
  assert.equal(new TextDecoder().decode(files.media),'{}');
  const db=new SQL.Database(files['collection.anki2']);
  const row=db.exec('SELECT models,decks FROM col')[0].values[0];
  const models=JSON.parse(row[0]),decks=JSON.parse(row[1]);
  const model=models[String(MODEL_ID)];
  assert.equal(model.name,MODEL_NAME);assert.equal(model.did,DECK_ID);
  assert.deepEqual(model.flds.map(f=>f.name),['Front','Back']);
  assert.equal(model.tmpls.length,1);
  assert.equal(model.tmpls[0].qfmt,'{{Front}}');
  assert.equal(model.tmpls[0].afmt,'{{FrontSide}}\n<hr id=answer>\n{{Back}}');
  assert.equal(decks[String(DECK_ID)].name,DECK_NAME);
  const notes=db.exec('SELECT guid,mid,tags,flds FROM notes ORDER BY id')[0].values;
  assert.equal(notes.length,100);
  assert.ok(notes.every(n=>Number(n[1])===MODEL_ID&&n[3].split('\x1f').length===2));
  assert.ok(notes[0][2].startsWith(' 学习打卡 算法错题 '));
  assert.match(notes[0][3],/中文解析 😀 &amp; Java/);
  const cards=db.exec('SELECT did,ord,nid FROM cards')[0].values;
  assert.equal(cards.length,100);
  assert.ok(cards.every(c=>Number(c[0])===DECK_ID&&Number(c[1])===0));
  const guids=await Promise.all(problems.map(p=>guidFor('study-tracker-wrong',p.id)));
  assert.deepEqual(notes.map(n=>n[0]),guids);
  db.close();
  // 重复导出/修改解析后 GUID 相同，模拟 Anki 按 GUID 更新而非新增。
  const updated=problems.map((p,i)=>({...p,back:i===0?'<div>更新后的解析</div>':p.back}));
  const out2=await buildApkg(updated,{timestamp:timestamp+1000,libraries:{SQL,fflate}});
  const files2=fflate.unzipSync(out2.bytes);const db2=new SQL.Database(files2['collection.anki2']);
  const notes2=db2.exec('SELECT guid,flds FROM notes ORDER BY id')[0].values;
  assert.deepEqual(notes2.map(n=>n[0]),notes.map(n=>n[0]));
  assert.match(notes2[0][1],/更新后的解析/);
  db2.close();
  assert.equal(out2.count,100);
});
test('V13 APKG：空题目、异常输入跳过，中文 Emoji 特殊符号与字段转义',async()=>{
  const SQL=await loadSQL();
  const problems=[
    {id:'ok-1',title:'特殊',front:'<div>中文 😀 "引号" &lt;script&gt;</div>',back:'<pre><code>if (a &lt; b) { return "x"; }</code></pre>',tags:['A B','#标签^']},
    {id:'',title:'',front:'',back:'back',tags:[]},
    null,
    {id:'no-back',title:'t',front:'front',back:'   '}
  ];
  const out=await buildApkg(problems,{timestamp:Date.UTC(2026,0,1),libraries:{SQL,fflate}});
  assert.equal(out.count,1);assert.equal(out.skipped,3);
  const files=fflate.unzipSync(out.bytes);const db=new SQL.Database(files['collection.anki2']);
  const n=db.exec('SELECT tags,flds FROM notes')[0].values[0];
  assert.match(n[0],/A_B/);assert.ok(!n[0].includes('#')&&!n[0].includes('^'));
  assert.ok(n[1].includes('中文 😀'));
  db.close();
});
