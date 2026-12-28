import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizePlan,availableMinutes,generateDayPlan,weekPlan,togglePlanTask,lockPlanTask,orderPlanTasks,planCompletion,PLAN_SUBJECTS} from '../web/js/core/plan.js';
import {buildStudyEvents,summarizeTime,rangeStats,dedupeEvents} from '../web/js/core/study-time.js';
import {periodRange,algoAnalysis,ankiAnalysis,healthAnalysis,reportAnalytics,autoSummary} from '../web/js/core/analytics.js';
import {retryDelay,classifySyncError,pollInterval,RETRY_DELAYS} from '../web/js/core/sync/retry.js';
import {createSyncCoordinator} from '../web/js/core/sync/leader.js';
import {parseAnkiSnapshot,conservation} from '../web/js/core/anki-model.js';
import {annualReport,annualMarkdown,daysOfYear,isLeapYear} from '../web/js/core/annual.js';

test('V17 智能学习计划：可用时间、权重分配、锁定排序、考试缺口与不超时',()=>{
  const state={schema:2,settings:{targetDate:''},courses:[
    {id:'c1',title:'高数',examSubject:'math',archived:false,episodes:Array.from({length:8},(_,i)=>({id:'e'+i,done:i<2}))},
    {id:'c2',title:'英语',examSubject:'english',archived:false,episodes:Array.from({length:4},(_,i)=>({id:'en'+i,done:false}))}
  ],tasks:[{id:'t1',title:'背单词',date:'2026-12-26',done:false,subject:'english'},{id:'t2',title:'完成任务',date:'2026-12-26',done:true,subject:'english'}],examLogs:[],algo:{problems:[{id:'p1',title:'题',status:'review',lastAt:'2026-12-26',training:[],tags:['哈希表']},{id:'p2',title:'题2',status:'doing',lastAt:'2026-12-25',training:[],tags:['二叉树']}],history:[]},days:{},resources:[],mistakes:[],studyPlan:{done:{},order:{},locks:[]}};
  const base=normalizePlan({weight:{bad:1}});
  assert.equal(base.dailyMax,480);
  const p=normalizePlan({examDate:'2027-01-10',weekdayMinutes:90,weekendMinutes:180,dailyMin:30,dailyMax:240,restDays:[0],specialDays:{'2026-12-28':0},weights:{math:60,english:30,politics:0,'408':0,java:0,algo:10,anki:0,reading:0},targets:{}});
  assert.equal(availableMinutes(p,'2026-12-26'),180); // 周六
  assert.equal(availableMinutes(p,'2026-12-27'),0); // 周日休息
  assert.equal(availableMinutes(p,'2026-12-28'),0); // 特殊日期
  assert.equal(availableMinutes(p,'2026-12-29'),90); // 周二
  const plan=generateDayPlan(state,p,'2026-12-26');
  assert.equal(plan.available,180);
  assert.ok(plan.used<=180);
  assert.ok(plan.tasks.length>=2);
  assert.ok(plan.tasks.some(t=>t.type==='task'&&t.refId==='t1'&&t.done===false));
  assert.ok(!plan.tasks.some(t=>t.refId==='t2'));
  const math=plan.allocations.find(a=>a.subject==='math');
  assert.ok(math&&math.minutes>0);
  assert.ok(math.minutes%5===0);
  assert.ok(plan.explain.includes('权重'));
  // 完成/锁定/排序状态
  togglePlanTask(state,'2026-12-26',plan.tasks[0].id,true);
  lockPlanTask(state,'2026-12-26',plan.tasks[0].id,true);
  orderPlanTasks(state,'2026-12-26',plan.tasks.map(t=>t.id).reverse());
  const plan2=generateDayPlan(state,p,'2026-12-26');
  assert.equal(plan2.tasks.find(t=>t.id===plan.tasks[0].id).done,true);assert.equal(plan2.tasks.find(t=>t.id===plan.tasks[0].id).locked,true);
  assert.equal(plan2.tasks.map(t=>t.id).join(','),plan.tasks.map(t=>t.id).reverse().join(','));
  assert.equal(planCompletion(plan2,state).done,1);
  // 一周与考试缺口
  const week=weekPlan(state,p,'2026-12-26');
  assert.equal(week.length,7);assert.equal(week[1].available,0);
  const tight=normalizePlan({examDate:'2026-12-27',weekdayMinutes:30,weekendMinutes:30,dailyMin:0,dailyMax:60,weights:{math:100,english:0,politics:0,'408':0,java:0,algo:0,anki:0,reading:0}});
  const gap=generateDayPlan(state,tight,'2026-12-26');
  assert.ok(gap.gapMinutes>0);assert.ok(gap.warnings.some(w=>w.includes('缺口')));
  assert.equal(PLAN_SUBJECTS.math.label,'高等数学');
});

test('V17 学习时间统一口径：专注与手动不重复累加、考研分科单独统计、跨日去重',()=>{
  const state={days:{
    '2026-12-25':{minutes:90,note:'',episodes:[{id:'e1',title:'x',course:'c'}],problems:['p1'],focusSessions:[{id:'f1',minutes:25},{id:'f2',minutes:30}]},
    '2026-12-26':{minutes:60,note:'',episodes:[],problems:[],focusSessions:[{id:'f3',minutes:20},{id:'f3',minutes:20}]}
  },examLogs:[{id:'l1',subject:'math',date:'2026-12-25',kind:'错题',title:'极限',minutes:40},{id:'l1',subject:'math',date:'2026-12-25',kind:'错题',title:'极限',minutes:40},{id:'l2',subject:'english',date:'2026-12-26',kind:'单词',title:'单词',minutes:15}]};
  const _events=dedupeEvents(buildStudyEvents(state));
  const sum=summarizeTime(state);
  assert.equal(sum.totalMinutes,150); // 90+60，不把 focus 再加一次
  assert.equal(sum.focusMinutes,75); // 25+30+20 (重复 f3 去重)
  assert.equal(sum.nonFocusMinutes,75);
  assert.equal(sum.examMinutes,55); // 重复 l1 只算一次，单独口径
  assert.ok(sum.note.includes('不重复计入'));
  const r=rangeStats(state,'2026-12-25','2026-12-26');
  assert.equal(r.minutes,150);assert.equal(r.days,2);assert.equal(r.streak,2);assert.equal(r.examBySubject.math,40);
  const r2=rangeStats(state,'2026-12-26','2026-12-26');
  assert.equal(r2.minutes,60);assert.equal(r2.focusMinutes,20);
});

test('V17 学习分析：周期、算法、Anki、阅读、健康相关性样本不足与自动总结',()=>{
  const state={settings:{targetDate:'2027-01-01'},courses:[{id:'c1',title:'课',archived:true,completedAt:'2026-12-20',episodes:[{id:'e1',done:true,doneAt:'2026-12-20'}]}],days:{'2026-12-20':{minutes:100,note:'',episodes:[{id:'e1',title:'x',course:'课'}],problems:['p1'],focusSessions:[{id:'f1',minutes:40}]},'2026-12-21':{minutes:50,note:'',episodes:[],problems:[],focusSessions:[{id:'f2',minutes:25}]}},tasks:[{id:'t1',title:'任务',date:'2026-12-21',done:true},{id:'t2',title:'未完成',date:'2026-12-22',done:false}],examLogs:[{id:'l1',subject:'math',date:'2026-12-21',kind:'错题',title:'极限',minutes:30}],algo:{history:[],problems:[{id:'p1',title:'题',status:'mastered',difficulty:'medium',platform:'leetcode',tags:['哈希表'],firstDone:'2026-12-20',training:[{id:'t',date:'2026-12-20',minutes:10,result:'独立完成',reason:''}],practiceNotes:[]}]},resources:[],mistakes:[{id:'m1',title:'错题',subject:'math',createdAt:Date.parse('2026-12-21T00:00:00Z'),updatedAt:Date.parse('2026-12-21T00:00:00Z'),mastery:'learning',reasons:['计算错误'],tags:[],history:[]}]};
  assert.deepEqual(periodRange('today','2026-12-26'),{start:'2026-12-26',end:'2026-12-26',label:'今天'});
  assert.equal(periodRange('7d','2026-12-26').start,'2026-12-20');
  const algo=algoAnalysis(state);
  assert.equal(algo.total,1);assert.equal(algo.mastered,1);assert.equal(algo.independentRate,100);
  const health=Array.from({length:3},(_,i)=>({day:'2026-12-2'+i,sleep:25000+i*1000,score:80,steps:5000}));
  const ha=healthAnalysis(health,state);
  assert.equal(ha.days,3);assert.equal(ha.sleepStudy.r,null);assert.match(ha.sleepStudy.note,/不足 5/);
  const more=Array.from({length:6},(_,i)=>({day:'2026-12-1'+(i+1),sleep:20000+i*2000,score:70+i,steps:4000+i*1000}));
  state.days['2026-12-11']={minutes:10,episodes:[],problems:[],focusSessions:[]};state.days['2026-12-12']={minutes:30,episodes:[],problems:[],focusSessions:[]};state.days['2026-12-13']={minutes:50,episodes:[],problems:[],focusSessions:[]};state.days['2026-12-14']={minutes:70,episodes:[],problems:[],focusSessions:[]};state.days['2026-12-15']={minutes:90,episodes:[],problems:[],focusSessions:[]};state.days['2026-12-16']={minutes:110,episodes:[],problems:[],focusSessions:[]};
  const ha2=healthAnalysis(more,state);
  assert.equal(ha2.sleepStudy.n,6);
  assert.ok(ha2.sleepStudy.r>0.5);
  const snap={collected:1,decks:[{path:['A'],counts:[1,0,2,0,0,0],days:[['2026-12-20',1,60000,0,0,2,0],['2026-12-21',1,30000,0,1,0,0]]}]};
  const an=ankiAnalysis(snap);assert.equal(an.available,true);assert.equal(an.answers,3);assert.equal(an.daysCount,2);assert.equal(an.ratings[0],0);
  const rep=reportAnalytics(state,{kind:'custom',custom:{start:'2026-12-20',end:'2026-12-26'},today:'2026-12-26',health:more,anki:snap,weread:{connected:false}});
  assert.equal(rep.overview.minutes,150); // 统计范围内仅 2026-12-20(100) 与 2026-12-21(50)
  const sum=autoSummary(state,'weekly',{today:'2026-12-26',health:more,anki:snap});
  assert.match(sum.title,/每周学习总结/);assert.match(sum.text,/统计范围/);assert.match(sum.text,/高频错因|薄弱|未完成/);
});

test('V17 同步可靠性：退避抖动、错误分类、动态轮询与多标签页租约',()=>{
  assert.deepEqual(RETRY_DELAYS,[2000,5000,10000,30000,60000,120000,300000]);
  assert.equal(retryDelay(0,()=>0),1600);assert.equal(retryDelay(0,()=>0.5),2000);assert.equal(retryDelay(0,()=>1),2400);
  assert.equal(retryDelay(99,()=>0.5),300000);
  assert.equal(classifySyncError('offline').retryable,true);
  assert.equal(classifySyncError('auth').retryable,false);
  assert.equal(classifySyncError('server',503).retryable,true);
  assert.equal(classifySyncError('rate',429).retryable,true);
  assert.equal(classifySyncError('format',400).retryable,false);
  assert.equal(classifySyncError('conflict',409).retryable,false);
  assert.equal(pollInterval(1000,false,true),15000);
  assert.equal(pollInterval(200000,false,true),90000);
  assert.equal(pollInterval(1000,true,true),120000);
  assert.equal(pollInterval(1000,false,false),0);
  // 共享内存 storage 模拟两个标签页：leader 超时/退出后另一页接管，不双主
  const mem=new Map();const storage={getItem:k=>mem.get(k)??null,setItem:(k,v)=>mem.set(k,String(v))};
  let now=1000;
  const a=createSyncCoordinator('acct',{id:'tab-a',storage,now:()=>now,BroadcastChannel:null});
  a.start();assert.equal(a.isLeader(),true);
  const b=createSyncCoordinator('acct',{id:'tab-b',storage,now:()=>now,BroadcastChannel:null});
  b.start();assert.equal(b.isLeader(),false);assert.equal(b.acquire(),false);
  now+=15000;a.renew();assert.equal(a.isLeader(),true);
  now+=30000;assert.equal(a.isLeader(),false);assert.equal(b.acquire(),true);assert.equal(b.isLeader(),true);
  a.stop();b.stop();
});

test('V18 Anki 未归属优化与统计守恒：历史不作普通牌组，总量守恒，680 牌组压力',()=>{
  const snapshot={collected:123,decks:[
    {path:['未归属牌组'],counts:[0,0,0,0,0,0],days:[['2026-12-25',0,9000,1,1,0,0],['2026-12-26',0,135000,0,0,1,1]]},
    {path:['02_JavaGuide 面试题库'],counts:[10,2,5,1,0,0],days:[['2026-12-26',10,60000,1,0,3,1]]},
    {path:['新概念英语'],counts:[0,0,0,0,0,0],days:[]}
  ]};
  const parsed=parseAnkiSnapshot(snapshot);
  assert.equal(parsed.decks.length,2);assert.ok(parsed.decks.every(d=>d.path[0]!=='未归属牌组'));
  assert.equal(parsed.unassigned.found,true);
  assert.equal(parsed.unassigned.answers,4);assert.equal(parsed.unassigned.time,144000);
  assert.equal(parsed.unassigned.answerDays,2);assert.deepEqual(parsed.unassigned.dateRange,['2026-12-25','2026-12-26']);
  assert.match(parsed.unassigned.reason,/卡片或牌组已不存在/);
  const c=conservation(snapshot);
  assert.equal(c.answersOk,true);assert.equal(c.timeOk,true);assert.equal(c.cardsOk,true);
  assert.equal(c.deckAnswers+c.historyAnswers,c.totalAnswers);assert.equal(c.deckTime+c.historyTime,c.totalTime);
  assert.equal(c.totalAnswers,9);assert.equal(c.historyAnswers,4);assert.equal(c.deckAnswers,5);
  // 680+ 牌组
  const big={collected:1,decks:Array.from({length:680},(_,i)=>({path:['牌组'+i],counts:[i%3,0,0,0,0,0],days:i<5?[['2026-12-26',1,1000,0,0,1,0]]:[]}))};
  const pbig=parseAnkiSnapshot(big);assert.equal(pbig.decks.length,680);assert.equal(conservation(big).answersOk,true);
});

test('V18 年度报告：闰年天数、跨年边界、热度与导出 Markdown 不臆测',()=>{
  assert.equal(isLeapYear(2024),true);assert.equal(isLeapYear(2026),false);
  assert.equal(daysOfYear(2024).length,366);assert.equal(daysOfYear(2026).length,365);
  assert.equal(daysOfYear(2024)[0],'2024-01-01');assert.equal(daysOfYear(2024).at(-1),'2024-12-31');
  const state={settings:{targetDate:'2026-12-26'},courses:[{id:'c1',title:'Java',archived:true,completedAt:'2026-03-01',episodes:[{id:'e1',done:true,doneAt:'2026-03-01'},{id:'e2',done:false}]}],days:{'2025-12-31':{minutes:999,episodes:[],problems:[],note:''},'2026-01-01':{minutes:60,episodes:[{id:'x',title:'a',course:'c'}],problems:['p1'],note:'元旦',focusSessions:[{id:'f1',minutes:30,start:Date.parse('2026-01-01T01:00:00+08:00')}]},'2026-12-31':{minutes:120,episodes:[],problems:[],note:'',focusSessions:[{id:'f2',minutes:60}]}},tasks:[],examLogs:[],resources:[],mistakes:[],algo:{history:[],problems:[{id:'p1',title:'题',status:'mastered',platform:'leetcode',difficulty:'easy',tags:['数组'],firstDone:'2026-01-01',training:[{id:'t',date:'2026-01-01',minutes:5,result:'独立完成',reason:''}],practiceNotes:[],createdAt:1}]}};
  const r=annualReport(state,2026,{now:Date.UTC(2026,11,26,4,0,0),health:[{day:'2026-01-01',sleep:28800,score:85,steps:6000}],anki:{decks:[{path:['A'],counts:[1,0,0,0,0,0],days:[['2026-01-01',1,60000,0,0,0,1],['2026-01-02',1,30000,0,1,0,0]]}]},weread:{connected:true,books:[{id:'b1',title:'书',author:'作者',last:Date.parse('2025-12-31T00:00:00Z')/1000,finished:true,progress:{percent:100}},{id:'b2',title:'今年书',last:Date.parse('2026-06-01T00:00:00Z')/1000,finished:false,progress:{percent:50}}],stats:{year:{seconds:3600}},month:{seconds:300}}});
  assert.equal(r.leap,false);assert.equal(r.heatmap.minutes.length,365);
  assert.equal(r.overview.totalMinutes,180); // 不含 2025 的 999
  assert.equal(r.overview.studyDays,2);assert.equal(r.overview.episodes,1);assert.equal(r.overview.problemDays,1);
  assert.equal(r.overview.bestDay.date,'2026-12-31');assert.equal(r.overview.longestStreak,1);
  assert.equal(r.courses.lessonsDone,1);assert.equal(r.courses.finishedCourses,1);
  assert.equal(r.algorithm.finished,1);assert.equal(r.algorithm.trainings,1);assert.equal(r.algorithm.independent,1);
  assert.equal(r.anki.answers,2);assert.equal(r.anki.days,2);
  assert.equal(r.health.days,1);assert.ok(Math.abs(r.health.avgSleep-8)<0.01);
  assert.equal(r.reading.booksThisYear.length,1);assert.equal(r.reading.booksThisYear[0].title,'今年书');
  assert.ok(r.reading.booksThisYear.length!==2); // 不把2025读的书算进2026
  assert.ok(r.heatmap.minutes.some(c=>c.future));assert.ok(r.heatmap.minutes.filter(c=>c.future).every(c=>c.date>'2026-12-26'));
  const md=annualMarkdown(r);
  assert.match(md,/2026 年度学习报告/);assert.match(md,/平年 365 天/);assert.match(md,/累计 180 分钟/);assert.match(md,/无法确定读完日期/);assert.match(md,/业务|只汇总|真实|覆盖/);
  const leap=annualReport(state,2024,{now:Date.UTC(2026,11,26),health:[],anki:null,weread:{connected:false}});
  assert.equal(leap.leap,true);assert.equal(leap.heatmap.minutes.length,366);assert.equal(leap.overview.totalMinutes,0);
});
