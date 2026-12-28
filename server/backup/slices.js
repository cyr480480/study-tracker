import { bsClone } from './merge.js';

/* ========== P1-03 子模块切片与关联完整性（课程/考研/专注/算法/错题/FSRS/计划/设置） ========== */
const BS_SLICE_MODULES=new Set(['courses','examPlan','focus','algo','mistakes','review','planner','settings']);
const BS_SENSITIVE_SETTING=/api[_-]?key|apikey|token|secret|password|cookie|session|writer|authorization/i;
function bsIsDay(s){return typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;}
function bsFocusFlatten(state){
  const out=[];
  for(const [day,d] of Object.entries(state&&state.days||{})){
    for(const s of (d&&Array.isArray(d.focusSessions)?d.focusSessions:[]))out.push({...bsClone(s),day});
  }
  return out;
}
function bsNonSensitiveSettings(settings){
  const out={};
  for(const [k,v] of Object.entries(settings&&typeof settings==='object'?settings:{}))if(!BS_SENSITIVE_SETTING.test(k))out[k]=bsClone(v);
  return out;
}
function bsSanitizeState(state){
  if(!state||typeof state!=='object'||Array.isArray(state))return state;
  if(state.settings&&typeof state.settings==='object'&&!Array.isArray(state.settings))state.settings=bsNonSensitiveSettings(state.settings);
  return state;
}
function bsReviewCards(state){
  const cards=[];
  for(const p of (state?.algo?.problems||[]))if(p&&p.id&&p.fsrs)cards.push({kind:'problem',id:p.id,fsrs:bsClone(p.fsrs)});
  for(const m of (state?.mistakes||[]))if(m&&m.id&&m.fsrs)cards.push({kind:'mistake',id:m.id,fsrs:bsClone(m.fsrs)});
  return cards;
}
function bsSliceExport(state,name){
  switch(name){
    case 'courses':{const v=Array.isArray(state.courses)?state.courses:[];return {value:v,count:v.length};}
    case 'examPlan':{const v=Array.isArray(state.examLogs)?state.examLogs:[];return {value:v,count:v.length};}
    case 'focus':{const v=bsFocusFlatten(state);return {value:v,count:v.length};}
    case 'algo':{const p=Array.isArray(state.algo?.problems)?state.algo.problems:[];const h=Array.isArray(state.algo?.history)?state.algo.history:[];return {value:{problems:p,history:h},count:p.length+h.length};}
    case 'mistakes':{const v=Array.isArray(state.mistakes)?state.mistakes:[];return {value:v,count:v.length};}
    case 'review':{const cards=bsReviewCards(state);return {value:{settings:state.settings?.fsrs?bsClone(state.settings.fsrs):null,cards},count:cards.length};}
    case 'planner':{const p=state.studyPlan&&typeof state.studyPlan==='object'?state.studyPlan:{done:{},order:{},locks:[]};const v={done:p.done&&typeof p.done==='object'?p.done:{},order:p.order&&typeof p.order==='object'?p.order:{},locks:Array.isArray(p.locks)?p.locks:[]};return {value:v,count:Object.keys(v.done).length+Object.keys(v.order).length+v.locks.length};}
    case 'settings':{const v=bsNonSensitiveSettings(state.settings);return {value:v,count:Object.keys(v).length};}
    default:return {value:null,count:0};
  }
}
function bsSliceCountOf(name,value){
  if(name==='courses'||name==='examPlan'||name==='focus'||name==='mistakes')return Array.isArray(value)?value.length:0;
  if(name==='algo')return (value.problems||[]).length+(value.history||[]).length;
  if(name==='review')return (value.cards||[]).length;
  if(name==='planner')return Object.keys(value.done||{}).length+Object.keys(value.order||{}).length+(value.locks||[]).length;
  if(name==='settings')return value&&typeof value==='object'?Object.keys(value).length:0;
  return 0;
}
function bsValidateSliceValue(name,value){
  const bad=reason=>({error:reason,module:name,status:400});
  if(name==='courses'||name==='examPlan'||name==='mistakes'){
    if(!Array.isArray(value)||value.length>40000)return bad('module_format');
    if(!value.every(v=>v&&typeof v==='object'&&!Array.isArray(v)))return bad('module_format');
    if(name==='courses'&&value.length>3000)return bad('module_format');
    return null;
  }
  if(name==='focus'){
    if(!Array.isArray(value)||value.length>60000)return bad('module_format');
    const ids=new Set();
    for(const s of value){
      if(!s||typeof s!=='object'||Array.isArray(s))return bad('module_format');
      if(!bsIsDay(s.day)||typeof s.id!=='string'||!s.id.trim()||s.id.length>120||ids.has(s.id))return bad('module_format');
      if(!Number.isInteger(s.minutes)||s.minutes<=0||s.minutes>1440)return bad('module_format');
      ids.add(s.id);
    }
    return null;
  }
  if(name==='algo'){
    if(!value||typeof value!=='object'||Array.isArray(value))return bad('module_format');
    if(value.problems!==undefined&&!Array.isArray(value.problems))return bad('module_format');
    if(value.history!==undefined&&!Array.isArray(value.history))return bad('module_format');
    if((value.problems||[]).length+(value.history||[]).length>40000)return bad('module_format');
    if(![...(value.problems||[]),...(value.history||[])].every(v=>v&&typeof v==='object'&&!Array.isArray(v)))return bad('module_format');
    return null;
  }
  if(name==='review'){
    if(!value||typeof value!=='object'||Array.isArray(value))return bad('module_format');
    if(value.settings!==undefined&&value.settings!==null&&(typeof value.settings!=='object'||Array.isArray(value.settings)))return bad('module_format');
    if(!Array.isArray(value.cards)||value.cards.length>40000)return bad('module_format');
    const keys=new Set();
    for(const c of value.cards){
      if(!c||typeof c!=='object'||Array.isArray(c)||!['problem','mistake'].includes(c.kind)||typeof c.id!=='string'||!c.id||c.id.length>120)return bad('module_format');
      if(!c.fsrs||typeof c.fsrs!=='object'||Array.isArray(c.fsrs))return bad('module_format');
      const k=c.kind+':'+c.id;if(keys.has(k))return bad('module_format');keys.add(k);
    }
    return null;
  }
  if(name==='planner'){
    if(!value||typeof value!=='object'||Array.isArray(value))return bad('module_format');
    if(value.done!==undefined&&(!value.done||typeof value.done!=='object'||Array.isArray(value.done)))return bad('module_format');
    if(value.order!==undefined&&(!value.order||typeof value.order!=='object'||Array.isArray(value.order)))return bad('module_format');
    if(value.locks!==undefined&&!Array.isArray(value.locks))return bad('module_format');
    if(JSON.stringify(value).length>1_000_000)return bad('module_format');
    return null;
  }
  if(name==='settings'){
    if(!value||typeof value!=='object'||Array.isArray(value))return bad('module_format');
    for(const k of Object.keys(value))if(BS_SENSITIVE_SETTING.test(k))return {error:'sensitive_setting_forbidden',module:name,key:k,status:400};
    if(JSON.stringify(value).length>200_000)return bad('module_format');
    return null;
  }
  return bad('module');
}
function bsApplySlice(next,name,merged,ctx){
  if(name==='courses'){next.courses=merged;return;}
  if(name==='examPlan'){
    const restoreAll=Array.isArray(merged)&&merged.every(e=>e&&typeof e.id==='string'&&e.id);
    next.examLogs=merged;
    void restoreAll;return;
  }
  if(name==='focus'){
    next.days=next.days&&typeof next.days==='object'?next.days:{};
    for(const d of Object.values(next.days))if(d&&typeof d==='object')delete d.focusSessions;
    const byDay=new Map();
    for(const item of merged){
      const day=item.day;if(!byDay.has(day))byDay.set(day,[]);
      const s=bsClone(item);delete s.day;byDay.get(day).push(s);
    }
    for(const [day,list] of byDay){
      if(!next.days[day]||typeof next.days[day]!=='object')next.days[day]={minutes:0,note:'',episodes:[],problems:[]};
      next.days[day].focusSessions=list;
    }
    return;
  }
  if(name==='algo'){next.algo=merged;return;}
  if(name==='mistakes'){next.mistakes=merged;return;}
  if(name==='review'){
    next.algo=next.algo&&typeof next.algo==='object'?next.algo:{problems:[],history:[]};
    if(merged.settings!==undefined&&merged.settings!==null){next.settings=next.settings&&typeof next.settings==='object'?next.settings:{};next.settings.fsrs=bsClone(merged.settings);}
    const map=new Map(merged.cards.map(c=>[c.kind+':'+c.id,c.fsrs]));
    for(const p of next.algo.problems||[])if(p&&map.has('problem:'+p.id))p.fsrs=bsClone(map.get('problem:'+p.id));
    for(const m of next.mistakes||[])if(m&&map.has('mistake:'+m.id))m.fsrs=bsClone(map.get('mistake:'+m.id));
    void ctx;return;
  }
  if(name==='planner'){next.studyPlan=merged;return;}
  if(name==='settings'){next.settings=Object.assign({},next.settings||{},merged);return;}
}
function bsRelationIssues(state){
  const issues=new Set();
  if(!state||typeof state!=='object')return issues;
  const probIds=new Set();
  for(const p of [...(state.algo?.problems||[]),...(state.algo?.history||[])])if(p&&p.id)probIds.add(p.id);
  for(const [day,d] of Object.entries(state.days||{})){
    for(const id of (d&&Array.isArray(d.problems)?d.problems:[]))if(!probIds.has(id))issues.add('day_problem:'+day+':'+id);
    for(const s of (d&&Array.isArray(d.focusSessions)?d.focusSessions:[]))if(!s||!s.id||!Number.isInteger(s.minutes)||s.minutes<=0||s.minutes>1440)issues.add('focus_session:'+day);
  }
  const resIds=new Set((state.resources||[]).map(r=>r&&r.id).filter(Boolean));
  for(const c of state.courses||[])for(const id of (c&&Array.isArray(c.localRes)?c.localRes:[]))if(!resIds.has(id))issues.add('course_resource:'+id);
  for(const m of state.mistakes||[])if(m&&typeof m.linkedProblemId==='string'&&m.linkedProblemId&&!probIds.has(m.linkedProblemId))issues.add('mistake_problem:'+m.linkedProblemId);
  const mistakeIds=new Set((state.mistakes||[]).map(m=>m&&m.id).filter(Boolean));
  for(const p of state.algo?.problems||[])if(p&&p.fsrs&&p.fsrs.card&&!p.id)issues.add('fsrs_problem_id');
  for(const m of state.mistakes||[])if(m&&m.fsrs&&m.fsrs.card&&!m.id)issues.add('fsrs_mistake_id');
  void mistakeIds;
  return issues;
}

export { bsSanitizeState, bsSliceExport, BS_SLICE_MODULES, bsRelationIssues, bsValidateSliceValue, bsSliceCountOf, bsApplySlice };
