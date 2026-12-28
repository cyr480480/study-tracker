import {balancedCard} from './load-balance.js';
/* FSRS 智能复习封装：使用 ts-fsrs 的真实算法，固定依赖版本并通过 web/vendor/fsrs.mjs 离线加载。 */
import * as F from '../../../vendor/fsrs.mjs';

export const FSRS_VERSION='ts-fsrs@5.2.1';
export const RATINGS=[['again',F.Rating.Again,'重来'],['hard',F.Rating.Hard,'困难'],['good',F.Rating.Good,'良好'],['easy',F.Rating.Easy,'简单']];
export const DEFAULT_FSRS={mode:'fixed',requestRetention:0.9,maximumInterval:36500};
export const MAX_FSRS_CARD_DAYS=36500;

export function fsrsSettings(settings){
  const raw=settings&&settings.fsrs&&typeof settings.fsrs==='object'?settings.fsrs:{};
  return {
    easyDays:raw.easyDays===true,loadBalance:raw.loadBalance===true,
    dailyReviewLimit:Number.isInteger(raw.dailyReviewLimit)&&raw.dailyReviewLimit>=0&&raw.dailyReviewLimit<=500?raw.dailyReviewLimit:0,
    sortMode:['retrievability-desc','overdueness'].includes(raw.sortMode)?raw.sortMode:'due',
    ...(validWeights(raw.weights)?{weights:raw.weights}:{}),
    enableFuzz:raw.enableFuzz===true,
    mode:raw.mode==='fsrs'?'fsrs':'fixed',
    requestRetention:Number.isFinite(raw.requestRetention)&&raw.requestRetention>=0.7&&raw.requestRetention<=0.98?raw.requestRetention:DEFAULT_FSRS.requestRetention,
    maximumInterval:Number.isInteger(raw.maximumInterval)&&raw.maximumInterval>=1&&raw.maximumInterval<=MAX_FSRS_CARD_DAYS?raw.maximumInterval:DEFAULT_FSRS.maximumInterval
  };
}
export function emptyFsrsCard(now=Date.now()){
  const c=F.createEmptyCard(new Date(now));
  return serializeCard(c);
}
export function normalizeFsrsCard(raw,now=Date.now()){
  if(!raw||typeof raw!=='object')return null;
  if(!Number.isFinite(Date.parse(raw.due)))return null;
  const c={
    due:new Date(raw.due),stability:Number(raw.stability)||0,difficulty:Number(raw.difficulty)||0,
    elapsed_days:Math.max(0,Number(raw.elapsed_days)||0),scheduled_days:Math.max(0,Number(raw.scheduled_days)||0),
    reps:Math.max(0,Math.floor(Number(raw.reps)||0)),lapses:Math.max(0,Math.floor(Number(raw.lapses)||0)),
    learning_steps:Math.max(0,Math.floor(Number(raw.learning_steps)||0)),
    state:Number.isInteger(raw.state)?raw.state:F.State.New,
    last_review:raw.last_review&&Number.isFinite(Date.parse(raw.last_review))?new Date(raw.last_review):undefined
  };
  if(c.state===F.State.New&&!c.last_review&&now)return c;
  return c;
}
export function serializeCard(card){
  return {
    due:new Date(card.due).toISOString(),stability:Number(card.stability)||0,difficulty:Number(card.difficulty)||0,
    elapsed_days:Math.max(0,Number(card.elapsed_days)||0),scheduled_days:Math.max(0,Number(card.scheduled_days)||0),
    reps:Math.max(0,Number(card.reps)||0),lapses:Math.max(0,Number(card.lapses)||0),learning_steps:Math.max(0,Number(card.learning_steps)||0),
    state:Number(card.state)||0,last_review:card.last_review?new Date(card.last_review).toISOString():undefined
  };
}
function publicPreview(info){
  return {
    due:new Date(info.card.due).toISOString(),scheduledDays:info.card.scheduled_days,
    stability:Number(info.card.stability)||0,difficulty:Number(info.card.difficulty)||0,
    state:info.card.state,card:serializeCard(info.card),log:info.log
  };
}
export function fsrsPreview(rawCard,now=Date.now(),settings=DEFAULT_FSRS){
  const c=normalizeFsrsCard(rawCard,now)||F.createEmptyCard(new Date(now));
  const s=fsrsSettings({fsrs:settings});
  const f=new F.FSRS(F.generatorParameters({request_retention:s.requestRetention,maximum_interval:s.maximumInterval,enable_fuzz:s.enableFuzz,enable_short_term:true,...(s.weights?{w:s.weights}:{})}));
  const rec=f.repeat(c,new Date(now));
  const out={};
  for(const [key,rating] of RATINGS){
    const p=publicPreview(rec[rating]);
    const card=balancedCard(p.card,s,settings.counts,settings.rest);
    out[key]={...p,card,due:card.due,scheduledDays:card.scheduled_days};
  }
  return out;
}
export function fsrsGrade(rawCard,key,now=Date.now(),settings=DEFAULT_FSRS){
  const rating=RATINGS.find(r=>r[0]===key)?.[1];
  if(!rating)throw new Error('无效评分');
  const c=normalizeFsrsCard(rawCard,now)||F.createEmptyCard(new Date(now));
  const s=fsrsSettings({fsrs:settings});
  const f=new F.FSRS(F.generatorParameters({request_retention:s.requestRetention,maximum_interval:s.maximumInterval,enable_fuzz:s.enableFuzz,enable_short_term:true,...(s.weights?{w:s.weights}:{})}));
  const info=f.repeat(c,new Date(now))[rating];
  const result=publicPreview(info);
  result.card=balancedCard(result.card,s,settings.counts,settings.rest);
  return {...result,due:result.card.due,scheduledDays:result.card.scheduled_days,rating,ratingKey:key};
}
export function fsrsRetrievability(rawCard,now=Date.now(),settings=DEFAULT_FSRS){
  const c=normalizeFsrsCard(rawCard,now);
  if(!c||c.state===F.State.New||!c.last_review)return null;
  const s=fsrsSettings({fsrs:settings});
  const f=new F.FSRS(F.generatorParameters({request_retention:s.requestRetention,maximum_interval:s.maximumInterval,enable_fuzz:s.enableFuzz,enable_short_term:true,...(s.weights?{w:s.weights}:{})}));
  const v=f.get_retrievability(c,new Date(now),false);
  return Number.isFinite(v)?v:null;
}
export function fsrsUndo(stored){
  if(!stored||!Array.isArray(stored.history)||!stored.history.length)return null;
  const history=stored.history.slice(0,-1);
  const last=stored.history.at(-1);
  return {card:last.wasEmpty?null:last.before||history.at(-1)?.after||null,history,paused:!!stored.paused};
}
export function fsrsStateFrom(raw){
  if(!raw||typeof raw!=='object')return {card:null,history:[],paused:false};
  return {card:raw.card||null,history:Array.isArray(raw.history)?raw.history:[],paused:!!raw.paused};
}
export function dueFsrs(stored,now=Date.now()){
  const st=fsrsStateFrom(stored);if(!st.card||st.paused)return false;
  return Date.parse(st.card.due)<=now;
}
export function fsrsLoad(stored){
  const s=fsrsStateFrom(stored);
  return {reps:s.card?.reps||0,lapses:s.card?.lapses||0,due:s.card?.due||'',paused:s.paused};
}

export function validWeights(weights){
  return Array.isArray(weights)&&[17,19,21].includes(weights.length)&&weights.every(v=>Number.isFinite(v)&&Math.abs(v)<=100)&&weights.slice(0,4).every(x=>x>0);
}
export function replayHistory(state){
  const changes=[];
  for(const item of [...(state.mistakes||[]),...(state.algo?.problems||[])]){
    if(item.fsrs?.card)continue;
    let card=null;
    const history=[];
    const rows=(item.training||item.history||[]).map(h=>({key:({'独立完成':'good','看提示':'hard','未通过':'again'})[h.result],
      time:/^\d{4}-\d\d-\d\d$/.test(h.date)?Date.parse(h.date+'T00:00:00+08:00'):NaN})).filter(h=>h.key&&Number.isFinite(h.time)).sort((a,b)=>a.time-b.time);
    for(const {key,time} of rows){
      const next=fsrsGrade(card,key,time,{...state.settings?.fsrs,enableFuzz:false,easyDays:false,loadBalance:false});
      history.push({at:new Date(time).toISOString(),ratingKey:key,before:card,after:next.card,wasEmpty:!card,source:'history-day'});
      card=next.card;
    }
    if(card)changes.push({item,fsrs:{...item.fsrs,card,history}});
  }
  return changes;
}
