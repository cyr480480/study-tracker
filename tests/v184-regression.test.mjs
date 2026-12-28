import test from 'node:test';
import assert from 'node:assert/strict';
import {packVolumes,unpackVolumes} from '../web/js/core/backup/volumes.js';
import {validateBackupEntryPath} from '../web/js/core/backup/full.js';
import {mergeRecords,lineChanges} from '../web/js/features/sync-merge.js';
import {buildWereadMarkdown,writeMarkedNote} from '../web/js/core/weread-export.js';
import {buildApkg} from '../web/js/features/anki-package/builder.js';
import {generateDayPlan,weekPlan,planCompletion,togglePlanTask} from '../web/js/core/plan.js';
import {mistakeDueInfo,reviewMistake,undoMistakeGrade,allMistakes} from '../web/js/core/mistakes.js';
import {fsrsGrade} from '../web/js/core/review/fsrs.js';
import {reportAnalytics,algoAnalysis} from '../web/js/core/analytics.js';
import {annualReport,annualMarkdown} from '../web/js/core/annual.js';
import {todayStr,dayStartMs,shiftDay} from '../web/js/core/util.js';

const day='2026-12-26',now=dayStartMs(day)+43200000;
function fresh(){return {tasks:[],days:{},courses:[],settings:{},algo:{problems:[]},mistakes:[]};}
test('01 大文件分块保留 Unicode、拒绝缺块或重用',()=>{
 const text='a'+'📚'.repeat(1450000);
 const parts=packVolumes({'study/history.json':text});
 assert.equal(unpackVolumes({...parts},validateBackupEntryPath)['study/history.json'],text);
 const broken={...parts};delete broken['volumes/1.txt'];
 assert.throws(()=>unpackVolumes(broken,validateBackupEntryPath));
 const index=JSON.parse(parts['volumes/index.json']);index[0][1][1]=index[0][1][0];
 parts['volumes/index.json']=JSON.stringify(index);
 assert.throws(()=>unpackVolumes(parts,validateBackupEntryPath));
});
test('02 千本笔记物理合卷和逻辑路径还原',()=>{
 const files=Object.fromEntries(Array.from({length:1200},(_,i)=>['weread/notes/'+i+'.json',JSON.stringify({i})]));
 const packed=packVolumes(files);
 assert.ok(Object.keys(packed).length<1200);
 assert.deepEqual({...unpackVolumes(packed,validateBackupEntryPath)},files);
});
test('03 Obsidian 首次写入、手写保护、并发更新与读取失败',async()=>{
 let contents='',count=0;
 const fh={getFile:async()=>({text:async()=>contents}),createWritable:async()=>({write:async data=>{contents=data;count++;},close:async()=>{}})};
 assert.ok(await writeMarkedNote(fh,'首次'));
 contents+='我的笔记';
 assert.ok(await writeMarkedNote(fh,'更新'));
 assert.match(contents,/我的笔记/);
 contents='无标记';assert.equal(await writeMarkedNote(fh,'不应写入'),false);
 let reads=0;fh.getFile=async()=>({text:async()=>reads++?'外部更新':''});
 assert.equal(await writeMarkedNote(fh,'不应覆盖'),false);
 fh.getFile=async()=>{throw Error('无法读取');};
 await assert.rejects(writeMarkedNote(fh,'不应写入'));
 assert.equal(count,2);
});
test('04 超过单包上限明确拒绝',async()=>{
 await assert.rejects(buildApkg(Array(10001)),/分批/);
});
test('05 同一版本同时选择本机、云端、手动 Markdown',()=>{
 const b={a:0,b:0,note:'旧'},l={a:1,b:1,note:'甲'},r={a:2,b:2,note:'乙'};
 const choices=new Map([['["a"]','local'],['["b"]','remote'],['["note"]',{manual:'合并'}]]);
 assert.deepEqual(mergeRecords(b,l,r,choices).state,{a:1,b:2,note:'合并'});
 assert.throws(()=>mergeRecords(b,l,r,new Map()));
 assert.equal(lineChanges('同\n旧行','同\n新行'),'- 2 旧行\n+ 2 新行');
});
test('06 跳过不计完成，取消与完成分别处理',()=>{
 const s=fresh(),p={targets:{math:25}};
 const progress=()=>planCompletion(generateDayPlan(s,p,day));
 togglePlanTask(s,day,'plan:math','skipped');assert.equal(progress().pct,0);
 togglePlanTask(s,day,'plan:math',true);assert.equal(progress().pct,100);
 togglePlanTask(s,day,'plan:math',false);assert.equal(progress().pct,0);
});
test('07 周计划尊重学习日、休息日、时间窗与一次性任务',()=>{
 const s=fresh();s.tasks=[{id:'once',title:'一次',date:day,subject:'math'}];
 const w=weekPlan(s,{studyDaysPerWeek:1,restDays:[1],dayStart:'08:00',dayEnd:'08:30'},day);
 assert.equal(w.filter(d=>d.available).length,1);
 assert.equal(w.find(d=>d.available).date,'2026-12-29');
 assert.ok(w.every(d=>d.used<=d.available&&d.available<=30));
 assert.equal(weekPlan(s,{studyDaysPerWeek:7},day).flatMap(d=>d.tasks).filter(t=>t.id==='task:once').length,1);
});
test('08/09 年度健康和阅读严格按年份，未知时长不填零',()=>{
 const extra={now,health:[{day:'2025-01-01',sleep:600}],weread:{connected:true,refreshedAt:now,books:[{last:now/1000}],stats:{year:{seconds:7200}}}};
 const prior=annualReport(fresh(),2025,extra);
 assert.equal(prior.reading.topBooks.length,0);assert.equal(prior.reading.yearSeconds,null);
 assert.equal(prior.health.days,1);assert.equal(annualReport(fresh(),2026,extra).reading.yearSeconds,7200);
});
test('10 首次撤销回到无卡状态，清除算法联动',()=>{
 const s=fresh();s.mistakes=[{id:'m',title:'题'}];s.algo.problems=[{id:'p',title:'题',status:'todo',attempts:0}];
 for(const id of ['m','algo:p']){
   reviewMistake(s,id,{fsrs:true,now,fsrsResult:fsrsGrade(null,'good',now)});
   assert.ok(undoMistakeGrade(s,id));
   const m=allMistakes(s).find(x=>x.id===id);assert.equal(m.fsrs,null);assert.equal(mistakeDueInfo(m,now).due,false);
 }
 assert.equal(s.algo.problems[0].fsrsSync,undefined);
});
test('11 暂停、次日零点和掌握状态跨模块一致',()=>{
 const s=fresh();
 for(const [status,fsrs] of [['review',{paused:true}],['doing',{card:{due:new Date(dayStartMs(shiftDay(todayStr(),1))).toISOString()}}],['mastered',{card:{due:new Date(0).toISOString()}}]]){
  s.algo.problems=[{id:'p',status,fsrs}];
  assert.equal(mistakeDueInfo(allMistakes(s)[0]).due,false);assert.equal(algoAnalysis(s).due,0);
 }
});
test('13 空账号不产生虚构 Anki 到期量',()=>{
 assert.equal(generateDayPlan(fresh(),{},day).tasks.length,0);
});
test('14 区间裁剪 Anki、健康、算法和阅读增量',()=>{
 const s=fresh();s.algo.problems=[{id:'p',firstDone:'2025-01-01'}];
 const r=reportAnalytics(s,{today:day,kind:'7d',health:[{day},{day:'2025-01-01'}],
 anki:{decks:[{days:[[day,0,1000,0,1,0,0],['2024-01-01',0,1000,0,0,9,0]]}]},
 weread:{connected:true,observations:[['2025-01-01',{seconds:0}],['2026-12-22',{seconds:100}],[day,{seconds:700}]]}});
 assert.equal(r.overview.ankiAnswers,1);assert.equal(r.health.days,1);assert.equal(r.algo.total,0);assert.equal(r.reading.observed,600);
});
test('16 年度目标和掌握率使用选择年份，缺失历史不倒推',()=>{
 const s=fresh();s.days[day]={minutes:60};s.settings.annualGoals={2026:120};
 s.algo.problems=[{firstDone:day,status:'mastered'},{firstDone:day,status:'doing'},{firstDone:'2025-01-01',status:'mastered'}];
 const r=annualReport(s,2026,{now});assert.equal(r.goal.rate,50);assert.equal(r.algorithm.masteryRate,50);
 assert.match(annualMarkdown(r),/年度目标完成率 50%/);
 assert.equal(annualReport(s,2025,{now}).algorithm.masteryRate,null);
});
test('增量导出将毫秒进度与秒级划线时间统一',()=>{
 const r=buildWereadMarkdown({notes:{bookmarks:[{id:'a',createTime:now/1000-100},{id:'b',createTime:now/1000+1}]}},{since:now});
 assert.equal(r.bookmarks,1);
});
