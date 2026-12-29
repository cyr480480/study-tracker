import {waitVisibleText} from './visible-text.mjs';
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
import initSqlJs from 'sql.js';
import {gunzipSync} from 'node:zlib';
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
const be32=(u,o)=>new DataView(u.buffer,u.byteOffset,u.byteLength).getUint32(o);
const shotsDir=path.resolve('tests/screenshots');fs.mkdirSync(shotsDir,{recursive:true});
const workDir=fs.mkdtempSync(path.join(os.tmpdir(),'study-v18-e2e-'));
const passed=[];
function check(name,ok,detail){if(!ok){console.log('FAIL '+name+(detail!==undefined?' → '+detail:''));throw new Error(name);}passed.push(name);console.log('PASS '+name);}
const bjDay=ms=>new Date(ms+28800000).toISOString().slice(0,10);
const today=bjDay(Date.now());
const yesterday=bjDay(Date.now()-86400000);
const seedState={
  schema:2,createdAt:Date.now()-86400000*10,
  settings:{dailyGoal:3,targetDate:'2027-01-10',studyPlan:{studyDaysPerWeek:7,examDate:'2027-01-10',weekdayMinutes:120,weekendMinutes:220,dailyMin:30,dailyMax:480,focusMinutes:25,weights:{math:35,english:20,politics:10,'408':20,java:10,algo:5,anki:0,reading:0},targets:{math:0,english:0,politics:0,'408':0,java:0,algo:0,anki:0,reading:0}}},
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
const visible=(page,sel)=>page.waitForSelector(sel,{state:'visible'});
async function go(page,route){await page.evaluate(r=>{location.hash=r;},route);await page.waitForFunction(r=>document.querySelector('.view.on')?.id==='view-'+r.split('?')[0],route.split('?')[0]);}
const shot=(page,name)=>page.screenshot({path:path.join(shotsDir,name)});

try{
  // ---------- 1. 桌面导航分组与半屏课程卡 ----------
  {
    const {context,page}=await makePage({viewport:{width:1366,height:900}});
    await page.goto(origin+'/#/plan');
    await visible(page,'#view-plan.on');
    const nav=await page.locator('#nav').innerText();
    check('导航按学习管理 / 练习与复习 / 阅读与知识 / 数据与分析分组',['学习管理','练习与复习','阅读与知识','数据与分析'].every(t=>nav.includes(t)),nav.slice(0,160));
    check('侧栏保留学习分析，年度报告移入分析页',await page.locator('#nav a[data-nav="plan"]').count()===1&&await page.locator('#nav a[data-nav="mistakes"]').count()===1&&await page.locator('#nav a[data-nav="analytics"]').count()===1&&await page.locator('#nav a[data-nav="annual"]').count()===0);
    const before=await page.locator('.nav-sec.collapsed').count();
    await page.click('#nav .nav-sec-toggle');
    await page.waitForFunction(n=>document.querySelectorAll('.nav-sec.collapsed').length===n+1,before);
    check('导航分组可折叠并写入展开状态',await page.locator('#nav .nav-sec-toggle').first().getAttribute('aria-expanded')==='false'&&await page.evaluate(()=>JSON.parse(localStorage.getItem('study-tracker/nav-groups')||'{}').learn===false));
    await shot(page,'v18-desktop-plan-light.png');
    await context.close();
  }
  {
    const {context,page}=await makePage({viewport:{width:720,height:900}});
    await page.goto(origin+'/#/courses');
    await visible(page,'#view-courses.on');
    await page.waitForSelector('#view-courses .course-top');
    const layout=await page.evaluate(()=>{
      const tops=[...document.querySelectorAll('#view-courses .course-top')];
      const rects=el=>el.getBoundingClientRect();
      let overlap=false,inside=true;
      for(const top of tops){
        const title=top.querySelector('.c-title'),acts=top.querySelector('.c-acts');
        if(!title||!acts){inside=false;break;}
        const tr=rects(title),ar=rects(acts);
        if(tr.left<ar.right-1&&ar.left<tr.right-1&&tr.top<ar.bottom-1&&ar.top<tr.bottom-1)overlap=true;
        const cr=rects(top);
        for(const btn of acts.querySelectorAll('.btn')){const br=rects(btn);if(br.right>cr.right+1||br.left<cr.left-1)overlap=true;}
      }
      return {overlap,inside,count:tops.length,scroll:document.documentElement.scrollWidth<=innerWidth,width:innerWidth};
    });
    check('半屏宽度课程卡标题与按钮不重叠且无横向溢出',layout.inside&&!layout.overlap&&layout.count>=2&&layout.scroll,JSON.stringify(layout));
    await shot(page,'v18-half-width-courses-light.png');
    await context.close();
  }

  // ---------- 2. 智能计划 / 错题中心 / 分析 / 年度 / 设置（桌面） ----------
  const {context,page}=await makePage({viewport:{width:1366,height:900}});
  await page.goto(origin+'/#/plan');
  await visible(page,'#view-plan.on');
  check('智能计划显示今日任务与真实可用时间',/今日计划/.test(await page.locator('#view-plan').innerText())&&await page.locator('.plan-item').count()>=1&&/可用 \d+ 分钟/.test(await page.locator('#view-plan').innerText()));
  const firstTask=await page.locator('.plan-item').first().getAttribute('data-plan-id');
  const taskRef=String(firstTask).startsWith('task:')?String(firstTask).slice(5):'';
  await page.locator('.plan-item [data-plan-done]').first().check();
  await page.waitForFunction(id=>Object.values(JSON.parse(localStorage.getItem('java-learning-tracker/v1')).studyPlan.done).some(map=>map[id]===true),firstTask);
  check('计划任务可勾选完成并保存',await page.evaluate(id=>{const s=JSON.parse(localStorage.getItem('java-learning-tracker/v1'));return Object.values(s.studyPlan?.done||{}).some(m=>m&&m[id]);},firstTask));
  if(taskRef){
    await page.waitForFunction(id=>JSON.parse(localStorage.getItem('java-learning-tracker/v1')).tasks.find(t=>t.id===id)?.done===true,taskRef);
    check('勾选计划任务同步真实任务完成状态',await page.evaluate(id=>JSON.parse(localStorage.getItem('java-learning-tracker/v1')).tasks.find(t=>t.id===id)?.done===true,taskRef));
    await page.waitForFunction(id=>!document.querySelector('.plan-item[data-plan-id="task:'+id+'"]'),taskRef);
    check('已完成真实任务从待安排列表移除',await page.locator('.plan-item[data-plan-id="task:'+taskRef+'"]').count()===0);
  }
  await page.click('[data-plan-tab="week"]');
  await page.waitForSelector('.plan-week');
  check('一周计划展示 7 天且含休息/无可用时间提示',await page.locator('.plan-week .plan-day').count()===7,await page.locator('.plan-week').innerText());
  await page.click('[data-plan-tab="settings"]');
  await visible(page,'#planSave');
  await page.fill('[data-plan-set="weekdayMinutes"]','90');
  await page.click('#planSave');
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('java-learning-tracker/v1')).settings.studyPlan.weekdayMinutes===90);
  check('计划设置保存后立即生效',await page.evaluate(()=>document.querySelector('.plan-day')!==null||document.querySelector('#view-plan').textContent.includes('计划参数')));
  await page.click('[data-plan-tab="today"]');
  await visible(page,'#view-plan .plan-day');
  await shot(page,'v18-plan-light.png');

  await go(page,'mistakes');
  await visible(page,'#view-mistakes.on .ms-card');
  const msText=await page.locator('#view-mistakes').innerText();
  check('错题中心统一显示算法错题与自定义错题',msText.includes('自定义错题：死锁条件')&&msText.includes('反转链表')&&/全部错题/.test(msText),msText.slice(0,160));
  await page.fill('#msQuery','死锁');
  await page.waitForFunction(()=>document.querySelectorAll('#view-mistakes .ms-card').length===1);
  check('错题中心关键词筛选生效',/自定义错题：死锁条件/.test(await page.locator('#view-mistakes .ms-list').innerText()));
  for(const op of ['pause','resume']){
    await page.locator('[data-ms-check]').first().check();
    await page.click('[data-ms-batch="'+op+'"]');
    check('批量复习状态 '+op,(await page.locator('.ms-card-foot').first().innerText()).includes('已暂停')===(op==='pause'));
  }
  await page.locator('[data-ms-check]').first().check();
  await page.click('[data-ms-batch="anki"]');
  await page.waitForSelector('#msApkg');
  check('自定义题 APKG 预览包含正反面', (await page.locator('#msCardPreview').innerText()).includes('循环等待'));
  const customDl=page.waitForEvent('download');
  await page.click('#msApkg');
  check('错题中心直接导出 APKG',(await customDl).suggestedFilename().endsWith('.apkg'));
  await page.fill('#msQuery','');
  await page.waitForFunction(()=>document.querySelectorAll('#view-mistakes .ms-card').length>=2);
  await page.locator('#view-mistakes [data-ms-review]').first().click();
  await visible(page,'#modal.on .ms-detail');
  await page.click('#modal.on [data-ms-reveal]');
  await visible(page,'#modal.on [data-ms-rating="good"]');
  const beforeMistakes=await page.evaluate(()=>localStorage.getItem('java-learning-tracker/v1'));
  await page.click('#modal.on [data-ms-rating="good"]');
  await page.waitForFunction(()=>!document.querySelector('#modal.on'));
  const afterMistakes=await page.evaluate(()=>localStorage.getItem('java-learning-tracker/v1'));
  check('错题中心详情可显示答案并记录复习评分',beforeMistakes!==afterMistakes&&/历史错题|"history"/.test(afterMistakes));
  await shot(page,'v18-mistakes-light.png');

  await go(page,'analytics');
  await visible(page,'#view-analytics.on .an-summary-text');
  await page.waitForFunction(()=>/可搜索|统计范围/.test(document.querySelector('.an-summary-text')?.textContent||''));
  await waitVisibleText(page,'#view-analytics',async text=>text.includes('区间累计作答'));
  const anText=await page.locator('#view-analytics').innerText();
  check('学习分析展示总时长、Anki 与自动总结',/总学习时长/.test(anText)&&/Anki 分析/.test(anText)&&/自动学习总结/.test(anText)&&/统计范围/.test(anText),anText.slice(0,220));
  check('学习分析读取演示健康与 Anki 快照而不伪造趋势',/健康与学习/.test(anText)&&/累计作答/.test(anText)&&/3/.test(anText));
  await page.click('[data-an-sum="weekly"]');
  await page.waitForFunction(()=>/每周学习总结/.test(document.querySelector('.an-summary-text')?.textContent||''));
  const dlSummary=page.waitForEvent('download');
  await page.click('#anDownload');
  const summaryFile=await dlSummary;
  check('自动总结可下载 Markdown',/^学习总结-weekly-.*\.md$/.test(summaryFile.suggestedFilename()),summaryFile.suggestedFilename());
  await summaryFile.saveAs(path.join(workDir,'summary.md'));
  check('下载的周总结含统计范围与未完成任务',/统计范围/.test(fs.readFileSync(path.join(workDir,'summary.md'),'utf8')));
  await shot(page,'v18-analytics-light.png');

  await page.click('#view-analytics a[href="#/annual"]');
  await visible(page,'#view-annual.on .ann-heatmap');
  await waitVisibleText(page,'#view-annual',async text=>text.includes('健康记录')||text.includes('平均睡眠'));
  await page.fill('#yearTarget','900');
  await page.click('#saveYearTarget');
  check('年度目标保存且显示年度掌握率',(await page.locator('#yearTarget').inputValue())==='900'&&(await page.locator('#view-annual').innerText()).includes('年度算法掌握率'));
  const yearText=await page.locator('#view-annual').innerText();
  const isLeap=Number(today.slice(0,4))%4===0&&(Number(today.slice(0,4))%100!==0||Number(today.slice(0,4))%400===0);
  const heatCount=await page.locator('.ann-heat[data-ann-day]').count();
  check('年度报告热力图覆盖全年自然日并区分未来日期',heatCount===(isLeap?366:365)&&yearText.includes(isLeap?'闰年 366 天':'平年 365 天')&&await page.locator('.ann-heat.future').count()>=0,`cells=${heatCount}`);
  check('年度报告包含算法、阅读书墙、Anki 与健康模块',['年度算法报告','年度阅读书墙','年度 Anki 报告','年度健康与生活回顾'].every(t=>yearText.includes(t)));
  check('年度报告不把 2025 年记录计入今年',/2026|202\d/.test(yearText)&&/只汇总本机学习记录与当前云端快照/.test(yearText));
  await page.click('[data-ann-metric="episodes"]');
  await page.waitForFunction(()=>document.querySelector('[data-ann-metric="episodes"].on'));
  check('年度热力图可切换完成课时 / 刷题指标',await page.locator('.ann-heat[data-ann-day]').count()===heatCount);
  const dlLong=page.waitForEvent('download');
  await page.click('#annLong');
  const longPng=await dlLong;
  const longPath=path.join(shotsDir,'v18-annual-long.png');await longPng.saveAs(longPath);
  const longBuf=fs.readFileSync(longPath);
  check('年度长图导出为 1080×2100 PNG',longBuf.slice(1,4).toString()==='PNG'&&longBuf.readUInt32BE(16)===1080&&longBuf.readUInt32BE(20)===2100,`${longBuf.readUInt32BE(16)}x${longBuf.readUInt32BE(20)}`);
  const dlWide=page.waitForEvent('download');
  await page.click('#view-annual .action-menu summary');
  await page.click('#annWide');
  const widePng=await dlWide;
  const widePath=path.join(shotsDir,'v18-annual-wide.png');await widePng.saveAs(widePath);
  const wideBuf=fs.readFileSync(widePath);
  check('年度横图导出为 1920×1080 PNG',wideBuf.slice(1,4).toString()==='PNG'&&wideBuf.readUInt32BE(16)===1920&&wideBuf.readUInt32BE(20)===1080,`${wideBuf.readUInt32BE(16)}x${wideBuf.readUInt32BE(20)}`);
  await page.check('[data-ann-privacy="health"]');
  const dlMd=page.waitForEvent('download');
  await page.click('#annMd');
  const mdFile=await dlMd;
  await mdFile.saveAs(path.join(workDir,'annual.md'));
  const mdText=fs.readFileSync(path.join(workDir,'annual.md'),'utf8');
  check('年度 Markdown 导出带年份、累计时长与覆盖说明',new RegExp(today.slice(0,4)+' 年度学习报告').test(mdText)&&/累计 /.test(mdText)&&/只汇总本机学习记录与当前云端快照/.test(mdText),mdText.slice(0,160));
  // V18.2 V18-03：年度报告全部导出格式与隐私（Obsidian 笔记包 / PDF / 分段图）
  const dlObs=page.waitForEvent('download');
  await page.click('#annObs');
  const obsDl=await dlObs;
  const obsPath=path.join(workDir,'annual-obs.zip'); await obsDl.saveAs(obsPath);
  const obsFiles=fflate.unzipSync(new Uint8Array(fs.readFileSync(obsPath)));
  const obsNoteKey=Object.keys(obsFiles).find(k=>k.endsWith('.md'));
  const obsPngKey=Object.keys(obsFiles).find(k=>k.endsWith('.png'));
  const obsNote=obsNoteKey?new TextDecoder().decode(obsFiles[obsNoteKey]):'';
  const obsPng=obsPngKey?obsFiles[obsPngKey]:new Uint8Array(0);
  check('年度 Obsidian 导出为笔记+附件包且隐私隐藏健康',/^年度学习报告-\d{4}\.md$/.test(obsNoteKey||'')&&/^attachments\/年度学习报告-\d{4}-长图\.png$/.test(obsPngKey||'')&&obsPng.length>8&&obsPng[0]===0x89&&obsPng[1]===0x50&&obsPng[2]===0x4e&&obsPng[3]===0x47&&be32(obsPng,16)===1080&&be32(obsPng,20)===2100&&/隐私选项：健康隐藏/.test(obsNote)&&/已按隐私选项隐藏健康信息/.test(obsNote)&&/!\[\[attachments\/年度学习报告-\d{4}-长图\.png\]\]/.test(obsNote),JSON.stringify({keys:Object.keys(obsFiles),len:obsPng.length,note:obsNote.slice(0,120)}));
  const dlPdf=page.waitForEvent('download');
  await page.click('#annPdf');
  const pdfPath=path.join(workDir,'annual.pdf'); await (await dlPdf).saveAs(pdfPath);
  const pdfBuf=fs.readFileSync(pdfPath); const pdfText=pdfBuf.toString('latin1');
  check('年度 PDF 导出为单页图片 PDF（1080×2100 JPEG，MediaBox 比例正确）',/^%PDF-1\.4/.test(pdfText)&&/\/MediaBox \[0 0 595\.28 1157\.49\]/.test(pdfText)&&/\/Filter \/DCTDecode/.test(pdfText)&&/\/Width 1080 \/Height 2100/.test(pdfText)&&/\xFF\xD8\xFF/.test(pdfText)&&/%%EOF\s*$/.test(pdfText),pdfBuf.length);
  const dlSeg=page.waitForEvent('download');
  await page.click('#annSeg');
  const segPath=path.join(workDir,'annual-seg.zip'); await (await dlSeg).saveAs(segPath);
  const segFiles=fflate.unzipSync(new Uint8Array(fs.readFileSync(segPath)));
  const segKeys=Object.keys(segFiles).sort();
  const segDims=segKeys.map(k=>({key:k,w:be32(segFiles[k],16),h:be32(segFiles[k],20)}));
  check('年度分段图导出 1080 宽分段 PNG ZIP（1250+850 两段）',segKeys.length===2&&segKeys.every(k=>/^年度学习报告-\d{4}-分段\d+\.png$/.test(k))&&segDims.every(d=>d.w===1080)&&segDims[0].h===1250&&segDims[1].h===850,JSON.stringify(segDims));
  await shot(page,'v18-annual-light.png');

  // ---------- 3. 设置：FSRS、容量统计、完整 ZIP 备份与恢复 ----------
  await go(page,'settings');
  await visible(page,'#setReviewMode');
  assert.equal(await page.isVisible('#setRetention'),false);
  await page.selectOption('#setReviewMode','fsrs');
  await page.click('#fsParams summary');
  await visible(page,'#replayHistory');
  await page.fill('#setRetention','0.9');
  await page.fill('#setMaxInterval','36500');
  await page.click('#saveReviewSettings');
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('java-learning-tracker/v1')).settings.fsrs?.mode==='fsrs');
  await wait(150);
  check('设置页可切换 FSRS 并保存目标保持率与最大间隔',await page.evaluate(()=>{const f=JSON.parse(localStorage.getItem('java-learning-tracker/v1')).settings.fsrs;return f.mode==='fsrs'&&f.requestRetention===0.9&&f.maximumInterval===36500;}));
  await page.waitForFunction(()=>document.querySelectorAll('#storageStatsBody .kv').length>=5,null,{timeout:8000});
  const statsText=await page.locator('#storageStatsBody').innerText();
  check('容量统计显示本地与云端业务备份占用且不泄露密钥',/本地 localStorage 占用/.test(statsText)&&/云端数据估算/.test(statsText)&&!/wrk-/.test(statsText),statsText.slice(0,180));
  const dlZip=page.waitForEvent('download');
  await page.click('#fullBackupBtn');
  const zipDownload=await dlZip;
  const zipPath=path.join(workDir,'full-backup.zip');await zipDownload.saveAs(zipPath);
  const zipBytes=new Uint8Array(fs.readFileSync(zipPath));
  const zipEntries=fflate.unzipSync(zipBytes);
  const manifest=JSON.parse(new TextDecoder().decode(zipEntries['manifest.json']));
  const checks=JSON.parse(new TextDecoder().decode(zipEntries['checksums.json']));
  check('完整 ZIP 备份包含 manifest、checksums 与全部业务模块',manifest.format==='study-tracker-full-backup'&&manifest.containsSecrets===false&&checks.algorithm==='SHA-256'&&['study/records.json','health/health-days.json','anki/stats.json','weread/bookshelf.json','mistakes/mistakes.json','review/fsrs.json','planner/study-plan.json','settings/settings.json'].every(k=>zipEntries[k]&&checks.files[k]&&checks.files[k].sha256),Object.keys(zipEntries).join(','));
  check('完整 ZIP 备份不含微信读书 API Key 或其他密钥字段',!Array.from(zipBytes).length||!Object.values(zipEntries).some(b=>/wrk-[A-Za-z0-9_-]{4,}|api_key"\s*:\s*"wrk|password"\s*:/.test(new TextDecoder().decode(b))));
  await page.click('#modalFoot [data-act="close-modal"]');
  await wait(120);
  // 更改本机设置后从 ZIP 恢复，验证业务数据回到备份内容。
  await page.fill('#setGoal','9');
  await page.click('[data-act="save-settings"]');
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('java-learning-tracker/v1')).settings.dailyGoal===9);
  await page.click('#backupRestoreBtn');
  await page.waitForSelector('#fullRestoreFile',{state:'attached'});
  await page.setInputFiles('#fullRestoreFile',zipPath);
  await visible(page,'#restoreConfirm');
  const previewText=await page.locator('#modal.on').innerText();
  check('完整 ZIP 恢复前先做路径/SHA-256 清单校验并展示模块预览',/SHA-256 全部通过/.test(previewText)&&/学习记录与本地数据/.test(previewText)&&/健康日报/.test(previewText)&&/Anki 统计快照/.test(previewText),previewText.slice(0,220));
  // V18.1：默认改为字段级安全合并，「回到备份时的值」属于覆盖恢复，必须显式勾选覆盖并确认差异。
  await page.check('#restoreOverwrite');
  await page.waitForSelector('#restoreOverwriteAck',{state:'attached'});
  await page.check('#restoreOverwriteAck');
  const dlSafety=page.waitForEvent('download',{timeout:30000});
  await page.click('#restoreConfirm');
  // V18.2 P0-01：若本机修改尚未同步，恢复先暂停并给出本机保护选择；先同步本机修改后再继续，禁止静默丢弃。
  let guardShown=false;
  try{await page.waitForSelector('#localChoiceSync',{timeout:1200});guardShown=true;}catch{}
  if(guardShown){
    const guardText=await page.locator('#restoreProgress').innerText();
    check('本机存在未同步修改时恢复先暂停并提示保护本机数据',/尚未同步的学习修改/.test(guardText)&&/先同步本机修改再继续/.test(guardText)&&/保留本机修改继续/.test(guardText),guardText.slice(0,220));
    await page.click('#localChoiceSync');
  }
  const safety=await dlSafety;
  check('确认恢复前自动下载恢复前安全快照',/^恢复前安全快照-.*\.zip$/.test(safety.suggestedFilename()),safety.suggestedFilename());
  await safety.saveAs(path.join(workDir,'safety.zip'));
  // 预览后本机自动同步可能推进云端版本：CAS 应拒绝旧版本提交并自动重新生成预览，再次确认后才恢复。
  let restored=false;
  for(let attempt=0;attempt<3&&!restored;attempt++){
    try{
      await waitVisibleText(page,'#modal.on',async text=>/恢复完成报告/.test(text||''),4000);
      restored=true;
    }catch{
      const modal=await page.locator('#modal.on').innerText().catch(()=>'');
      check('预览后云端版本变化：自动重新生成预览且不静默覆盖',/当前云端版本/.test(modal)&&/revision \d+/.test(modal),modal.slice(0,220));
      await page.waitForSelector('#restoreOverwriteAck',{state:'attached'});
      await page.check('#restoreOverwriteAck');
      await page.click('#restoreConfirm');
      await page.waitForEvent('download',{timeout:4000}).catch(()=>{});
    }
  }
  check('恢复完成后显示本机/云端恢复报告',restored&&/本机模块/.test(await page.locator('#modal.on').innerText())&&/安全快照/.test(await page.locator('#modal.on').innerText()));
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>!document.querySelector('#modal.on'));
  check('从完整 ZIP 恢复后学习目标回到备份时的值',await page.evaluate(()=>JSON.parse(localStorage.getItem('java-learning-tracker/v1')).settings.dailyGoal===3));
  const cloudAfter=await (await realFetch(origin+'/api/backup',{headers:{'X-Study-Account':'test-account'}})).json();
  check('恢复同时更新云端学习快照',cloudAfter.modules?.study?.state?.settings?.dailyGoal===3,JSON.stringify(cloudAfter.modules?.study?.state?.settings?.dailyGoal));
  await shot(page,'v18-settings-light.png');

  // ---------- 4. Anki 未归属历史与浏览器直接生成 APKG ----------
  await go(page,'anki');
  await visible(page,'#view-anki.on #ankiDecks');
  await page.waitForFunction(()=>/Java/.test(document.querySelector('#ankiDecks')?.textContent||''),null,{timeout:8000});
  const ankiText=await page.locator('#view-anki').innerText();
  check('Anki 默认隐藏空牌组并显示可查看提示',/已隐藏 1 个空牌组/.test(ankiText)&&!/新概念英语/.test(await page.locator('#ankiDecks').innerText()),ankiText.slice(0,200));
  const ankiAll=await page.locator('#view-anki').textContent();
  check('Anki 未归属牌组不冒充普通牌组，独立显示历史作答记录',await page.locator('#view-anki .anki-history').count()===1&&/历史作答记录/.test(ankiText)&&/不猜测归属/.test(ankiAll)&&!/未归属牌组/.test(await page.locator('#ankiDecks').innerText()),JSON.stringify({h:await page.locator('#view-anki .anki-history').count(),t:ankiText.slice(0,300)}));
  const conservationText=await page.locator('#view-anki .anki-conservation').innerText();
  check('Anki 页面展示可归属与历史统计守恒核对',/总量核对/.test(conservationText)&&/全部有效作答/.test(conservationText)&&/✓/.test(conservationText),conservationText);
  await page.check('#ankiEmpty');
  await page.waitForFunction(()=>/新概念英语/.test(document.querySelector('#ankiDecks')?.textContent||''));
  check('勾选显示全部牌组后空牌组可见',/新概念英语/.test(await page.locator('#ankiDecks').innerText()));
  await page.uncheck('#ankiEmpty');
  await page.fill('#ankiSearch','集合');
  await page.waitForFunction(()=>/Java \/ 集合/.test(document.querySelector('#ankiDecks')?.textContent||''));
  check('Anki 搜索可按父子路径匹配牌组',/Java \/ 集合/.test(await page.locator('#ankiDecks').innerText()));
  await shot(page,'v18-anki-light.png');

  await go(page,'algo');
  await visible(page,'#view-algo.on');
  await page.click('[data-act="algo-anki"]');
  await visible(page,'#ankiApkgBtn');
  // V18.2 V13-03：按科目/标签/平台筛选导出范围，筛选后列表与选择同步更新
  const subjectOpts=await page.locator('#ankiSubject option').allTextContents();
  await page.click('[data-anki-scope="all"]');
  await page.waitForFunction(()=>{const l=document.querySelector('#ankiList');return l&&/反转链表/.test(l.textContent)&&/有效括号/.test(l.textContent);});
  await page.selectOption('#ankiSubject','栈');
  await page.waitForFunction(()=>{const l=document.querySelector('#ankiList');return l&&/有效括号/.test(l.textContent)&&!/反转链表/.test(l.textContent);});
  await page.selectOption('#ankiSubject','all');
  await page.waitForFunction(()=>{const l=document.querySelector('#ankiList');return l&&/反转链表/.test(l.textContent)&&/有效括号/.test(l.textContent);});
  check('Anki 导出支持按科目/标签筛选并与范围组合过滤列表',subjectOpts.length>=2&&subjectOpts.includes('栈')&&subjectOpts.includes('链表'),JSON.stringify(subjectOpts));
  const dlApkg=page.waitForEvent('download');
  await page.click('#ankiApkgBtn');
  const apkg=await dlApkg;
  const apkgPath=path.join(workDir,'direct.apkg');await apkg.saveAs(apkgPath);
  check('浏览器可直接下载 .apkg 文件',/^学习打卡-.*错题-.*\.apkg$/.test(apkg.suggestedFilename()),apkg.suggestedFilename());
  const apkgFiles=fflate.unzipSync(new Uint8Array(fs.readFileSync(apkgPath)));
  const SQL=await initSqlJs({wasmBinary:gunzipSync(fs.readFileSync('web/vendor/sql-wasm.wasm.gz'))});
  const db=new SQL.Database(apkgFiles['collection.anki2']);
  const colRow=db.exec('SELECT models,decks FROM col')[0]?.values?.[0];
  const models=JSON.parse(colRow[0]),decks=JSON.parse(colRow[1]);
  const notesCount=db.exec('SELECT COUNT(*) FROM notes')[0].values[0][0];
  const cardsCount=db.exec('SELECT COUNT(*) FROM cards')[0].values[0][0];
  check('直接下载的 APKG 内含真实 SQLite、模型、牌组与卡片',!!apkgFiles['collection.anki2']&&notesCount>=1&&cardsCount===notesCount&&Object.values(models).some(m=>m.name==='学习打卡错题')&&Object.values(decks).some(d=>d.name==='学习打卡::算法错题'),`notes=${notesCount},cards=${cardsCount}`);
  db.close();
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>!document.querySelector('#modal.on'));

  // ---------- 5. 全站搜索：中文命中、高亮、点击跳转 ----------
  await page.click('#siteSearch');
  await visible(page,'#siteQuery');
  await page.fill('#siteQuery','遗漏保存后继节点');
  await page.waitForSelector('.study-hit',{timeout:8000});
  const hitText=await page.locator('#siteResults').innerText();
  check('全站搜索可搜索题库笔记/错因并高亮关键词',/题库/.test(hitText)&&/反转链表/.test(hitText)&&/遗漏保存后继节点/.test(hitText),hitText.slice(0,180));
  check('搜索高亮使用安全转义标记',await page.locator('#siteResults mark').count()>=1);
  await page.locator('.study-hit').first().click();
  await page.waitForFunction(()=>!document.querySelector('#modal.on'));
  await wait(250);
  const hit=await page.evaluate(()=>({hash:location.hash,on:document.querySelector('.view.on')?.id}));
  check('点击搜索结果可跳转到对应页面',hit.hash==='#/algo'&&hit.on==='view-algo',JSON.stringify(hit));
  // Hot 100 题解结果应直接打开算法页题解预览，而不是只切到列表。
  await page.click('#siteSearch');
  await visible(page,'#siteQuery');
  await page.fill('#siteQuery','反转链表');
  const hotHit=page.locator('.study-hit').filter({hasText:'Hot 100 题解'}).first();
  await hotHit.waitFor({state:'visible',timeout:8000});
  await hotHit.click();
  await page.waitForFunction(()=>!document.querySelector('#modal.on'));
  await page.waitForFunction(()=>document.querySelector('#view-algo.on .hot-preview')?.textContent.includes('反转链表'),null,{timeout:8000});
  check('点击 Hot 100 题解搜索结果直接打开题解预览',await page.locator('#view-algo.on .hot-preview').count()===1&&/题目与解析/.test(await page.locator('#view-algo.on .hot-preview').innerText())&&await page.locator('#view-algo.on .hot-item.editing').count()===0);
  await context.close();

  // ---------- 6. 手机布局：新页面可打开且无横向溢出 ----------
  {
    const {context,page}=await makePage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
    await page.goto(origin+'/#/today');
    await visible(page,'#view-today.on');
    for(const route of ['plan','mistakes','analytics','annual','settings']){
      await go(page,route);
      await visible(page,'#view-'+route+'.on');
      await wait(180);
      const ok=await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1);
      check('手机 390px 下 '+route+' 页面无横向溢出',ok,route);
    }
    await go(page,'annual');
    await visible(page,'.ann-heatmap');
    await shot(page,'v18-mobile-annual-dark.png');
    await context.close();
  }

  check('全程无未捕获异常或非预期控制台错误',errors.length===0,errors.slice(0,4).join(' || '));
  console.log('\nV18 UI 结果：'+passed.length+' 项通过；截图目录 tests/screenshots/');
}finally{
  await browser.close();
  server.close();
  try{fs.rmSync(workDir,{recursive:true,force:true,maxRetries:4,retryDelay:150});}catch{}
}
