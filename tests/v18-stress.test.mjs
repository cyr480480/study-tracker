import test from 'node:test';
import assert from 'node:assert/strict';
import {buildSearchIndex,searchIndex,highlightHtml} from '../web/js/core/search/index.js';
import {parseAnkiSnapshot,conservation} from '../web/js/core/anki-model.js';
import {rangeStats} from '../web/js/core/study-time.js';
import {buildBackupFiles} from '../web/js/core/backup/full.js';

test('V18 大数据：1200 个 Anki 牌组解析与守恒、5000 条搜索索引、400 天时间统计与大型备份打包',()=>{
  // 1200 个牌组 × 每牌组多天记录（末 3 个为未归属历史）
  const decks=[];
  for(let i=0;i<1197;i++){
    decks.push({path:['大类'+(i%20),'牌组'+i],counts:[i%5,1,2,0,0,0],days:[
      ['2026-12-20',1,1000+(i%7),0,1,0,0],
      ['2026-12-25',2,2000,1,0,1,1]
    ]});
  }
  for(let i=0;i<3;i++)decks.push({path:['未归属牌组'],counts:[0,0,0,0,0,0],days:[['2026-12-25',0,5000+i,1,0,0,0]]});
  const snapshot={collected:Date.now(),decks};
  const t0=performance.now();
  const parsed=parseAnkiSnapshot(snapshot);const c=conservation(snapshot);
  const ankiMs=performance.now()-t0;
  assert.equal(parsed.decks.length,1197);assert.equal(parsed.unassigned.found,true);
  assert.equal(parsed.unassigned.answers,3);assert.equal(parsed.unassigned.time,15003);
  assert.equal(c.answersOk,true);assert.equal(c.timeOk,true);assert.equal(c.cardsOk,true);
  assert.ok(ankiMs<3000,'Anki 大数据耗时应可接受：'+ankiMs);

  // 5000 条文档的中文 n-gram 搜索索引
  const docs=[];
  for(let i=0;i<5000;i++)docs.push({type:i%3===0?'课程':'笔记',title:'数据结构与算法第'+i+'讲',body:'第'+i+'讲 讲解链表、哈希表、动态规划与并查集 关键编号 KEY'+(i*7),select(){}});
  const s0=performance.now();
  const idx=buildSearchIndex(docs);
  const hit=searchIndex(idx,'动态规划 链表 第42讲',{limit:50});
  const searchMs=performance.now()-s0;
  assert.equal(idx.docs.length,5000);
  assert.ok(hit.total>=1);assert.ok(hit.groups.some(g=>g.items.some(x=>x.title.includes('第42讲'))));
  assert.ok(searchMs<2000,'搜索索引耗时应可接受：'+searchMs);
  assert.match(highlightHtml('<img src=x>动态规划','动态规划'),/&lt;img|<mark>动态规划<\/mark>/);

  // 400 天学习记录与去重事件
  const days={};
  for(let i=0;i<400;i++){
    const d=new Date(Date.UTC(2025,10,1+i)).toISOString().slice(0,10);
    days[d]={minutes:60,episodes:[],problems:[],note:'第'+i+'天',focusSessions:[{id:'f'+i,minutes:40,start:Date.UTC(2025,10,1+i,1,0)+i*1000,end:Date.UTC(2025,10,1+i,1,40)+i*1000}]};
  }
  const state={schema:2,settings:{dailyGoal:3},courses:[],days,resources:[],examLogs:[],tasks:[],mistakes:[],algo:{problems:[],history:[]}};
  const time=rangeStats(state,'2025-11-01','2026-12-31');
  assert.equal(time.days,400);assert.equal(time.minutes,24000);assert.equal(time.focusMinutes,16000);assert.equal(time.manualMinutes,8000);
  assert.equal(time.events.length,800);

  // 大型备份纯数据打包
  const big={...state,algo:{problems:Array.from({length:2000},(_,i)=>({id:'p'+i,title:'题目'+i,tags:['链表','动态规划'],fsrs:{card:{due:'2026-12-31'}}})),history:[]}};
  const files=buildBackupFiles(big,{modules:{study:{revision:1,state:big},history:Array.from({length:30},(_,i)=>({revision:i+1,state:{schema:2,courses:[]}})),health:Array.from({length:90},(_,i)=>({day:'2026-01-01',collected:i,metrics:{steps:1000}})),anki:null,weread:{connected:false}}},Date.UTC(2026,11,26));
  assert.ok(files['study/records.json'].length>300000);
  assert.equal(JSON.parse(files['review/fsrs.json']).problems.length,2000);
  assert.equal(JSON.parse(files['study/history.json']).length,30);
});
