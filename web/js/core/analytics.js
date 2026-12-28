import {qualitySamples} from './health-insight.js';
import {readingTrend} from './reading-trend.js';
import {problemSchedule} from './mistakes.js';
/* 学习分析中心纯计算：读取真实 state / Anki / 健康数据，不编造历史趋势。 */
import { rangeStats } from './study-time.js';
import { shiftDay, todayStr, parseday, dstr } from './util.js';


function arr(v){return Array.isArray(v)?v:[];}
function num(v){return Number.isFinite(Number(v))?Number(v):0;}
export function periodRange(kind,today=todayStr(),custom){
  if(kind==='today')return {start:today,end:today,label:'今天'};
  if(kind==='yesterday'){const y=shiftDay(today,-1);return {start:y,end:y,label:'昨天'};}
  if(kind==='7d')return {start:shiftDay(today,-6),end:today,label:'最近 7 天'};
  if(kind==='30d')return {start:shiftDay(today,-29),end:today,label:'最近 30 天'};
  if(kind==='week'){const wd=parseday(today).getUTCDay()||7;const start=shiftDay(today,-(wd-1));return {start,end:shiftDay(start,6),label:'本周'};}
  if(kind==='month')return {start:today.slice(0,7)+'-01',end:today,label:'本月'};
  if(kind==='year')return {start:today.slice(0,4)+'-01-01',end:today,label:'本年'};
  if(kind==='custom'&&custom?.start&&custom?.end&&custom.start<=custom.end)return {start:custom.start,end:custom.end,label:'自定义'};
  return {start:shiftDay(today,-6),end:today,label:'最近 7 天'};
}
export function tasksInRange(state,start,end){
  const tasks=arr(state.tasks).filter(t=>t&&t.date>=start&&t.date<=end);
  return {total:tasks.length,done:tasks.filter(t=>t.done).length,rate:tasks.length?Math.round(tasks.filter(t=>t.done).length*100/tasks.length):null};
}
export function completionStats(state,start,end){
  let episodes=0,algorithms=0,mistakesAdded=0,mistakesMastered=0;
  for(const [date,d] of Object.entries(state.days||{})){
    if(date<start||date>end||!d)continue;
    episodes+=arr(d.episodes).length;
  }
  for(const p of arr(state.algo?.problems)){
    if(!p)continue;
    if(p.firstDone&&p.firstDone>=start&&p.firstDone<=end)algorithms++;
  }
  for(const m of arr(state.mistakes)){
    if(!m)continue;
    const cd=dstr(m.createdAt);
    if(cd>=start&&cd<=end)mistakesAdded++;
    if(m.mastery==='mastered'&&m.updatedAt&&dstr(m.updatedAt)>=start&&dstr(m.updatedAt)<=end)mistakesMastered++;
  }
  return {episodes,algorithms,mistakesAdded,mistakesMastered};
}
export function algoAnalysis(state,range){
  const all=arr(state.algo?.problems);
  const inRange=d=>d>=range.start&&d<=range.end;
  const problems=range?all.map(p=>({...p,training:arr(p.training).filter(t=>inRange(t.date))})).filter(p=>p.training.length||inRange(p.firstDone)||inRange(p.lastAt)):all;
  const total=problems.length;
  const mastered=problems.filter(p=>p.status==='mastered').length;
  const dueCount=all.filter(p=>problemSchedule(p,state).due).length;
  const independence=problems.reduce((n,p)=>n+arr(p.training).filter(t=>t&&t.result==='独立完成').length,0);
  const totalAttempts=problems.reduce((n,p)=>n+arr(p.training).length,0);
  const hint=problems.reduce((n,p)=>n+arr(p.training).filter(t=>t&&t.result==='看提示').length,0);
  const wrong=totalAttempts-independence;
  const byDifficulty={},byTopic={},reasons={};
  for(const p of problems){
    byDifficulty[p.difficulty]=(byDifficulty[p.difficulty]||0)+1;
    for(const tag of arr(p.tags))byTopic[tag]=(byTopic[tag]||0)+(p.status==='mastered'?0:1);
    for(const t of arr(p.training))if(t&&t.result!=='独立完成'&&t.reason)reasons[t.reason]=(reasons[t.reason]||0)+1;
  }
  const top=obj=>Object.entries(obj).sort((a,b)=>b[1]-a[1]).slice(0,5);
  return {total,mastered,due:dueCount,independence,totalAttempts,hint,wrong,
    independentRate:totalAttempts?Math.round(independence*100/totalAttempts):null,
    hintRate:totalAttempts?Math.round(hint*100/totalAttempts):null,
    wrongRate:totalAttempts?Math.round(wrong*100/totalAttempts):null,
    masteryRate:total?Math.round(mastered*100/total):null,
    byDifficulty,byTopic:top(byTopic),topReasons:top(reasons),
    reviewLoad:{due:dueCount}};
}
export function readingAnalysis(weread){
  if(!weread||!weread.connected)return {available:false,note:'尚未连接微信读书或暂无云端书架。'};
  const stats=weread.stats||{},month=weread.month||{};
  const books=arr(weread.books);
  return {available:true,books:books.length,finished:books.filter(b=>b.finished).length,reading:books.filter(b=>!b.finished&&b.last).length,
    monthSeconds:num(month.seconds),weekSeconds:num(stats.week?.seconds),yearSeconds:num(stats.year?.seconds),allSeconds:num(stats.all?.seconds),
    progress:books.filter(b=>b.progress&&Number.isFinite(b.progress.percent)),
    note:'微信读书只提供当前书架快照与周期统计；历史每日阅读趋势需本地缓存或官方接口，未提供时明确不展示伪造趋势。'};
}
export function ankiAnalysis(snapshot,range){
  if(!snapshot||!Array.isArray(snapshot.decks))return {available:false,note:'云端尚未保存 Anki 统计快照。'};
  const ratings=[0,0,0,0],days=new Map();let answers=0,ms=0,cardTotal=0;
  for(const d of snapshot.decks){
    for(const n of arr(d.counts))cardTotal+=num(n);
    for(const row of arr(d.days)){
      if(!Array.isArray(row)||row.length<7)continue;
      const day=row[0];if(range&&(day<range.start||day>range.end))continue;const values=row.slice(3).map(num);
      const a=values.reduce((x,y)=>x+y,0),t=num(row[2]);
      answers+=a;ms+=t;values.forEach((v,i)=>{ratings[i]+=v;});
      const cur=days.get(day)||{answers:0,ms:0,ratings:[0,0,0,0]};
      cur.answers+=a;cur.ms+=t;values.forEach((v,i)=>{cur.ratings[i]+=v;});
      days.set(day,cur);
    }
  }
  const list=[...days.entries()].sort((a,b)=>a[0].localeCompare(b[0]));
  return {available:true,answers,ms,ratings,cardTotal,days:list,
    daysCount:list.length,avgMs:answers?ms/answers:0,againRate:answers?ratings[0]/answers:null,
    yearly:[],note:'趋势按快照内逐日 revlog 记录统计；卡片数量仅最新快照，不反推历史卡片数量变化。'};
}
export function healthAnalysis(rows,state){
  const list=arr(rows).filter(r=>r&&r.day);
  const data=list.map(r=>({day:r.day,sleep:Number.isFinite(Number(r.sleep))&&r.sleep>0?Number(r.sleep)/3600:null,
    score:r.score!=null&&Number.isFinite(Number(r.score))?Number(r.score):null,steps:r.steps!=null&&Number.isFinite(Number(r.steps))?Number(r.steps):null,
    stress:r.stress!=null&&Number.isFinite(Number(r.stress))?Number(r.stress):null,battery:r.battery!=null&&Number.isFinite(Number(r.battery))?Number(r.battery):null,
    minutes:state.days?.[r.day]?.minutes??null}));
  function corr(aKey,bKey){
    const pairs=data.filter(x=>x[aKey]!=null&&x[bKey]!=null);
    if(pairs.length<5)return {n:pairs.length,r:null,note:'有效样本不足 5 天'};
    const mean=k=>pairs.reduce((n,x)=>n+x[k],0)/pairs.length;
    const ma=mean(aKey),mb=mean(bKey);
    let cov=0,va=0,vb=0;
    for(const x of pairs){const da=x[aKey]-ma,db=x[bKey]-mb;cov+=da*db;va+=da*da;vb+=db*db;}
    return {n:pairs.length,r:va&&vb?cov/Math.sqrt(va*vb):null};
  }
  const sleepStudy=corr('sleep','minutes'),scoreStudy=corr('score','minutes'),batteryStudy=corr('battery','minutes'),stepsStudy=corr('steps','minutes');
  return {days:list.length,valid:data.filter(x=>x.sleep!=null||x.score!=null||x.minutes>0).length,
    quality:qualitySamples(list,state),sleepStudy,scoreStudy,batteryStudy,stepsStudy,
    avgSleep:data.filter(x=>x.sleep!=null).length?data.filter(x=>x.sleep!=null).reduce((n,x)=>n+x.sleep,0)/data.filter(x=>x.sleep!=null).length:null,
    note:'仅作描述性相关分析，不代表因果，也不是医疗建议；只使用真实有效记录。'};
}
export function reportAnalytics(state,options={}){
  const today=options.today||todayStr();
  const range=periodRange(options.kind||'7d',today,options.custom);
  const time=rangeStats(state,range.start,range.end);
  const tasks=tasksInRange(state,range.start,range.end);
  const completion=completionStats(state,range.start,range.end);
  const algo=algoAnalysis(state,range);
  const health=healthAnalysis(arr(options.health).filter(h=>h.day>=range.start&&h.day<=range.end),state);
  const anki=ankiAnalysis(options.anki||null,range);
  const reading=readingAnalysis(options.weread||null);
  reading.trend=readingTrend(options.weread?.observations||[],range);
  reading.observed=reading.trend.length?reading.trend.reduce((n,x)=>n+x.seconds,0):null;
  reading.recentBooks=arr(options.weread?.books).filter(b=>b.last&&dstr(b.last*1000)>=range.start&&dstr(b.last*1000)<=range.end).length;
  const events=time.events;
  const weekday=[0,0,0,0,0,0,0],focusTrend=[];
  for(const e of events){weekday[new Date(Date.parse(e.date+'T00:00:00Z')).getUTCDay()]=(weekday[new Date(Date.parse(e.date+'T00:00:00Z')).getUTCDay()]||0)+e.minutes;}
  for(const d of time.daysList)focusTrend.push({date:d,minutes:time.dayMinutes.get(d)||0,focus:time.focusByDay.get(d)||0});
  return {today,range,time,tasks,completion,algo,health,anki,reading,weekday,focusTrend,
    overview:{minutes:time.minutes,days:time.days,streak:time.streak,avg:time.avgPerDay,episodes:completion.episodes,
      planRate:tasks.rate,algorithms:completion.algorithms,mistakes:completion.mistakesAdded,mistakesMastered:completion.mistakesMastered,
      focus:time.focusMinutes,readingSeconds:reading.observed,ankiAnswers:anki.available?anki.answers:null}};
}
export function autoSummary(state,kind='daily',options={}){
  const today=options.today||todayStr();
  const kindMap={daily:'today',weekly:'7d',monthly:'month'};
  const r=reportAnalytics(state,{...options,kind:kindMap[kind]||kind,today});
  const o=r.overview;
  const title={daily:'每日学习总结',weekly:'每周学习总结',monthly:'每月学习总结'}[kind]||'学习总结';
  const rangeLabel=r.range.label+'（'+r.range.start+' 至 '+r.range.end+'）';
  const lines=[`# ${title} · ${today}`,'',`统计范围：${rangeLabel}`,'',`## 完成与投入`,'',`- 学习 ${o.days} 天，总学习时长 ${o.minutes} 分钟，其中专注 ${o.focus} 分钟，日均 ${r.time.avgPerDay} 分钟。`,`- 完成课时 ${o.episodes} 节，刷题/完成算法题 ${o.algorithms} 道，任务完成率 ${r.tasks.rate==null?'暂无任务':r.tasks.rate+'%'}。`,`- 错题新增 ${o.mistakes} 道，掌握 ${o.mistakesMastered} 道。`,''];
  if(r.anki.available)lines.push('- 时段内 Anki 作答 '+r.anki.answers+' 次');
  if(r.reading.available)lines.push('- 阅读观测增量 '+(r.reading.observed==null?'样本不足':Math.round(r.reading.observed/60)+' 分钟（仅覆盖相邻采样之间）'));
  if(r.exams?.length)lines.push(`- 考研分科记录单独统计 ${r.time.examMinutes} 分钟，不计入首页总时长。`);
  lines.push('','## 进度变化与薄弱点','');
  if(r.algo.topReasons.length)lines.push('- 高频错因：'+r.algo.topReasons.map(([k,v])=>k+' '+v+' 次').join('、'));
  if(r.algo.byTopic.length)lines.push('- 待加强知识点：'+r.algo.byTopic.map(([k,v])=>k+' '+v+' 题').join('、'));
  if(r.algo.due!=null)lines.push('- 今日到期或标记待复习算法题：'+r.algo.due+' 道');
  if(r.health.days>=5)lines.push(`- 健康关联：有 ${r.health.days} 天记录；睡眠与学习时长相关系数 ${r.health.sleepStudy.r==null?'样本不足':r.health.sleepStudy.r.toFixed(2)}（仅描述性，不代表因果）。`);
  else lines.push('- 健康关联数据不足 5 天，暂不做相关性分析。');
  lines.push('','## 未完成任务与下周/下一阶段重点','');
  const pending=arr(state.tasks).filter(t=>t&&!t.done&&t.date<=today);
  lines.push(`- 当前未完成任务 ${pending.length} 项${pending.length?'：'+pending.slice(0,5).map(t=>t.title).join('、'):''}。`);
  lines.push(`- 算法到期 ${r.algo.due} 道；${r.algo.due?'建议优先复习到期题并回看高频错因。':'可按计划继续新题与巩固。'}`);
  if(r.algo.masteryRate!=null)lines.push(`- 算法掌握率 ${r.algo.masteryRate}%，独立完成比例 ${r.algo.independentRate??'—'}%。`);
  return {title,range:r.range,text:lines.join('\n'),report:r};
}
