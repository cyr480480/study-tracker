/* 统一学习时间事件：明确口径，按账号数据来源去重，不把不同模块的时长简单相加。 */
import { shiftDay, dstr, dayStartMs } from './util.js';

function arr(v){return Array.isArray(v)?v:[];}
function num(v){return Number.isFinite(Number(v))?Number(v):0;}
export function buildStudyEvents(state){
  const events=[];
  for(const [date,d] of Object.entries(state.days||{})){
    if(!d||typeof d!=='object')continue;
    const focus=arr(d.focusSessions).filter(s=>s&&s.id&&num(s.minutes)>0);
    const focusIds=new Set();
    let focusMinutes=0;
    for(const s of focus){
      const key='focus:'+date+':'+s.id;
      if(focusIds.has(key))continue;
      focusIds.add(key);
      const minutes=Math.min(1440,num(s.minutes));
      focusMinutes+=minutes;
      events.push({eventId:key,source:'focus',category:'专注计时',subject:s.subject||'未分类',courseId:s.courseId||'未关联',date,start:s.start||null,end:s.end||null,minutes,linkedFocusId:s.id,confidence:s.start?'exact':'day-total'});
    }
    const total=Math.max(0,num(d.minutes));
    const manual=Math.max(0,total-focusMinutes);
    if(manual>0)events.push({eventId:'day:'+date,source:'day-log',category:'手动/其他学习',date,start:null,end:null,minutes:manual,linkedFocusId:null,confidence:'daily-total'});
  }
  return events;
}
export function examEvents(state){
  return arr(state.examLogs).filter(e=>e&&e.id&&num(e.minutes)>0).map(e=>({
    eventId:'exam:'+e.id,source:'exam-log',category:e.subject,date:e.date,start:null,end:null,
    minutes:Math.min(1440,num(e.minutes)),linkedFocusId:null,confidence:'daily-total',title:e.title
  }));
}
export function dedupeEvents(events){
  const map=new Map();
  for(const e of arr(events)){
    if(!e||!e.eventId||num(e.minutes)<=0)continue;
    const prev=map.get(e.eventId);
    if(!prev||e.minutes>prev.minutes)map.set(e.eventId,e);
  }
  return [...map.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.eventId.localeCompare(b.eventId));
}
export function summarizeTime(state){
  const events=dedupeEvents(buildStudyEvents(state));
  const exams=dedupeEvents(examEvents(state));
  const byDay=new Map(),byCategory=new Map();
  let total=0,focus=0;
  for(const e of events){
    total+=e.minutes;
    if(e.source==='focus')focus+=e.minutes;
    byDay.set(e.date,(byDay.get(e.date)||0)+e.minutes);
    byCategory.set(e.category,(byCategory.get(e.category)||0)+e.minutes);
  }
  const examByDay=new Map();let examTotal=0;
  for(const e of exams){
    examTotal+=e.minutes;examByDay.set(e.date,(examByDay.get(e.date)||0)+e.minutes);
  }
  return {
    events,exams,byDay,examByDay,totalMinutes:total,focusMinutes:focus,
    nonFocusMinutes:Math.max(0,total-focus),examMinutes:examTotal,
    categoryMinutes:[...byCategory.entries()].map(([category,minutes])=>({category,minutes})),
    note:'首页学习时长（含专注计时与手动记录）为统一口径；考研分科记录单独展示、不重复计入。课时勾选与刷题不额外推定分钟数，避免重复统计。'
  };
}
export function rangeEvents(events,start,end){
  return arr(events).filter(e=>e.date>=start&&e.date<=end);
}
export function rangeStats(state,start,end){
  const events=dedupeEvents(buildStudyEvents(state)).filter(e=>e.date>=start&&e.date<=end);
  const exams=dedupeEvents(examEvents(state)).filter(e=>e.date>=start&&e.date<=end);
  const days=new Set(events.map(e=>e.date));
  const focusEvents=events.filter(e=>e.source==='focus');
  const focusByDay=new Map();for(const e of focusEvents)focusByDay.set(e.date,(focusByDay.get(e.date)||0)+e.minutes);
  const dayMinutes=new Map();for(const e of events)dayMinutes.set(e.date,(dayMinutes.get(e.date)||0)+e.minutes);
  const today=end;
  let streak=0,cur=today;
  while(cur>=start&&dayMinutes.has(cur)){streak++;cur=shiftDay(cur,-1);}
  const daysList=[];for(let d=start;d<=end;d=shiftDay(d,1))daysList.push(d);
  const avg=daysList.length?Math.round(events.reduce((n,e)=>n+e.minutes,0)/daysList.length):0;
  return {
    start,end,days:days.size,daysList,minutes:events.reduce((n,e)=>n+e.minutes,0),
    focusBySubject:groupMinutes(focusEvents,'subject'),focusByCourse:groupMinutes(focusEvents,'courseId'),
    interruptions:groupMinutes(daysList.flatMap(date=>arr(state.days?.[date]?.interruptions).map(i=>({...i,minutes:1}))),'reason'),
    focusMinutes:focusEvents.reduce((n,e)=>n+e.minutes,0),
    manualMinutes:events.filter(e=>e.source==='day-log').reduce((n,e)=>n+e.minutes,0),
    examMinutes:exams.reduce((n,e)=>n+e.minutes,0),examBySubject:exams.reduce((m,e)=>{m[e.category]=(m[e.category]||0)+e.minutes;return m;},{}),
    avgPerDay:avg,streak,focusCount:focusEvents.length,
    avgFocus:focusEvents.length?Math.round(focusEvents.reduce((n,e)=>n+e.minutes,0)/focusEvents.length):0,
    maxFocus:focusEvents.reduce((n,e)=>Math.max(n,e.minutes),0),
    events,exams,focusByDay,dayMinutes,hrDistribution:focusEvents.filter(e=>Number.isFinite(e.start)&&e.start>0).reduce((m,e)=>{
      const h=new Date(Number(e.start)+28800000).getUTCHours();m[h]=(m[h]||0)+e.minutes;return m;},{}),
    hrSamples:focusEvents.filter(e=>Number.isFinite(e.start)&&e.start>0).length,
    note:'按北京时间自然日；专注计时与手动记录去重后合并，不把同日其他模块再次相加。'
  };
}

/* 精确区间去重：只有带 start/end 的事件才参与区间合并；只有每日汇总的事件不推断重叠，单独展示。
   跨午夜按北京时间自然日拆分；暂停时长从区间中扣除；相同 eventId 先去重。 */
export function mergeStudyIntervals(events,options={}){
  const uniq=dedupeEvents(events);
  const exact=[],daily=[];
  for(const e of uniq){
    const a=Number(e.start),b=Number(e.end);
    if(Number.isFinite(a)&&Number.isFinite(b)&&b>a){
      const pause=Math.max(0,num(e.pausedMinutes||e.pauseMinutes||0));
      exact.push({...e,startMs:a,endMs:Math.max(a+1,b-pause)});
    }else daily.push(e);
  }
  // 按北京时间自然日切分每个区间（最多 3 天，防异常数据）
  const spans=[];
  for(const e of exact){
    let cursor=e.startMs;
    for(let guard=0;guard<3&&cursor<e.endMs;guard++){
      const day=dstr(cursor);
      const next=dayStartMs(day)+86400000;
      const end=Math.min(e.endMs,next);
      spans.push({date:day,start:cursor,end,eventId:e.eventId});
      cursor=end;
    }
  }
  const byDay=new Map();let exactMinutes=0;
  const groups=new Map();
  for(const s of spans){if(!groups.has(s.date))groups.set(s.date,[]);groups.get(s.date).push(s);}
  for(const [date,list] of groups){
    list.sort((a,b)=>a.start-b.start);
    let cur=null,merged=0;
    for(const s of list){
      if(!cur){cur={start:s.start,end:s.end};continue;}
      if(s.start<=cur.end)cur.end=Math.max(cur.end,s.end);
      else{merged+=cur.end-cur.start;cur={start:s.start,end:s.end};}
    }
    if(cur)merged+=cur.end-cur.start;
    const minutes=Math.round(merged/60000);
    byDay.set(date,minutes);exactMinutes+=minutes;
  }
  const dailyMinutes=daily.reduce((n,e)=>n+e.minutes,0);
  return {
    exactMinutes,dailyMinutes,byDay,spanCount:spans.length,
    unknownOverlapMinutes:dailyMinutes,
    note:'可精确去重的学习时长来自带起止时间的记录；只有每日汇总、无法确定起止时间的 Anki/微信读书等数据单独展示，不推断重叠关系。',
    precision:options.precision||'minute'
  };
}

function groupMinutes(events,key){
  const totals=Object.create(null);
  for(const e of events)totals[e[key]]=(totals[e[key]]||0)+e.minutes;
  return totals;
}
