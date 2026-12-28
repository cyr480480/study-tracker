import {countMistakes} from './read-browser-state.mjs';
// V13–V18 界面级验收：导航分组、半屏课程卡、计划/错题/分析/年度/设置页面、APKG 直接下载、
// 完整 ZIP 备份与恢复、全站搜索、Anki 未归属历史与手机布局。仅在本地内存数据库运行。
import {chromium} from 'playwright-core';
import {createServer} from 'node:http';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as fflate from 'fflate';
import worker from '../dist/server/index.js';
import {fixture} from './db.mjs';

const env=fixture(),errors=[];
const server=createServer(async(req,res)=>{
  const body=[];for await(const part of req)body.push(part);
  const request=new Request(origin+req.url,{method:req.method,headers:{...req.headers,'oai-authenticated-user-id':'test-account'},body:body.length?Buffer.concat(body):undefined});
  const out=await worker.fetch(request,env);
  res.writeHead(out.status,Object.fromEntries(out.headers));
  res.end(Buffer.from(await out.arrayBuffer()));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const realFetch=globalThis.fetch;

const chrome=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(fs.existsSync);
assert.ok(chrome,'未找到本机 Chrome 或 Edge');
const browser=await chromium.launch({executablePath:chrome,headless:true});
const _be32=(u,o)=>new DataView(u.buffer,u.byteOffset,u.byteLength).getUint32(o);
const shotsDir=path.resolve('tests/screenshots');fs.mkdirSync(shotsDir,{recursive:true});
const _workDir=fs.mkdtempSync(path.join(os.tmpdir(),'study-v18-e2e-'));
const passed=[];
function _check(name,ok,detail){if(!ok){console.log('FAIL '+name+(detail!==undefined?' → '+detail:''));throw new Error(name);}passed.push(name);console.log('PASS '+name);}
const bjDay=ms=>new Date(ms+28800000).toISOString().slice(0,10);
const today=bjDay(Date.now());
const yesterday=bjDay(Date.now()-86400000);
const seedState={
  schema:2,createdAt:Date.now()-86400000*10,
  settings:{dailyGoal:3,targetDate:'2027-01-10',studyPlan:{examDate:'2027-01-10',weekdayMinutes:120,weekendMinutes:220,dailyMin:30,dailyMax:480,focusMinutes:25,weights:{math:35,english:20,politics:10,'408':20,java:10,algo:5,anki:0,reading:0},targets:{math:0,english:0,politics:0,'408':0,java:0,algo:0,anki:0,reading:0}}},
  courses:[
    {id:'c1',title:'超长课程标题：Java 并发与分布式系统完整体系（2027 强化版）',platform:'bilibili',url:'https://www.bilibili.com/video/BV1test',note:'每晚学习 1 小时，周末复盘，注意线程池参数与锁优化',color:'#4f8ff7',createdAt:Date.now()-86400000*5,episodes:[
      {id:'e1',title:'第01讲 线程基础与并发模型',done:true,doneAt:yesterday,note:'线程状态、上下文切换'},
      {id:'e2',title:'第02讲 synchronized 与锁升级',done:false},
      {id:'e3',title:'第03讲 AQS 与 ReentrantLock',done:false}
    ]},
    {id:'c2',title:'考研数学强化',platform:'bilibili',url:'',note:'',examSubject:'math',color:'#f0a11f',createdAt:Date.now()-86400000*3,episodes:[{id:'e4',title:'极限与连续',done:false}]}
  ],
  days:{
    [yesterday]:{minutes:60,note:'昨天学了并发',episodes:[{id:'e1',title:'第01讲 线程基础与并发模型',course:'超长课程标题：Java 并发与分布式系统完整体系（2027 强化版）',t:yesterday}],problems:['p1'],focusSessions:[{id:'f1',minutes:30,start:Date.parse(yesterday+'T12:00:00+08:00'),end:Date.parse(yesterday+'T12:30:00+08:00')}]},
    [today]:{minutes:45,note:'今天继续刷题',episodes:[],problems:[],focusSessions:[{id:'f2',minutes:20,start:Date.parse(today+'T09:00:00+08:00'),end:Date.parse(today+'T09:20:00+08:00')}]}
  },
  resources:[{id:'r1',title:'并发编程资料',url:'https://example.com/a',cat:'doc',note:'线程池与锁',createdAt:Date.now()}],
  tasks:[{id:'t1',title:'整理线程池笔记',subject:'java',date:today,done:false},{id:'t2',title:'复盘极限错题',subject:'math',date:yesterday,done:false}],
  examLogs:[{id:'l1',subject:'math',kind:'错题',title:'极限计算',date:today,minutes:30,topic:'极限'}],
  mistakes:[{id:'m-x1',title:'自定义错题：死锁条件',subject:'java',chapter:'并发',topic:'死锁',difficulty:'medium',source:'自测',url:'',tags:['并发'],reasons:['概念不清'],statement:'死锁的四个必要条件是什么？',answer:'互斥、请求并保持、不可剥夺、循环等待',myAnswer:'只写了互斥',analysis:'四个条件需同时成立。',note:'结合银行家算法复习',mastery:'learning',favorite:true,createdAt:Date.now()-1000,updatedAt:Date.now()-1000,history:[]}],
  algo:{problems:[
    {id:'p1',title:'反转链表',platform:'leetcode',difficulty:'easy',url:'https://leetcode.cn/problems/reverse-linked-list/',status:'review',tags:['链表','双指针'],note:'注意保存后继',attempts:1,firstDone:yesterday,lastAt:today,createdAt:Date.now()-2000,statement:'反转单链表',analysis:'双指针迭代',training:[{id:'t1',date:today,minutes:12,result:'看提示',reason:'遗漏保存后继节点',code:'return pre;'}],practiceNotes:[{round:1,date:today,note:'先存后继再断链'}],syncAttempts:[]},
    {id:'p2',title:'有效括号',platform:'leetcode',difficulty:'medium',url:'',status:'mastered',tags:['栈'],note:'',attempts:2,firstDone:yesterday,lastAt:yesterday,createdAt:Date.now()-3000,statement:'有效括号',analysis:'用栈',training:[{id:'t2',date:yesterday,minutes:15,result:'独立完成',reason:'',code:''}],practiceNotes:[],syncAttempts:[]}
  ],history:[]}
};
seedState.mistakes=Array.from({length:7000},(_,i)=>({id:'audit-'+i,title:'模拟题'+i,subject:'java',statement:'匿名样本'+i,createdAt:1700000000000}))
const seed=await realFetch(origin+'/api/study',{method:'PUT',headers:{'Content-Type':'application/json','X-Study-Account':'test-account'},body:JSON.stringify({revision:0,state:seedState})});
assert.equal(seed.status,200,'种子数据写入失败 '+(await seed.text()));
// 健康日报与 Anki 快照（含「未归属牌组」历史与空牌组）。
env.sql.prepare('INSERT INTO health_days VALUES(?,?,?,?)').run('test-account',today,Date.now(),JSON.stringify({sleep:25200,score:82,steps:6200,rhr:56,hrv:48}));
env.sql.prepare('INSERT INTO health_days VALUES(?,?,?,?)').run('test-account',yesterday,Date.now(),JSON.stringify({sleep:23400,score:78,steps:5400}));
const ankiSnapshot={collected:Date.now(),decks:[
  {path:['Java','集合'],counts:[12,2,8,0,1,0],days:[[today,2,18000,1,0,1,0],[yesterday,1,9000,0,1,0,0]]},
  {path:['未归属牌组'],counts:[0,0,0,0,0,0],days:[[today,0,15000,0,1,0,0],[yesterday,0,30000,1,0,1,0]]},
  {path:['新概念英语'],counts:[0,0,0,0,0,0],days:[]}
]};
env.sql.prepare('INSERT INTO anki_stats VALUES(?,?,?)').run('test-account',ankiSnapshot.collected,JSON.stringify(ankiSnapshot));

async function makePage(options={}){
  const context=await browser.newContext({viewport:{width:1366,height:900},acceptDownloads:true,...options});
  const page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.stack||String(e)));
  page.on('console',m=>{if(m.type()!=='error')return;const t=m.text();if(!/favicon|ERR_NAME_NOT_RESOLVED|ERR_INTERNET|Failed to load resource|ERR_FAILED/.test(t))errors.push(t);});
  return {context,page};
}
const _visible=(page,sel)=>page.waitForSelector(sel,{state:'visible'});
async function _go(page,route){await page.evaluate(r=>{location.hash=r;},route);await page.waitForFunction(r=>document.querySelector('.view.on')?.id==='view-'+r.split('?')[0],route.split('?')[0]);}
const _shot=(page,name)=>page.screenshot({path:path.join(shotsDir,name)});

try{ const {page}=await makePage()
page.setDefaultTimeout(12000)
page.on('response',async r=>{if(r.url().includes('/backup/')&&r.request().method()==='POST'){let j=await r.json();console.log(r.url().split('/').pop(),r.status(),j.error||'ok')}})
await page.goto(origin+'/#/settings')
await page.waitForTimeout(1800)
const count=()=>page.evaluate(countMistakes)
console.log('local loaded',await count())
const dl=page.waitForEvent('download')
await page.click('#fullBackupBtn')
const zipPath=path.resolve('../audit.zip')
await (await dl).saveAs(zipPath)
const entries=fflate.unzipSync(fs.readFileSync(zipPath))
console.log('zip',fs.statSync(zipPath).size,JSON.parse(new TextDecoder().decode(entries['mistakes/mistakes.json'])).items.length)
await page.click('#modalFoot [data-act="close-modal"]')
const src=(await (await realFetch(origin+'/api/backup',{headers:{'X-Study-Account':'test-account'}})).json()).modules.study
const cleared=await realFetch(origin+'/api/study',{method:'PUT',headers:{'Content-Type':'application/json','X-Study-Account':'test-account'},body:JSON.stringify({revision:src.revision,state:{...src.state,mistakes:[]}})})
console.log('clear simulated mistakes',cleared.status)
await page.close()
const p=(await makePage()).page
p.setDefaultTimeout(12000)
await p.goto(origin+'/#/settings')
await wait(1300)
const local=()=>p.evaluate(countMistakes)
console.log('new context',await local())
p.on('response',async r=>{if(r.url().includes('/backup/')&&r.request().method()==='POST'){let j=await r.json(); console.log(r.url().split('/').pop(),r.status(),j.error||'ok')}})
await p.click('#backupRestoreBtn')
await p.setInputFiles('#fullRestoreFile',zipPath)
await p.waitForSelector('#restoreConfirm')
await wait(600)
await p.evaluate(()=>{for(let e of document.querySelectorAll('[data-restore-module]')) e.checked=false})
await p.check('[data-restore-module="mistakes"]')
await wait(500)
await p.check('#restoreOverwrite')
await p.check('#restoreOverwriteAck')
let firstParts=0,paused=false;
await p.route('**/api/backup/parts?*',async route=>{
  const req=route.request(),part=new URL(req.url()).searchParams.get('part');
  if(req.method()==='PUT'&&part==='0')firstParts++;
  if(req.method()==='PUT'&&part==='1'&&!paused){
    paused=true;
    await p.getByRole('button',{name:'暂停上传'}).click();
    await route.abort().catch(()=>{});
    return;
  }
  await route.continue();
});
const second=p.waitForRequest(req=>req.method()==='PUT'&&req.url().includes('/api/backup/parts?')&&new URL(req.url()).searchParams.get('part')==='1');
await p.click('#restoreConfirm');
await second;
await p.waitForSelector('#restoreConfirm:enabled',{timeout:12000});
assert.ok(paused);
const completed=p.waitForResponse(r=>r.url().includes('/api/backup/restore?upload='));
await p.click('#restoreConfirm');
assert.equal((await completed).status(),200);
assert.equal(firstParts,1);
console.log('暂停后重试没有重复上传第一块');
await wait(1500)
const remote=(await (await realFetch(origin+'/api/backup',{headers:{'X-Study-Account':'test-account'}})).json()).modules.study
console.log('after restore local',await local(),'cloud',remote.state.mistakes.length,'unique',new Set(remote.state.mistakes.map(x=>x.id)).size)
await wait(16000)
console.log('after sync local',await local()); assert.equal(await local(),7000);assert.equal(new Set(remote.state.mistakes.map(x=>x.id)).size,7000)
}finally{await browser.close();server.close()}
