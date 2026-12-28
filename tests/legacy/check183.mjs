import {packVolumes,unpackVolumes} from '../../web/js/core/backup/volumes.js';
import {weekPlan,generateDayPlan,planCompletion,togglePlanTask} from '../../web/js/core/plan.js';
import {annualReport} from '../../web/js/core/annual.js';
import {reportAnalytics} from '../../web/js/core/analytics.js';
import {mergeRecords} from '../../web/js/features/sync-merge.js';
import {buildBackupFiles,inspectZipCentralDirectory} from '../../web/js/core/backup/full.js';
import {zipSync,strToU8} from 'fflate';
import {reviewMistake,undoMistakeGrade,mistakeDueInfo,} from '../../web/js/core/mistakes.js';
import {fsrsGrade} from '../../web/js/core/review/fsrs.js';
const today='2026-12-26',now=Date.parse(today+'T12:00:00+08:00');
const s={days:{},courses:[],settings:{},tasks:[{id:'1',title:'一次任务',subject:'math',date:today,done:false}],algo:{problems:[]},mistakes:[]};
const w=weekPlan(s,{studyDaysPerWeek:1,dayStart:'08:00',dayEnd:'08:30',weekdayMinutes:120,weekendMinutes:120},today);
console.log('每周1天/每日30分钟窗口',w.map(d=>[d.used,d.available,d.tasks.some(t=>t.id==='task:1')]));
s.tasks=[];let d=generateDayPlan(s,{},today);console.log('空白账号',d.tasks.map(t=>[t.id,t.detail]));if(d.tasks.length)throw Error('不应虚构 Anki 任务');const goalPlan={targets:{math:25}};togglePlanTask(s,today,'plan:math','skipped');console.log('跳过后',planCompletion(generateDayPlan(s,goalPlan,today)));
const a=annualReport(s,2024,{today,weread:{connected:true,books:[{title:'2026',last:now/1000}],stats:{year:{seconds:7200}}}});console.log('2024年书墙',a.reading.booksThisYear.length,a.reading.topBooks.map(b=>b.title),a.reading.yearSeconds);
const anki={decks:[{counts:[0,0,0,0,0,0],days:[['2024-01-01',0,5000,0,0,9,0],[today,0,1000,0,0,1,0]]}]};
for(const kind of ['7d','year']){const t=reportAnalytics(s,{today,kind,anki});console.log(kind,t.range,t.overview.ankiAnswers)}
let b={settings:{a:1,b:1}},l={settings:{a:2,b:2}},r={settings:{a:3,b:3}};for(const pick of ['local','remote'])console.log('同步',pick,mergeRecords(b,l,r,pick).state);
s.mistakes=[{id:'m',title:'自定义',wrongCount:1}];reviewMistake(s,'m',{fsrs:true,fsrsResult:fsrsGrade(null,'good',now),now});undoMistakeGrade(s,'m');console.log('首次撤销后',s.mistakes[0].fsrs?.card?.state,mistakeDueInfo(s.mistakes[0],now+86400000));
for(const [tag,mods] of [['历史',{history:Array.from({length:20},()=>({state:{note:'abcde'.repeat(82000)}}))}],['笔记',{weread:{connected:true,notes:Array.from({length:1200},(_,bookId)=>({bookId:String(bookId)}))}}]]){
const files=buildBackupFiles(s,{modules:mods});const zip=zipSync(Object.fromEntries(Object.entries(packVolumes(files)).map(([k,v])=>[k,strToU8(v)])),{level:0});try{inspectZipCentralDirectory(zip);const restored=unpackVolumes(packVolumes(files),()=>true);if(Object.keys(files).some(k=>files[k]!==restored[k]))throw Error('还原不一致');console.log(tag,'通过')}catch(e){throw e}}

