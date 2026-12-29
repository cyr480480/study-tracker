import {rangeStats} from './study-time.js';
import { minutesLeft, speed } from './duration.js';
function courseMinutes(state,subject,max=Infinity){
  return minutesLeft((state.courses||[]).filter(c=>!c.archived&&c.examSubject===subject)
    .flatMap(c=>c.episodes||[]).filter(e=>!e.done).slice(0,max));
}
import {allMistakes,mistakeDue,problemSchedule} from './mistakes.js';
/* 智能学习计划：透明的本地规则分配，不超每日可用时间，不生成虚假计划。 */
import { todayStr, shiftDay, parseday, weekdayIndex, dayStartMs } from './util.js';

export const PLAN_SUBJECTS={
  math:{label:'高等数学',weightKey:'math',color:'#4f8ff7'},
  english:{label:'英语',weightKey:'english',color:'#19ab91'},
  politics:{label:'政治',weightKey:'politics',color:'#f0a11f'},
  '408':{label:'408',weightKey:'408',color:'#ad80ea'},
  java:{label:'Java',weightKey:'java',color:'#e87979'},
  algo:{label:'算法',weightKey:'algo',color:'#458ced'},
  anki:{label:'Anki',weightKey:'anki',color:'#8a9db8'},
  reading:{label:'阅读',weightKey:'reading',color:'#be8a5c'}
};
export const DEFAULT_PLAN={
  examDate:'',studyDaysPerWeek:6,weekdayMinutes:120,weekendMinutes:240,
  dayStart:'08:30',dayEnd:'22:00',dailyMin:30,dailyMax:480,focusMinutes:25,
  restDays:[],specialDays:{},
  weights:{math:30,english:20,politics:10,'408':25,java:5,algo:5,anki:5,reading:0},
  targets:{math:0,english:0,politics:0,'408':0,java:0,algo:0,anki:0,reading:0}
};
function clampInt(v,min,max,fallback){const n=Number(v);return Number.isFinite(n)?Math.max(min,Math.min(max,Math.round(n))):fallback;}
function validDate(v){return typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;}
function validTime(v){return typeof v==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);}
export function normalizePlan(raw){
  const r=raw&&typeof raw==='object'?raw:{};
  const out={lightDate:undefined,...DEFAULT_PLAN,weights:{...DEFAULT_PLAN.weights},targets:{...DEFAULT_PLAN.targets},restDays:[],specialDays:{}};
  if(validDate(r.examDate))out.examDate=r.examDate;
  out.studyDaysPerWeek=clampInt(r.studyDaysPerWeek,1,7,6);
  out.weekdayMinutes=clampInt(r.weekdayMinutes,0,1440,120);
  out.weekendMinutes=clampInt(r.weekendMinutes,0,1440,240);
  if(validTime(r.dayStart))out.dayStart=r.dayStart;
  if(validTime(r.dayEnd))out.dayEnd=r.dayEnd;
  out.dailyMin=clampInt(r.dailyMin,0,720,30);
  out.dailyMax=clampInt(r.dailyMax,30,1440,480);
  if(out.dailyMax<out.dailyMin)out.dailyMax=out.dailyMin;
  if(validDate(r.lightDate)&&r.specialDays?.[r.lightDate]>0)out.lightDate=r.lightDate;
  out.focusMinutes=clampInt(r.focusMinutes,5,120,25);
  if(Array.isArray(r.restDays))out.restDays=[...new Set(r.restDays.map(Number).filter(n=>Number.isInteger(n)&&n>=0&&n<=6))];
  if(r.specialDays&&typeof r.specialDays==='object')for(const [k,v] of Object.entries(r.specialDays))if(validDate(k)&&Number.isFinite(Number(v)))out.specialDays[k]=Math.max(0,Math.min(1440,Math.round(Number(v))));
  for(const k of Object.keys(out.weights))out.weights[k]=clampInt(r.weights?.[k],0,100,out.weights[k]);
  for(const k of Object.keys(out.targets))out.targets[k]=clampInt(r.targets?.[k],0,100000,0);
  return out;
}
function capacity(p,date){
  const day=weekdayIndex(date),special=p.specialDays[date];
  if(special===undefined&&p.restDays.includes(day))return 0;
  const minutes=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
  return Math.max(0,Math.min(minutes(p.dayEnd)-minutes(p.dayStart),p.dailyMax,special??([0,6].includes(day)?p.weekendMinutes:p.weekdayMinutes)));
}
export function availableMinutes(plan,date){
  const p=normalizePlan(plan);
  const monday=shiftDay(date,-((weekdayIndex(date)+6)%7));
  let used=0;
  for(let d=monday;d<date;d=shiftDay(d,1))if(capacity(p,d)>0)used++;
  return used>=p.studyDaysPerWeek?0:capacity(p,date);
}
function courseRemaining(state,subject){
  return (state.courses||[]).filter(c=>!c.archived&&c.examSubject===subject).reduce((n,c)=>n+(c.episodes||[]).filter(e=>!e.done).length,0);
}
function subjectDemand(state,plan,date){
  const demand={};
  for(const subj of Object.keys(PLAN_SUBJECTS))demand[subj]=0;
  state.tasks=Array.isArray(state.tasks)?state.tasks:[];
  const pending=state.tasks.filter(t=>t&&!t.done&&t.date<=date).sort((a,b)=>String(a.date).localeCompare(String(b.date)));
  for(const t of pending){
    const subj=PLAN_SUBJECTS[t.subject]?t.subject:'algo';
    const m=SUBJECT_STEP[subj]||25;
    demand[subj]+=m;
  }
  const unit={math:25,english:25,politics:20,'408':30,java:25,algo:15,anki:5,reading:30};
  for(const [subj,defaultUnit] of Object.entries(unit)){
    if(!(PLAN_SUBJECTS[subj]))continue;
    const target=Number(plan.targets?.[subj])||0;
    if(subj==='algo'){
      const due=(state.algo?.problems||[]).filter(p=>problemSchedule(p,state,dayStartMs(date)).due).length;
      demand[subj]+=Math.max(Math.min(8,due)*defaultUnit,Math.min(target,300));
    }else if(subj==='anki'){
      demand[subj]+=Math.min(target,300);
    }else if(subj==='reading'){
      demand[subj]+=Math.min(target,300);
    }else if(target>0){
      demand[subj]+=Math.min(target,300);
    }else{
      const rem=courseRemaining(state,subj);
      if(rem)demand[subj]+=courseMinutes(state,subj,12);
    }
  }
  return {demand};
}
const SUBJECT_STEP={math:25,english:25,politics:20,'408':30,java:25,algo:15,anki:5,reading:30};
function weightsOf(plan){
  const w={};let total=0;
  for(const [subj,def] of Object.entries(PLAN_SUBJECTS)){
    const value=Math.max(0,Number(plan.weights[def.weightKey])||0);
    if(value>0){w[subj]=value;total+=value;}
  }
  if(!total){for(const s of Object.keys(PLAN_SUBJECTS))w[s]=1;}
  return {w};
}
export function generateDayPlan(state,rawPlan,date=todayStr()){
  const plan=normalizePlan(rawPlan);
  const available=availableMinutes(plan,date);
  if(!available)return {date,available:0,used:0,slack:0,tasks:[],allocations:[],warnings:[date===todayStr()?'今天是休息日或可用时间设为 0。':''],explain:'休息日不分配任务。',examDaysLeft:null,gapMinutes:0};
  const {demand}=subjectDemand(state,plan,date);
  const w=weightsOf(plan).w;
  /** @type {Array<{id:string,title:string,type:string,subject:string,minutes:number,detail:string,refId?:string,done?:boolean,skipped?:boolean,locked?:boolean,order?:number}>} */
  const tasks=[];
  const allocations=[];
  let remaining=available;
  if(plan.lightDate===date){
    const due=allMistakes(state).filter(m=>mistakeDue(m,date));
    if(due.length){
      const minutes=Math.min(20,remaining);
      tasks.push({id:'review:'+date,title:'到期错题复习',type:'review',subject:'review',minutes,detail:due.length+' 道到期'});
      allocations.push({subject:'review',minutes});remaining-=minutes;
    }
  }
  // 真实待办优先占用，且每项最多占用其存在的需求；不超出可用时间。
  const rawTasks=(state.tasks||[]).filter(t=>t&&!t.done&&t.date<=date).sort((a,b)=>String(a.date).localeCompare(String(b.date)));
  const locked=id=>(state.studyPlan?.locks||[]).includes(date+'|'+id);
  rawTasks.sort((a,b)=>Number(locked('task:'+b.id))-Number(locked('task:'+a.id)));
  const deferred=[];
  for(const t of rawTasks){
    const subj=PLAN_SUBJECTS[t.subject]?t.subject:'algo';
    const mins=SUBJECT_STEP[subj]||25;
    if(mins>remaining){deferred.push(t);demand[subj]-=mins;continue;}
    tasks.push({id:'task:'+t.id,title:t.title,subject:subj,minutes:mins,detail:(t.date<date?'逾期任务':'今日任务'),type:'task',refId:t.id});
    allocations.push({subject:subj,minutes:mins});remaining-=mins;
  }
  const demandAfter={...demand};
  for(const a of allocations)demandAfter[a.subject]=Math.max(0,(demandAfter[a.subject]||0)-a.minutes);
  // 按用户权重比例分配剩余时间，并受各科真实剩余需求上限约束，迭代归还未用完的额度。
  const active=Object.keys(w).filter(s=>demandAfter[s]>0);
  const pool=remaining;
  if(pool>0&&active.length){
    let rest=pool;const grants={};let open=[...active];
    for(let guard=0;guard<10&&rest>0&&open.length;guard++){
      const sumW=open.reduce((n,s)=>n+w[s],0);
      if(!sumW)break;
      let used=0;const next=[];
      for(const s of open){
        const cap=Math.min(demandAfter[s]-(grants[s]||0),Math.floor(rest*w[s]/sumW/5)*5);
        if(cap>0){grants[s]=(grants[s]||0)+cap;used+=cap;}
        if((grants[s]||0)<demandAfter[s])next.push(s);
      }
      if(!used)break;
      rest-=used;open=next;
    }
    // 余数给权重最高的科目，保持 5 分钟粒度，且不超出需求。
    if(rest>=5){
      const ordered=[...active].sort((a,b)=>w[b]-w[a]||String(a).localeCompare(b));
      for(const s of ordered){
        if(rest<5)break;
        const room=Math.max(0,Math.min(demandAfter[s],available)-((grants[s]||0)));
        const add=Math.min(room,Math.floor(rest/5)*5);
        if(add>0){grants[s]=(grants[s]||0)+add;rest-=add;}
      }
    }
    for(const s of active){
      const m=grants[s]||0;
      if(m<=0)continue;
      allocations.push({subject:s,minutes:m});
      const def=PLAN_SUBJECTS[s];
      const detail=s==='algo'?`刷题/复习 ${Math.max(1,Math.round(m/15))} 题`:
        s==='anki'?`Anki 自主练习 ${m} 分钟（个人目标）`:
        s==='reading'?'微信读书阅读':`剩余课时 ${courseRemaining(state,s)} 节 · 预计剩余 ${courseMinutes(state,s)} 分钟`;
      tasks.push({id:'plan:'+s,title:def.label+'学习',subject:s,minutes:m,detail,type:'plan',refId:''});
    }
  }
  const used=allocations.reduce((n,a)=>n+a.minutes,0);
  const totalDemand=Object.values(demand).reduce((a,b)=>a+b,0);
  const warnings=[];
  if(deferred.length)warnings.push('待顺延 '+deferred.length+' 项：'+deferred.map(t=>t.title).join('、'));
  if(totalDemand>available)warnings.push(`今日需求约 ${totalDemand} 分钟，超过可用 ${available} 分钟；已按权重取舍，其余顺延。`);
  if(available<plan.dailyMin&&available>0)warnings.push(`今日可用 ${available} 分钟，低于每日最低学习量 ${plan.dailyMin} 分钟。`);
  let examDaysLeft=null,gapMinutes=0,projection=null;
  if(plan.examDate&&plan.examDate>=date){
    examDaysLeft=Math.max(0,Math.round((parseday(plan.examDate).getTime()-parseday(date).getTime())/86400000));
    let capacity=0;
    for(let d=date;d<=plan.examDate;d=shiftDay(d,1))capacity+=availableMinutes(plan,d);
    const remainingCourse=Object.keys(PLAN_SUBJECTS).filter(s=>!['algo','anki','reading'].includes(s)).reduce((n,s)=>n+courseMinutes(state,s),0);
    gapMinutes=Math.max(0,remainingCourse-capacity);
    projection={capacityMinutes:capacity,remainingCourseMinutes:remainingCourse,examDate:plan.examDate,gapMinutes};
    if(gapMinutes>0)warnings.push(`按当前计划到考试前可用 ${capacity} 分钟，课程仍需约 ${remainingCourse} 分钟，预计缺口 ${gapMinutes} 分钟；可提高每日可用时间或降低非核心科目权重。`);
  }
  const done=state.studyPlan?.done?.[date]||{};
  const ordered=(state.studyPlan?.order?.[date]||[]).slice();
  for(const t of tasks){
    const idx=ordered.indexOf(t.id);
    t.done=done[t.id]===true;t.skipped=done[t.id]==='skipped';t.locked=(state.studyPlan?.locks||[]).includes(date+'|'+t.id);
    t.order=idx>=0?idx:1000;
  }
  tasks.sort((a,b)=>a.order-b.order);
  for(const id of ordered.filter(locked)){
    const i=tasks.findIndex(t=>t.id===id);
    if(i>=0)tasks.splice(Math.min(ordered.indexOf(id),tasks.length-1),0,tasks.splice(i,1)[0]);
  }
  const completed=Object.keys(done).filter(id=>id.startsWith('task:')&&done[id]===true&&state.tasks.some(t=>'task:'+t.id===id&&t.done)).length;
  return {
    date,available,used,slack:available-used,tasks,completed,
    allocations:allocations.filter(a=>a.minutes>0).map(a=>({...a,subjectLabel:PLAN_SUBJECTS[a.subject]?.label||a.subject})),
    warnings:mergeWarnings(warnings),
    explain:`可用 ${available} 分钟；权重 ${Object.entries(PLAN_SUBJECTS).filter(([s])=>w[s]).map(([s,d])=>d.label+' '+w[s]).join('、')}；每科不超过真实剩余需求。视频按 ${speed()} 倍速逐节向上取整，缺少时长按每节 25 分钟估算。`,
    examDaysLeft,projection,gapMinutes
  };
}
function mergeWarnings(w){return w.filter(Boolean);}
export function weekPlan(state,rawPlan,start=todayStr()){
  const assigned=new Set();
  return Array.from({length:7},(_,i)=>{
    const day=generateDayPlan({...state,tasks:(state.tasks||[]).filter(t=>!assigned.has(t.id))},rawPlan,shiftDay(start,i));
    for(const task of day.tasks)if(task.type==='task')assigned.add(task.refId);
    return day;
  });
}
/** @param {boolean|'skipped'} done */
export function togglePlanTask(state,date,id,done=true){
  state.studyPlan=state.studyPlan&&typeof state.studyPlan==='object'?state.studyPlan:{done:{},order:{},locks:[]};
  const map=state.studyPlan.done[date]||(state.studyPlan.done[date]={});
  if(done)map[id]=done==='skipped'?'skipped':true;else delete map[id];
  return map;
}
export function lockPlanTask(state,date,id,locked=true){
  state.studyPlan=state.studyPlan&&typeof state.studyPlan==='object'?state.studyPlan:{done:{},order:{},locks:[]};
  const key=date+'|'+id;const set=new Set(state.studyPlan.locks||[]);
  if(locked)set.add(key);else set.delete(key);
  state.studyPlan.locks=[...set];
  return state.studyPlan.locks;
}
export function orderPlanTasks(state,date,ids){
  state.studyPlan=state.studyPlan&&typeof state.studyPlan==='object'?state.studyPlan:{done:{},order:{},locks:[]};
  state.studyPlan.order=state.studyPlan.order||{};
  state.studyPlan.order[date]=ids.slice();
  return ids;
}
export function planCompletion(plan){
  const done=plan.tasks.filter(t=>t.done).length+(plan.completed||0);
  const total=plan.tasks.length+(plan.completed||0);
  return {done,total,pct:total?Math.round(done*100/total):0};
}
export function tomorrowPlan(state,plan,date=todayStr()){return generateDayPlan(state,plan,shiftDay(date,1));}

export function burndown(state,date,examDate){
  const remaining=minutesLeft((state.courses||[]).filter(c=>!c.archived).flatMap(c=>c.episodes||[]));
  const rate=rangeStats(state,shiftDay(date,-13),date).minutes/14;
  const days=rate?Math.ceil(remaining/rate):null;
  const horizon=examDate?Math.round((dayStartMs(examDate)-dayStartMs(date))/86400000):0;
  return {rate,remaining,horizon,days,finish:days!==null&&days<2900000?shiftDay(date,days):null};
}
