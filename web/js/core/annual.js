/* 年度报告纯数据：只从真实记录计算，缺失年份/模块明确标注覆盖范围。 */
import { dstr, shiftDay, beijingParts } from './util.js';
import { buildStudyEvents } from './study-time.js';

function arr(v){return Array.isArray(v)?v:[];}
function num(v){return Number.isFinite(Number(v))?Number(v):0;}
export function isLeapYear(y){return y%4===0&&(y%100!==0||y%400===0);}
export function daysOfYear(y){
  const out=[];let d=y+'-01-01';const end=y+'-12-31';
  while(d<=end){out.push(d);d=shiftDay(d,1);}
  return out;
}
export function yearRange(y){return {start:y+'-01-01',end:y+'-12-31',days:daysOfYear(y),leap:isLeapYear(y)};}
function bestMonth(dates,metric){const m={};for(const [date,v] of dates){const k=date.slice(0,7);m[k]=(m[k]||0)+metric(v);}return Object.entries(m).sort((a,b)=>b[1]-a[1])[0]||null;}
export function annualReport(state,year,extras={}){
  const now=extras.now||Date.now(),today=dstr(now);
  const y=Number(year)||Number(today.slice(0,4));
  const range=yearRange(y);
  const days=new Map();
  for(const d of range.days)days.set(d,{date:d,minutes:0,episodes:0,problems:0,note:false,future:d>today});
  let totalMinutes=0,studyDays=0,best=null,episodeTotal=0,problemDays=0;
  for(const [date,d] of Object.entries(state.days||{})){
    if(!date.startsWith(y+'-')||!d)continue;
    const cell=days.get(date);if(!cell)continue;
    const m=Math.max(0,num(d.minutes));
    cell.minutes=m;cell.episodes=arr(d.episodes).length;cell.problems=arr(d.problems).length;cell.note=!!d.note;
    if(m>0||cell.episodes||cell.problems||cell.note)studyDays++;
    if(m>0)totalMinutes+=m;
    if(cell.episodes)episodeTotal+=cell.episodes;
    if(cell.problems)problemDays+=cell.problems;
    if(m>0&&(!best||m>best.minutes))best={date,minutes:m};
  }
  let longest=0,run=0;
  for(const d of range.days){if(d>today)break;const active=days.get(d).minutes>0||days.get(d).episodes>0||days.get(d).problems>0;run=active?run+1:0;if(run>longest)longest=run;}
  const activeCount=[...days.values()].filter(c=>c.date<=today&&(c.minutes>0||c.episodes>0||c.problems>0)).length;
  // 最常学习时段：只使用带真实开始时间的专注记录；没有样本时明确显示暂无。
  const hours={};let hourSamples=0;
  for(const e of buildStudyEvents(state))if(e.source==='focus'&&e.date.startsWith(y+'-')&&Number.isFinite(e.start)&&e.start>0){const h=beijingParts(e.start).h;hours[h]=(hours[h]||0)+e.minutes;hourSamples++;}
  const bestHour=Object.entries(hours).sort((a,b)=>b[1]-a[1])[0]||null;
  // 课程与课时
  const finishedCourses=arr(state.courses).filter(c=>c.archived&&c.completedAt&&c.completedAt.startsWith(y+'-'));
  let lessonsDone=0,lessonsTotal=0;
  for(const c of arr(state.courses))for(const ep of arr(c.episodes)){lessonsTotal++;if(ep.done&&ep.doneAt&&ep.doneAt.startsWith(y+'-'))lessonsDone++;}
  // 算法
  const problems=arr(state.algo?.problems);
  const finishedProblems=problems.filter(p=>p.firstDone&&p.firstDone.startsWith(y+'-'));
  const goalMinutes=Math.max(0,num(state.settings?.annualGoals?.[y]));
  const current=String(y)===today.slice(0,4);
  const members=finishedProblems.map(p=>current?p.status==='mastered':p.annualMastery?.[y]);
  const known=members.filter(v=>typeof v==='boolean');
  const masteredYear=known.filter(Boolean).length;
  const masteryRate=known.length&&known.length===members.length?Math.round(100*masteredYear/known.length):null;
  const goal={minutes:goalMinutes,rate:goalMinutes?Math.round(100*totalMinutes/goalMinutes):null};
  const trainings=problems.flatMap(p=>arr(p.training).filter(t=>t&&t.date&&t.date.startsWith(y+'-')).map(t=>({...t,pid:p.id,difficulty:p.difficulty,tags:arr(p.tags)})));
  const independent=trainings.filter(t=>t.result==='独立完成').length;
  const diff={};const topic={};const reasons={};
  for(const p of finishedProblems)diff[p.difficulty]=(diff[p.difficulty]||0)+1;
  for(const t of trainings)for(const tag of t.tags)topic[tag]=(topic[tag]||0)+1;
  for(const t of trainings)if(t.result!=='独立完成'&&t.reason)reasons[t.reason]=(reasons[t.reason]||0)+1;
  // Anki
  const anki=(()=>{
    const snap=extras.anki;
    if(!snap||!Array.isArray(snap.decks))return {available:false,note:'云端尚未保存 Anki 快照。'};
    const dayMap=new Map(),ratings=[0,0,0,0];let answers=0,ms=0;
    for(const d of snap.decks)for(const row of arr(d.days)){
      if(!Array.isArray(row)||!row[0]?.startsWith(y+'-')||row.length<7)continue;
      const r=row.slice(3).map(num),a=r.reduce((x,z)=>x+z,0);
      answers+=a;ms+=num(row[2]);r.forEach((v,i)=>{ratings[i]+=v;});
      dayMap.set(row[0],(dayMap.get(row[0])||0)+a);
    }
    const monthMap={};for(const [day,a] of dayMap)monthMap[day.slice(5,7)]=(monthMap[day.slice(5,7)]||0)+a;
    return {available:true,answers,ms,days:dayMap.size,ratings,months:monthMap,activeDays:[...dayMap.entries()].sort((a,b)=>b[1]-a[1]),
      bestMonth:Object.entries(monthMap).sort((a,b)=>b[1]-a[1])[0]||null,
      note:'按 Anki 快照内逐日 revlog 统计，仅覆盖已同步的历史日期。'};
  })();
  // 阅读：只对能确定年份的字段作年度判断
  const weread=(()=>{
    const w=extras.weread;
    if(!w||!w.connected)return {available:false,note:'尚未连接微信读书或未读取书架。'};
    const books=arr(w.books);
    const booksThisYear=books.filter(b=>b.last&&dstr(Number(b.last)*1000).startsWith(y+'-'));
    const stamp=Number(w.refreshedAt)||0;
    const matched=stamp&&dstr(stamp<1e11?stamp*1000:stamp).startsWith(y+'-');
    const finished=books.filter(b=>b.finished);
    const notesCount=books.reduce((n,b)=>n+(b.notes?.counts?.bookmarks||0)+(b.notes?.counts?.reviews||0),0);
    return {available:true,booksThisYear,finishedCount:finished.length,shelfCount:books.length,
      yearSeconds:matched&&Number.isFinite(w.stats?.year?.seconds)?w.stats.year.seconds:null,monthSeconds:num(w.month?.seconds),allSeconds:num(w.stats?.all?.seconds),
      notesCached:notesCount,topBooks:booksThisYear.slice().sort((a,b)=>(b.last||0)-(a.last||0)).slice(0,8),
      note:'年度阅读只统计最近阅读时间落在本年度的书籍；书架没有读完日期，因此“年度读完”不臆测。'};
  })();
  const health=(()=>{
    const rows=arr(extras.health).filter(r=>r&&r.day&&r.day.startsWith(y+'-'));
    const sleep=rows.filter(r=>Number.isFinite(Number(r.sleep))&&Number(r.sleep)>0).map(r=>Number(r.sleep)/3600);
    const score=rows.filter(r=>Number.isFinite(Number(r.score))).map(r=>Number(r.score));
    const steps=rows.filter(r=>Number.isFinite(Number(r.steps))).map(r=>Number(r.steps));
    return {available:rows.length>0,days:rows.length,
      avgSleep:sleep.length?sleep.reduce((a,b)=>a+b,0)/sleep.length:null,
      avgScore:score.length?score.reduce((a,b)=>a+b,0)/score.length:null,
      avgSteps:steps.length?steps.reduce((a,b)=>a+b,0)/steps.length:null,
      note:rows.length?'仅统计已保存的健康日报有效记录（按年分页读取，不受最近 90 天限制），缺失值不按 0 处理。':'本年度暂无已保存健康记录。'};
  })();
  const heat={minutes:[],episodes:[],problems:[]};
  for(const d of range.days){const c=days.get(d);heat.minutes.push({date:d,value:c.minutes,future:c.future});heat.episodes.push({date:d,value:c.episodes,future:c.future});heat.problems.push({date:d,value:c.problems,future:c.future});}
  return {
    year:y,leap:range.leap,range,today,
    overview:{totalMinutes,studyDays,longestStreak:longest,avgPerActiveDay:activeCount?Math.round(totalMinutes/activeCount):0,
      avgPerDayAll:Math.round(totalMinutes/range.days.length),bestDay:best,episodes:episodeTotal,problemDays,
      lessonsDone,lessonsTotal,finishedCourses:finishedCourses.map(c=>({title:c.title,completedAt:c.completedAt})),
      bestHour:hourSamples?bestHour:null,hourSamples,monthBest:bestMonth([...days.values()].filter(c=>c.minutes>0).map(c=>[c.date,c.minutes]),x=>x)},
    heatmap:heat,
    courses:{lessonsDone,lessonsTotal,finishedCourses:finishedCourses.length,progressCompleted:finishedCourses.map(c=>c.title)},
    goal,algorithm:{masteryRate,masteredYear,known:known.length,finished:finishedProblems.length,totalProblems:problems.length,mastered:problems.filter(p=>p.status==='mastered').length,
      trainings:trainings.length,independent,redoTimes:Math.max(0,trainings.length-finishedProblems.length),independentRate:trainings.length?Math.round(independent*100/trainings.length):null,
      difficulty:diff,topTopics:Object.entries(topic).sort((a,b)=>b[1]-a[1]).slice(0,6),topReasons:Object.entries(reasons).sort((a,b)=>b[1]-a[1]).slice(0,5)},
    reading:weread,anki,health,
    coverage:{note:'年度报告只汇总本机学习记录与当前云端快照；未缓存的历史数据不会推算或伪造。'}
  };
}
export function annualMarkdown(r,privacy={}){
  const o=r.overview;
  const hideHealth=!!privacy.health,hideCourse=!!privacy.course;
  const lines=[`# ${r.year} 年度学习报告`,'',`- 年度学习时长：累计 ${o.totalMinutes} 分钟` ,`- 学习天数：${o.studyDays} 天（${r.leap?'闰年 366':'平年 365'} 天周期）`,`- 最长连续学习：${o.longestStreak} 天`,hideCourse?'- 年度完成课时：已隐藏（隐私选项）':`- 年度完成课时：${o.lessonsDone} 节`,`- 年度完成算法题：${r.algorithm.finished} 道`,`- 年度 Anki 作答：${r.anki.available?r.anki.answers:'暂无快照'}`,''];
  lines.push('- 年度目标完成率 '+(r.goal?.minutes?r.goal.rate+'%（'+o.totalMinutes+' / '+r.goal.minutes+' 分钟）':'未设置'),
    '- 年度算法掌握率 '+(r.algorithm.masteryRate==null?'暂无完整数据':r.algorithm.masteryRate+'%（当年首次完成题中 '+r.algorithm.masteredYear+' / '+r.algorithm.finished+' 道）'));
  if(o.bestDay)lines.push(`- 学习最久的一天：${o.bestDay.date}（${o.bestDay.minutes} 分钟）`);
  lines.push('', '## 年度算法', '', `共完成 ${r.algorithm.finished} 道，练习 ${r.algorithm.trainings} 次，独立完成 ${r.algorithm.independent} 次。`, '');
  lines.push('## 年度阅读', '', r.reading.available?`本年度最近阅读书籍 ${r.reading.booksThisYear.length} 本，书架共 ${r.reading.shelfCount} 本；由于书架缺少读完日期，无法确定读完日期，不臆测年度读完数量。`:'暂无微信读书数据。','');
  lines.push('## 年度 Anki', '', r.anki.available?`作答 ${r.anki.answers} 次，学习 ${Math.round(r.anki.ms/60000)} 分钟，活跃 ${r.anki.days} 天。`:'暂无 Anki 快照。','');
  if(hideCourse){lines.push('## 年度课程','','已按隐私选项隐藏课程与课时明细。','');}
  else if((r.courses?.progressCompleted||[]).length){lines.push('## 年度课程','','年度结课：'+r.courses.progressCompleted.join('、'),'');}
  if(hideHealth)lines.push('## 年度健康', '', '已按隐私选项隐藏健康信息。','');
  else lines.push('## 年度健康', '', r.health.available?`记录 ${r.health.days} 天，平均睡眠 ${r.health.avgSleep?.toFixed(1)||'—'} 小时。`:r.health.note,'');
  lines.push('> '+r.coverage.note+`\n> 隐私选项：健康${hideHealth?'隐藏':'显示'} · 课程明细${hideCourse?'隐藏':'显示'}`);
  return lines.join('\n');
}
