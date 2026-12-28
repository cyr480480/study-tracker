// 浏览器直接生成与 Python genanki 兼容的 .apkg（固定 DECK_ID/MODEL_ID、相同 GUID 与模型）。
import { guidFor } from './guid.js';

export const DECK_ID=1748202601;
export const CLOZE_MODEL_ID=1748202604;
export const MODEL_ID=1748202602;
export const DECK_NAME='学习打卡::算法错题';
export const MODEL_NAME='学习打卡错题';
const MAX_CARDS=10000;
const CSS=`
.card { font-family: -apple-system, "Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif;
  font-size: 15px; line-height: 1.75; color: #1f2430; background: #fbfcff; text-align: left; padding: 14px 16px; }
.card-title { font-size: 20px; font-weight: 700; margin-bottom: 4px; overflow-wrap: anywhere; }
.card-title a { color: inherit; text-decoration: none; }
.card-meta { color: #6b7385; font-size: 13px; margin-bottom: 10px; }
.card-statement, .card-analysis { overflow-wrap: anywhere; }
.card-label { font-weight: 700; font-size: 13px; color: #3b6fc4; margin: 14px 0 6px; letter-spacing: .04em; }
.card-section:first-child .card-label { margin-top: 0; }
.mistake, .thought { background: #f1f4fa; border-left: 3px solid #8aa4d6; border-radius: 6px; padding: 8px 12px; margin: 8px 0; }
.mistake-meta, .thought-meta { font-size: 12px; color: #6b7385; margin-bottom: 4px; }
.mistake p, .thought p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.muted { color: #888; }
.src { margin-top: 14px; font-size: 13px; }
.src a { color: #3b6fc4; }
pre { background: #1e2430; color: #e6edf3; border-radius: 8px; padding: 10px 12px; overflow-x: auto;
  font-size: 13px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; }
code { font-family: Consolas, "SFMono-Regular", "Microsoft YaHei", monospace; }
:not(pre) > code { background: #eef1f7; padding: 1px 5px; border-radius: 4px; }
blockquote { margin: 8px 0; padding-left: 10px; border-left: 3px solid #b9c4da; color: #555; }
table { border-collapse: collapse; margin: 8px 0; }
th, td { border: 1px solid #cdd5e3; padding: 4px 8px; }
hr { border: 0; border-top: 1px solid #d8dfec; margin: 14px 0; }
.nightMode.card, .card.nightMode, .nightMode .card, .night_mode.card, .night_mode .card {
  color: #e6ebf5; background: #1b2230; }
.nightMode .card-label, .night_mode .card-label, .nightMode .src a, .night_mode .src a { color: #8fb4ff; }
.nightMode .mistake, .night_mode .mistake, .nightMode .thought, .night_mode .thought {
  background: #242d3d; border-left-color: #5b7cb8; }
.nightMode .card-meta, .night_mode .card-meta, .nightMode .mistake-meta, .night_mode .mistake-meta,
.nightMode .thought-meta, .night_mode .thought-meta { color: #9aa7bd; }
.nightMode :not(pre) > code, .night_mode :not(pre) > code { background: #2b3547; }
`;
const SCHEMA=`
CREATE TABLE col (id integer primary key, crt integer not null, mod integer not null, scm integer not null, ver integer not null, dty integer not null, usn integer not null, ls integer not null, conf text not null, models text not null, decks text not null, dconf text not null, tags text not null);
CREATE TABLE notes (id integer primary key, guid text not null, mid integer not null, mod integer not null, usn integer not null, tags text not null, flds text not null, sfld integer not null, csum integer not null, flags integer not null, data text not null);
CREATE TABLE cards (id integer primary key, nid integer not null, did integer not null, ord integer not null, mod integer not null, usn integer not null, type integer not null, queue integer not null, due integer not null, ivl integer not null, factor integer not null, reps integer not null, lapses integer not null, left integer not null, odue integer not null, odid integer not null, flags integer not null, data text not null);
CREATE TABLE revlog (id integer primary key, cid integer not null, usn integer not null, ease integer not null, ivl integer not null, lastIvl integer not null, factor integer not null, time integer not null, type integer not null);
CREATE TABLE graves (usn integer not null, oid integer not null, type integer not null);
CREATE INDEX ix_notes_usn on notes (usn);
CREATE INDEX ix_cards_usn on cards (usn);
CREATE INDEX ix_revlog_usn on revlog (usn);
CREATE INDEX ix_cards_nid on cards (nid);
CREATE INDEX ix_cards_sched on cards (did, queue, due);
CREATE INDEX ix_revlog_cid on revlog (cid);
CREATE INDEX ix_notes_csum on notes (csum);
`;
const COL_CONF=JSON.stringify({activeDecks:[1],addToCur:true,collapseTime:1200,curDeck:1,curModel:'1425279151691',dueCounts:true,estTimes:true,newBury:true,newSpread:0,nextPos:1,sortBackwards:false,sortType:'noteFld',timeLim:0});
const DEFAULT_DECK={collapsed:false,conf:1,desc:'',dyn:0,extendNew:10,extendRev:50,id:1,lrnToday:[0,0],mod:1425279151,name:'Default',newToday:[0,0],revToday:[0,0],timeToday:[0,0],usn:0};
const DECK={collapsed:false,conf:1,desc:'',dyn:0,extendNew:0,extendRev:50,id:DECK_ID,lrnToday:[163,2],mod:1425278051,name:DECK_NAME,newToday:[163,2],revToday:[163,0],timeToday:[163,23598],usn:-1};
const DCONF={'1':{autoplay:true,id:1,lapse:{delays:[10],leechAction:0,leechFails:8,minInt:1,mult:0},maxTaken:60,mod:0,name:'Default',new:{bury:true,delays:[1,10],initialFactor:2500,ints:[1,4,7],order:1,perDay:20,separate:true},replayq:true,rev:{bury:true,ease4:1.3,fuzz:0.05,ivlFct:1,maxIvl:36500,minSpace:1,perDay:100},timer:0,usn:0}};
const LATEX_PRE='\\documentclass[12pt]{article}\n\\special{papersize=3in,5in}\n\\usepackage[utf8]{inputenc}\n\\usepackage{amssymb,amsmath}\n\\pagestyle{empty}\n\\setlength{\\parindent}{0in}\n\\begin{document}\n';

function cleanTags(tags,extra){
  const out=[],seen=new Set();
  for(const raw of [...(tags||[]),...extra]){
    if(typeof raw!=='string')continue;
    const tag=raw.trim().replace(/[\s,]+/g,'_').replace(/[#^]/g,'').slice(0,40);
    if(tag&&!seen.has(tag)){seen.add(tag);out.push(tag);}
  }
  return out.slice(0,12);
}
function cleanHtml(value,limit){
  if(typeof value!=='string')return '';
  const text=value.trim();
  return text.length<=limit?text:text.slice(0,limit)+'\n<p>…</p>';
}
function modelJson(timestamp){
  return {
    css:CSS,did:DECK_ID,
    flds:[
      {name:'Front',ord:0,font:'Liberation Sans',media:[],rtl:false,size:20,sticky:false},
      {name:'Back',ord:1,font:'Liberation Sans',media:[],rtl:false,size:20,sticky:false}
    ],
    id:String(MODEL_ID),latexPost:'\\end{document}',latexPre:LATEX_PRE,latexsvg:false,
    mod:Math.floor(timestamp/1000),name:MODEL_NAME,req:[[0,'all',[0]]],sortf:0,tags:[],
    tmpls:[{name:'错题卡',qfmt:'{{Front}}',afmt:'{{FrontSide}}\n<hr id=answer>\n{{Back}}',ord:0,bafmt:'',bqfmt:'',bfont:'',bsize:0,did:null}],
    type:0,usn:-1,vers:[]
  };
}
let libraryPromise=null;
function loadScript(src){
  return new Promise((resolve,reject)=>{
    const s=document.createElement('script');
    s.src=src;s.async=true;
    s.onload=()=>{s.remove();resolve();};
    s.onerror=()=>{s.remove();reject(new Error('无法加载本地导出组件：'+src));};
    document.head.appendChild(s);
  });
}
async function loadLibraries(override){
  if(override&&override.SQL&&override.fflate)return override;
  if(libraryPromise)return libraryPromise;
  libraryPromise=(async()=>{
    if(!globalThis.fflate)await loadScript('/vendor/fflate.js');
    if(!globalThis.initSqlJs)await loadScript('/vendor/sql-wasm.js');
    if(!globalThis.fflate||!globalThis.initSqlJs)throw new Error('本地导出组件不可用');
    const SQL=await globalThis.initSqlJs({locateFile:()=>'/vendor/sql-wasm.wasm'});
    return {fflate:globalThis.fflate,SQL};
  })();
  try{return await libraryPromise;}catch(e){libraryPromise=null;throw e;}
}

let lastExportSecond=-1;
async function exportTime(){
  // Anki 按秒比较笔记修改时间，同一页面连续导出须跨过秒边界。
  while(Math.floor(Date.now()/1000)===lastExportSecond){
    await new Promise(resolve=>setTimeout(resolve,1000-Date.now()%1000));
  }
  const now=Date.now();
  lastExportSecond=Math.floor(now/1000);
  return now;
}
export async function buildApkg(problems,options={}){
  if(problems?.length>MAX_CARDS)throw new Error('已选择 '+problems.length+' 道题，单包最多 10000 道，请分批导出。未生成不完整卡包。');
  const timestamp=Number.isFinite(options.timestamp)?options.timestamp:await exportTime();
  const {fflate,SQL}=await loadLibraries(options.libraries);
  const db=new SQL.Database();
  db.exec(SCHEMA);
  db.run(`INSERT INTO col VALUES(1,1411124400,1425279151694,1425279151690,11,0,0,0,?,?,?,?,?)`,[
    COL_CONF,'{}',JSON.stringify({'1':DEFAULT_DECK}),JSON.stringify(DCONF),'{}'
  ]);
  const valid=[];
  let skipped=0;
  for(const item of problems||[]){
    if(!item||typeof item!=='object'){skipped++;continue;}
    const front=cleanHtml(item.front,200000),back=cleanHtml(item.back,300000);
    if(!front||!back){skipped++;continue;}
    const key=Array.from(String(item.id||item.title||front)).slice(0,200).join('');
    let group=Math.max(0,...Array.from(front.matchAll(/\{\{c([1-9]\d{0,2})::/g),m=>Number(m[1])));
    const text=front.replace(/<pre\b[^>]*>[\s\S]*?<\/pre>|<code\b[^>]*>[\s\S]*?<\/code>|==([^=\n]+)==/g,(full,v)=>v?'{{c'+(++group)+'::'+v+'}}':full);
    const ords=[...new Set(Array.from(text.matchAll(/\{\{c([1-9]\d{0,2})::[^{}]+?\}\}/g),m=>Number(m[1])-1))];
    valid.push({front:text,ords,back,key,custom:item.custom===true,tags:cleanTags(item.tags,['学习打卡','算法错题'])});

  }
  if(!valid.length){db.close();throw new Error('没有可用的错题卡片');}
  const models={[String(MODEL_ID)]:modelJson(timestamp)};
  if(valid.some(x=>x.ords.length)){
    const cloze=modelJson(timestamp);
    Object.assign(cloze,{id:String(CLOZE_MODEL_ID),type:1,name:'学习打卡挖空'});
    Object.assign(cloze.tmpls[0],{name:'挖空',qfmt:'{{cloze:Front}}',afmt:'{{cloze:Front}}<hr id=answer>{{Back}}'});
    models[CLOZE_MODEL_ID]=cloze;
  }
  const decks={'1':DEFAULT_DECK,[String(DECK_ID)]:DECK};
  if(valid.some(x=>x.custom))decks['1748202603']={...DECK,id:1748202603,name:'学习打卡::各科错题'};
  db.run('UPDATE col SET models=?,decks=?',[JSON.stringify(models),JSON.stringify(decks)]);
  let seq=Math.floor(timestamp/1000)*1000;
  const mod=Math.floor(timestamp/1000);
  for(let i=0;i<valid.length;i++){
    const item=valid[i];
    const guid=await guidFor(item.custom?'study-tracker-custom':'study-tracker-wrong',item.key);
    const noteId=seq++;
    const tags=' '+item.tags.join(' ')+' ';
    const flds=item.front+'\x1f'+item.back;
    const sfld=item.front.replace(/<[^>]*>/g,'').slice(0,200);
    db.run('INSERT INTO notes VALUES(?,?,?,?,?,?,?,?,?,?,?)',[noteId,guid,item.ords.length?CLOZE_MODEL_ID:MODEL_ID,mod,-1,tags,flds,sfld,0,0,'']);
    for(const ord of item.ords.length?item.ords:[0])db.run('INSERT INTO cards VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',[seq++,noteId,item.custom?1748202603:DECK_ID,ord,mod,-1,0,0,0,0,0,0,0,0,0,0,0,'']);
    if(options.onProgress&&(i%20===19||i===valid.length-1))options.onProgress({done:i+1,total:valid.length});
    if(options.shouldCancel&&options.shouldCancel()){db.close();const e=new Error('已取消导出');e.cancelled=true;throw e;}
    if(i%10===9)await new Promise(r=>setTimeout(r,0));
  }
  const bytes=db.export();db.close();
  const zip=fflate.zipSync({'collection.anki2':bytes,'media':fflate.strToU8('{}')},{level:6});
  return {bytes:zip, count:valid.length, skipped, size:zip.length};
}
