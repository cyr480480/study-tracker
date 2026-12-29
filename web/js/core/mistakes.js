/* 统一错题中心：算法题库与自定义错题统一读取，不复制算法记录。 */
import { ALGO_PLATFORM_MAP, DIFF_MAP } from './config.js';
import { todayStr, shiftDay, uid, dstr, dayStartMs } from './util.js';
import { emptyFsrsCard } from './review/fsrs.js';

export const MISTAKE_REASONS=['概念不清','公式遗忘','计算错误','审题错误','方法错误','思路缺失','知识点混淆','边界条件','代码实现错误','时间不足','粗心','其他'];
export const MISTAKE_SUBJECTS=[['math','高等数学'],['english','英语'],['politics','政治'],['408','408'],['algo','算法'],['java','Java'],['other','其他']];

function arr(v){return Array.isArray(v)?v:[];}
function str(v){return typeof v==='string'?v:'';}
function num(v){return Number.isFinite(Number(v))?Number(v):0;}
function isoDay(v){
  if(typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v))return v;
  if(Number.isFinite(Number(v))&&Number(v)>0)return dstr(Number(v));
  return '';
}
function reasonsOf(p){
  const out=new Set(arr(p.reasons).filter(x=>typeof x==='string'&&x.trim()).map(x=>x.trim()));
  for(const t of arr(p.training))if(t&&str(t.result)!=='独立完成'&&str(t.reason))out.add(t.reason.slice(0,60));
  return [...out];
}
export function normalizeMistake(raw){
  const src=raw&&typeof raw==='object'?raw:{};
  const now=Date.now();
  return {
    id:typeof src.id==='string'&&src.id?src.id:uid('m'),
    ...(src.links?{links:src.links}:{}),...(src.externalRef?{externalRef:src.externalRef}:{}),
    subject:str(src.subject)||'other',
    chapter:str(src.chapter).slice(0,120),
    topic:str(src.topic).slice(0,160),
    title:(str(src.title)||'未命名错题').slice(0,300),
    statement:str(src.statement),
    source:str(src.source).slice(0,120),
    url:/^https?:\/\//i.test(str(src.url))?str(src.url):'',
    answer:str(src.answer),
    myAnswer:str(src.myAnswer),
    analysis:str(src.analysis),
    note:str(src.note),
    reasons:arr(src.reasons).filter(x=>typeof x==='string'&&x.trim()).map(x=>x.trim().slice(0,60)),
    difficulty:['easy','medium','hard'].includes(src.difficulty)?src.difficulty:'medium',
    tags:arr(src.tags).filter(x=>typeof x==='string'&&x.trim()).map(x=>x.trim().slice(0,40)).slice(0,20),
    createdAt:Number.isFinite(Number(src.createdAt))?Number(src.createdAt):now,
    updatedAt:Number.isFinite(Number(src.updatedAt))?Number(src.updatedAt):now,
    lastReviewAt:src.lastReviewAt?Number(src.lastReviewAt):null,
    nextReviewAt:src.nextReviewAt?Number(src.nextReviewAt):null,
    mastery:['new','learning','review','mastered'].includes(src.mastery)?src.mastery:'new',
    independentCount:Math.max(0,Math.floor(num(src.independentCount))),
    wrongCount:Math.max(0,Math.floor(num(src.wrongCount))),
    history:arr(src.history).filter(h=>h&&typeof h==='object').map(h=>({id:str(h.id)||uid('mh'),date:isoDay(h.date)||todayStr(),result:str(h.result)||'独立完成',minutes:Math.max(0,Math.floor(num(h.minutes))),reason:str(h.reason),answer:str(h.answer)})).slice(-200),
    fsrs:src.fsrs&&typeof src.fsrs==='object'?src.fsrs:null,
    favorite:!!src.favorite,
    archived:!!src.archived,
    linkedProblemId:str(src.linkedProblemId),
    sourceType:src.sourceType==='algo'?'algo':'custom'
  };
}
function algoNextReview(p,state){
  if(!p.lastAt||p.status==='mastered')return '';
  const reset=arr(p.training).filter(t=>t&&t.result!=='独立完成').map(t=>t.date).sort().at(-1)||'';
  const days=Object.keys(state?.days||{}).filter(k=>k>=reset&&arr(state.days[k].problems).includes(p.id));
  return shiftDay(p.lastAt,[1,3,7,14,30][Math.min(Math.max(0,days.length-1),4)]);
}
function algoDue(p,state){
  const date=algoNextReview(p,state);
  return p.status==='review'||!!date&&date<=todayStr();
}
export function algoToMistake(p,state){
  const training=arr(p.training).slice().sort((a,b)=>String(a.date).localeCompare(String(b.date)));
  const reasons=reasonsOf(p);
  const last=training.at(-1);
  const status=p.status;
  const mastery=status==='mastered'?'mastered':algoDue(p,state)?'review':training.length?'learning':'new';
  const practice=arr(p.practiceNotes).map(n=>n&&n.note).filter(Boolean);
  const source=(ALGO_PLATFORM_MAP[p.platform]||ALGO_PLATFORM_MAP.other).label;
  return normalizeMistake({
    id:'algo:'+p.id,sourceType:'algo',linkedProblemId:p.id,subject:'algo',
    chapter:arr(p.tags)[0]||'算法题',topic:arr(p.tags).join(' · '),title:p.title,
    statement:p.statement,source,url:p.url,analysis:p.analysis,
    note:[p.note,...practice].filter(Boolean).join('\n\n'),reasons,
    difficulty:p.difficulty,tags:arr(p.tags),createdAt:p.createdAt,updatedAt:p.lastAt?Date.parse(p.lastAt)||p.createdAt:p.createdAt,
    lastReviewAt:last?Date.parse(last.date+'T12:00:00+08:00')||null:null,
    nextReviewAt:algoNextReview(p,state)?Date.parse(algoNextReview(p,state)+'T12:00:00+08:00'):null,
    mastery,independentCount:training.filter(t=>t&&t.result==='独立完成').length,
    wrongCount:training.filter(t=>t&&t.result!=='独立完成').length,
    history:training.map(t=>({id:t.id,date:t.date,result:t.result,minutes:t.minutes,reason:t.reason||'',answer:'',code:t.code||''})),
    fsrs:p.fsrs||null,favorite:!!p.favorite,archived:p.archived===true
  });
}
export function allMistakes(state){
  const custom=arr(state.mistakes).map(x=>normalizeMistake({...x,sourceType:'custom'}));
  const linked=new Set(custom.map(x=>x.linkedProblemId).filter(Boolean));
  const fromAlgo=arr(state.algo?.problems).filter(p=>p&&p.id&&!linked.has(p.id)).map(p=>algoToMistake(p,state));
  const list=[...fromAlgo,...custom];
  if(state.settings?.fsrs?.mode==='fixed')for(const m of list)Object.assign(m,{useFsrs:false});
  return list;
}
export function mistakeById(state,id){
  if(typeof id==='string'&&id.startsWith('algo:')){
    const p=arr(state.algo?.problems).find(x=>x&&x.id===id.slice(5));
    return p?algoToMistake(p,state):null;
  }
  const item=arr(state.mistakes).find(m=>m?.id===id);
  return item?normalizeMistake({...item,sourceType:'custom'}):null;
}
export function upsertMistake(state,raw){
  if(!Array.isArray(state.mistakes))state.mistakes=[];
  const data=normalizeMistake({...raw,sourceType:'custom',linkedProblemId:''});
  const i=state.mistakes.findIndex(x=>x&&x.id===data.id);
  data.updatedAt=Date.now();
  if(i>=0)state.mistakes[i]=data;else state.mistakes.push(data);
  return data;
}
export function deleteMistake(state,id){
  if(typeof id==='string'&&id.startsWith('algo:')){
    const pid=id.slice(5);
    state.algo.problems=arr(state.algo?.problems).map(p=>p&&p.id===pid?{...p,archived:true}:p);
    return true;
  }
  const before=arr(state.mistakes).length;
  state.mistakes=arr(state.mistakes).filter(x=>!x||x.id!==id);
  return arr(state.mistakes).length<before;
}
export function patchMistake(state,id,patch){
  const clean={};
  for(const k of ['favorite','archived','mastery','tags','reasons','note','analysis','title','chapter','topic'])if(Object.hasOwn(patch||{},k))clean[k]=patch[k];
  if(typeof id==='string'&&id.startsWith('algo:')){
    const p=arr(state.algo?.problems).find(x=>x&&x.id===id.slice(5));
    if(!p)return null;
    if(clean.favorite!==undefined)p.favorite=!!clean.favorite;
    if(clean.archived!==undefined)p.archived=!!clean.archived;
    if(clean.tags!==undefined)p.tags=clean.tags;
    if(clean.note!==undefined)p.note=clean.note;
    if(clean.analysis!==undefined)p.analysis=clean.analysis;
    if(clean.title!==undefined)p.title=clean.title;
    if(clean.mastery!==undefined){p.status=clean.mastery==='mastered'?'mastered':clean.mastery==='review'?'review':'doing';}
    return algoToMistake(p,state);
  }
  const item=arr(state.mistakes).find(x=>x&&x.id===id);
  if(!item)return null;
  Object.assign(item,clean,{updatedAt:Date.now()});
  return normalizeMistake(item);
}
export function filterMistakes(list,filters={}){
  const q=str(filters.query||filters.q).trim().toLowerCase();
  const tag=str(filters.tag).trim();
  const topic=str(filters.topic).trim();
  return list.filter(m=>{
    if(m.archived&&!filters.archived)return false;
    if(filters.subject&&filters.subject!=='all'&&m.subject!==filters.subject)return false;
    if(filters.chapter&&filters.chapter!=='all'&&m.chapter!==filters.chapter)return false;
    if(filters.reason&&filters.reason!=='all'&&!m.reasons.includes(filters.reason))return false;
    if(filters.difficulty&&filters.difficulty!=='all'&&m.difficulty!==filters.difficulty)return false;
    if(tag&&!m.tags.includes(tag))return false;
    if(topic&&topic!=='all'&&!String(m.topic||'').includes(topic))return false;
    if(filters.status==='unmastered'&&m.mastery==='mastered')return false;
    if(filters.status==='mastered'&&m.mastery!=='mastered')return false;
    if(filters.status==='due'&&!mistakeDue(m))return false;
    if(filters.favorite&&!m.favorite)return false;
    if(filters.from&&dstr(m.createdAt)<filters.from)return false;
    if(filters.to){
      const end=Date.parse(filters.to+'T23:59:59+08:00');
      if(m.createdAt>end)return false;
    }
    if(q){
      const hay=[m.title,m.topic,m.chapter,m.statement,m.analysis,m.note,m.source,m.answer,m.myAnswer,...m.tags,...m.reasons].join(' ').toLowerCase();
      if(!hay.includes(q))return false;
    }
    return true;
  });
}
export function fsrsDueDay(card){
  if(!card||!card.due)return '';
  const ms=Date.parse(card.due);
  return Number.isFinite(ms)?dstr(ms):'';
}
export function mistakeDueInfo(m,now=Date.now()){
  const today=dstr(now);
  if(!m)return {due:false,state:'none',dueDay:'',dueAt:null};
  if(m.archived)return {due:false,state:'archived',dueDay:'',dueAt:null};
  if(m.fsrs?.paused)return {due:false,state:'paused',dueDay:'',dueAt:null};
  if(m.mastery==='mastered')return {due:false,state:'mastered',dueDay:'',dueAt:null};
  if(m.useFsrs!==false&&m.fsrs&&m.fsrs.card){
    const ms=Date.parse(m.fsrs.card.due);
    if(Number.isFinite(ms)){
      const dueDay=dstr(ms),endToday=dayStartMs(today)+86400000;
      if(ms<endToday){
        const state=dueDay<today?'overdue':(ms<=now?'overdue':'due_today');
        return {due:true,state,dueDay,dueAt:m.fsrs.card.due};
      }
      return {due:false,state:dueDay===shiftDay(today,1)?'tomorrow':'future',dueDay,dueAt:m.fsrs.card.due};
    }
  }
  if(m.sourceType==='algo'&&m.mastery==='review')return {due:true,state:'due_today',dueDay:today,dueAt:null};
  if(m.nextReviewAt){
    const dueDay=dstr(m.nextReviewAt);
    const state=dueDay<=today?(dueDay<today?'overdue':'due_today'):(dueDay===shiftDay(today,1)?'tomorrow':'future');
    return {due:dueDay<=today,state,dueDay,dueAt:new Date(m.nextReviewAt).toISOString()};
  }
  const fallback=m.wrongCount>0&&!m.lastReviewAt;
  return {due:fallback,state:fallback?'due_today':'none',dueDay:'',dueAt:null};
}
export function mistakeDue(m,nowStrOrMs){
  const now=typeof nowStrOrMs==='string'?Date.parse(nowStrOrMs+'T12:00:00+08:00'):(Number.isFinite(Number(nowStrOrMs))?Number(nowStrOrMs):Date.now());
  return mistakeDueInfo(m,now).due;
}
export function setMistakePaused(state,id,paused=true){
  const rec=mistakeById(state,id);if(!rec)return null;
  const stored=rec.fsrs&&typeof rec.fsrs==='object'?rec.fsrs:{card:null,history:[]};
  if(rec.sourceType==='algo'){
    const p=arr(state.algo?.problems).find(x=>x&&x.id===rec.linkedProblemId);if(!p)return null;
    p.fsrs={...stored,paused:!!paused};p.fsrsSync={card:stored.card||null};
  }else{
    const item=arr(state.mistakes).find(x=>x&&x.id===id);if(!item)return null;
    item.fsrs={...stored,paused:!!paused};item.updatedAt=Date.now();
  }
  return mistakeById(state,id);
}
export function resetMistakeFsrs(state,id){
  const rec=mistakeById(state,id);if(!rec)return null;
  if(rec.sourceType==='algo'){
    const p=arr(state.algo?.problems).find(x=>x&&x.id===rec.linkedProblemId);if(!p)return null;
    delete p.fsrs;delete p.fsrsSync;
  }else{
    const item=arr(state.mistakes).find(x=>x&&x.id===id);if(!item)return null;
    delete item.fsrs;item.updatedAt=Date.now();
  }
  return mistakeById(state,id);
}
export function reviewMistake(state,id,result,options={}){
  if(result&&typeof result==='object'&&(!options||!Object.keys(options).length)){options=result;result=undefined;}
  const now=options.now||Date.now(),day=options.date||dstr(now);
  const rec=mistakeById(state,id);
  if(!rec)return null;
  const fsrsMode=options.fsrs===true||options.fsrs==='fsrs';
  let fsrsStored=rec.fsrs||null;
  if(fsrsMode&&options.fsrsResult&&options.fsrsResult.card){
    const hist=arr(fsrsStored?.history);
    const entry={at:new Date(now).toISOString(),ratingKey:options.fsrsResult.ratingKey,rating:options.fsrsResult.rating,wasEmpty:!fsrsStored?.card,hadState:!!fsrsStored,before:fsrsStored?.card||emptyFsrsCard(now),after:options.fsrsResult.card};
    fsrsStored={card:options.fsrsResult.card,history:[...hist,entry].slice(-200),paused:false};
  }
  const resultMap={again:'未通过',hard:'看提示',good:'独立完成',easy:'独立完成'};
  const algoResult=options.result||resultMap[options.fsrsResult?.ratingKey]||result||'独立完成';
  const entry={id:uid('mh'),date:day,result:algoResult,minutes:Math.max(0,Math.floor(num(options.minutes))),reason:str(options.reason),answer:str(options.answer)};
  if(rec.sourceType==='algo'){
    const p=arr(state.algo?.problems).find(x=>x&&x.id===rec.linkedProblemId);
    if(!p)return null;
    p.training=arr(p.training);
    const run={id:uid('t'),date:day,result:algoResult,minutes:entry.minutes,reason:entry.reason,code:str(options.code)};
    if(fsrsMode&&options.fsrsResult?.card){
      const log=fsrsStored.history.at(-1);
      log.runId=run.id;
      log.previous={lastAt:p.lastAt,firstDone:p.firstDone,status:p.status,attempts:num(p.attempts),hadDay:!!state.days?.[day]?.problems?.includes(p.id)};
    }
    p.training.unshift(run);
    p.syncAttempts=[...arr(p.syncAttempts),run.id];
    if(!p.firstDone)p.firstDone=day;
    if(p.status==='todo'||p.status==='review')p.status='doing';
    p.attempts=Math.max(0,num(p.attempts))+1;
    p.lastAt=day;
    if(algoResult!=='独立完成'||result==='again'||result==='hard'){if(p.status!=='review')p.status='doing';}
    if(options.fsrsResult?.card)p.fsrs=fsrsStored;
    p.fsrsSync={card:fsrsStored?.card||null};
    state.days??={};
    const d=state.days?.[day]||(state.days[day]={minutes:0,note:'',episodes:[],problems:[]});
    d.problems=Array.isArray(d.problems)?d.problems:[];
    if(!d.problems.includes(p.id))d.problems.push(p.id);
    return {mistake:algoToMistake(p,state),entry:{...entry,id:run.id}};
  }
  const item=arr(state.mistakes).find(x=>x&&x.id===id);
  if(!item)return null;
  if(fsrsMode&&options.fsrsResult?.card){
    const log=fsrsStored.history.at(-1);
    log.runId=entry.id;
    log.previous={mastery:rec.mastery,lastReviewAt:rec.lastReviewAt,wrongCount:rec.wrongCount,independentCount:rec.independentCount};
  }
  item.history=[...arr(item.history),entry].slice(-200);
  item.wrongCount=Math.max(0,num(item.wrongCount))+(algoResult==='独立完成'?0:1);
  item.independentCount=Math.max(0,num(item.independentCount))+(algoResult==='独立完成'?1:0);
  item.lastReviewAt=now;
  if(!fsrsMode){
    const days=new Set();
    for(const h of [...item.history].reverse()){
      if(h.result!=='独立完成')break;
      days.add(h.date);
    }
    item.nextReviewAt=dayStartMs(shiftDay(day,[1,3,7,14,30][Math.min(4,Math.max(0,days.size-1))]));
  }
  if(options.fsrsResult?.card)item.fsrs=fsrsStored;
  if(algoResult==='独立完成')item.mastery=options.mastery||'review';
  else item.mastery='learning';
  item.updatedAt=now;
  return {mistake:normalizeMistake(item),entry};
}
export function undoMistakeGrade(state,id){
  const m=mistakeById(state,id);
  const history=arr(m?.fsrs?.history).slice(),last=history.pop();
  if(!last?.runId||!last.previous)return false;
  const prev=last.previous;
  const next={card:last.wasEmpty?null:last.before||null,history,paused:!!m.fsrs.paused};
  if(m.sourceType==='algo'){
    const p=state.algo.problems.find(x=>x.id===m.linkedProblemId);
    const run=p?.training?.[0];
    if(run?.id!==last.runId||p.lastAt!==run.date||p.attempts!==prev.attempts+1||p.syncAttempts?.at(-1)!==run.id)return false;
    p.syncAttempts.pop();p.firstDone=prev.firstDone;
    p.training.shift();
    p.status=prev.status;p.lastAt=prev.lastAt;p.attempts=prev.attempts;
    if(last.hadState===false&&!next.paused){delete p.fsrs;delete p.fsrsSync;}else{p.fsrs=next;p.fsrsSync={card:next.card};}
    const day=state.days?.[run.date];
    if(!prev.hadDay&&day&&!p.training.some(t=>t.date===run.date))day.problems=arr(day.problems).filter(x=>x!==p.id);
  }else{
    const item=state.mistakes.find(x=>x.id===id);
    if(item?.history?.at(-1)?.id!==last.runId)return false;
    item.history.pop();
    item.mastery=prev.mastery;item.lastReviewAt=prev.lastReviewAt;
    item.wrongCount=prev.wrongCount;item.independentCount=prev.independentCount;
    item.updatedAt=Date.now();if(last.hadState===false&&!next.paused)delete item.fsrs;else item.fsrs=next;
  }
  return true;
}
export function mistakeStats(list,nowStr=todayStr()){
  const active=list.filter(m=>!m.archived);
  const weekStart=shiftDay(nowStr,-6);
  const reasonCounts=new Map(),topicCounts=new Map();
  for(const m of active){
    for(const r of m.reasons)reasonCounts.set(r,(reasonCounts.get(r)||0)+1);
    if(m.topic)topicCounts.set(m.topic,(topicCounts.get(m.topic)||0)+1);
  }
  const top=(map,n=5)=>[...map.entries()].sort((a,b)=>b[1]-a[1]).slice(0,n);
  return {
    total:active.length,
    due:active.filter(m=>mistakeDue(m,nowStr)).length,
    unmastered:active.filter(m=>m.mastery!=='mastered').length,
    mastered:active.filter(m=>m.mastery==='mastered').length,
    weekNew:active.filter(m=>dstr(m.createdAt)>=weekStart).length,
    topReasons:top(reasonCounts,4),
    weakTopics:top(topicCounts,4),
    archived:list.filter(m=>m.archived).length
  };
}
export function exportMistakesMarkdown(list,title='错题中心'){
  const masteryName={new:'未开始',learning:'学习中',review:'待复习',mastered:'已掌握'};
  const lines=['# '+title,'',`导出时间：${todayStr()} · 共 ${list.length} 道错题`,''];
  for(const m of list){
    lines.push(`## ${m.title}`,'',`- 科目：${MISTAKE_SUBJECTS.find(s=>s[0]===m.subject)?.[1]||m.subject} · 难度：${(DIFF_MAP[m.difficulty]||DIFF_MAP.medium).label} · 掌握：${masteryName[m.mastery]||m.mastery}`);
    if(m.topic)lines.push('- 知识点：'+m.topic);
    if(m.reasons.length)lines.push('- 错因：'+m.reasons.join('、'));
    if(m.tags.length)lines.push('- 标签：'+m.tags.join('、'));
    if(m.source)lines.push('- 来源：'+m.source+(m.url?' '+m.url:''));
    if(m.statement)lines.push('', '### 题目','',m.statement);
    if(m.answer)lines.push('', '### 正确答案','',m.answer);
    if(m.myAnswer)lines.push('', '### 我的答案','',m.myAnswer);
    if(m.analysis)lines.push('', '### 解析','',m.analysis);
    if(m.note)lines.push('', '### 笔记','',m.note);
    if(m.history.length)lines.push('', '### 复习记录','',...m.history.slice(-10).map(h=>`- ${h.date} · ${h.result} · ${h.minutes||0} 分钟${h.reason?' · '+h.reason:''}`));
    lines.push('');
  }
  return lines.join('\n');
}

export function problemSchedule(p,state,now=Date.now()){
  if(!p||p.archived||p.fsrs?.paused||p.status==='mastered')return {due:false,dueDay:''};
  if(state.settings?.fsrs?.mode!=='fixed'&&p.fsrs?.card)return mistakeDueInfo({fsrs:p.fsrs},now);
  const dueDay=algoNextReview(p,state);
  return {due:p.status==='review'||!!dueDay&&dueDay<=dstr(now),dueDay};
}
