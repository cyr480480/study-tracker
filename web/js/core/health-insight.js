import {shiftDay,dstr} from './util.js';
export function healthInsight(rows,today){
  const current=rows.find(r=>r.day===today);
  if(!current)return [];
  const base=[...new Map(rows.filter(r=>r.day<today&&r.day>=shiftDay(today,-14)).map(r=>[r.day,r])).values()].sort((a,b)=>b.day.localeCompare(a.day));
  const warnings=[];
  for(const [key,label,threshold] of [['sleep','睡眠时长',4320],['score','睡眠评分',15],['battery','身体电量',20],['hrv','HRV',0]]){
    const values=base.map(r=>r[key]).filter(v=>Number.isFinite(v)&&v>0).slice(0,key==='hrv'?7:14);
    if(values.length<4||!Number.isFinite(current[key]))continue;
    const mean=values.reduce((a,b)=>a+b)/values.length;
    if(key==='hrv'?!(['LOW','POOR'].includes(current.balance)&&current.hrv<mean):mean-current[key]<Number(threshold))continue;
    warnings.push(label+'低于个人均值（'+values.length+' 天）');
  }
  return warnings;
}
/** @param {Array<{day:string,sleep?:number,hrv?:number}>} rows
 * @param {import('./types.js').StudyState} state */
export function qualitySamples(rows,state){
  const rates=new Map();
  function record(day,k,pass){
    const r=rates.get(day)||{review:[],algo:[]};r[k].push(Number(pass));rates.set(day,r);
  }
  for(const item of [...(state.mistakes||[]),...(state.algo?.problems||[])]){
    for(const h of item.fsrs?.history||[])if(Number.isFinite(Date.parse(h.at))&&['again','hard','good','easy'].includes(h.ratingKey))record(dstr(Date.parse(h.at)),'review',h.ratingKey!=='again');
  }
  for(const p of state.algo?.problems||[])for(const h of p.training||[])if(['未通过','看提示','独立完成'].includes(h.result))record(h.date,'algo',h.result==='独立完成');
  const data=[];
  for(const [key,name] of [['sleep','睡眠（小时）'],['hrv','HRV（毫秒）']])for(const [k,label] of [['review','FSRS 通过率'],['algo','算法独立完成率']]){
    const points=[];
    for(const r of rows){
      const values=rates.get(r.day)?.[k];
      if(!values?.length||!Number.isFinite(r[key])||r[key]<=0)continue;
      points.push({label:r.day,x:r[key]/(key==='sleep'?3600:1),y:100*values.reduce((a,b)=>a+b)/values.length});
    }
    const n=points.length;
    let r=null;
    if(n>=5){
      const mx=points.reduce((s,p)=>s+p.x,0)/n,my=points.reduce((s,p)=>s+p.y,0)/n;
      const xx=points.reduce((s,p)=>s+(p.x-mx)**2,0),yy=points.reduce((s,p)=>s+(p.y-my)**2,0);
      if(xx&&yy)r=points.reduce((s,p)=>s+(p.x-mx)*(p.y-my),0)/Math.sqrt(xx*yy);
    }
    data.push({title:name+' × '+label+'（%）'+(r===null?'':' · r = '+r.toFixed(2)),points,r,n});
  }
  return data;
}
