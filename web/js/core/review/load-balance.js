import {dstr,shiftDay} from '../util.js';

/** @template {{due:string,scheduled_days:number}} T
 * @param {T} card
 * @param {Pick<import('../types.js').FsrsSettings,'easyDays'|'loadBalance'|'maximumInterval'>} settings
 * @param {Record<string,number>} counts
 * @param {number[]} rest */
export function balancedCard(card,settings,counts={},rest=[]){
  const n=card.scheduled_days;
  if(n<3||(!settings.loadBalance&&!settings.easyDays))return card;
  const due=dstr(Date.parse(card.due)),width=Math.min(14,Math.max(1,Math.round(Math.sqrt(n)*.6)));
  let score=Infinity,offset=0;
  for(let i=-width;i<=width;i++){
    if(n+i<2||n+i>(settings.maximumInterval||36500))continue;
    const day=shiftDay(due,i),dow=new Date(day+'T00:00:00Z').getUTCDay();
    const penalty=(settings.easyDays&&rest.includes(dow)?1000:0)+(settings.loadBalance?counts[day]||0:0)+Math.abs(i)/100;
    if(penalty<score){score=penalty;offset=i;}
  }
  return {...card,due:new Date(Date.parse(card.due)+offset*86400000).toISOString(),scheduled_days:n+offset};
}
export function reviewContext(state){
  const counts={};
  for(const m of [...(state.mistakes||[]),...(state.algo?.problems||[])]){
    if(m.archived||m.fsrs?.paused||!Number.isFinite(Date.parse(m.fsrs?.card?.due)))continue;
    const day=dstr(Date.parse(m.fsrs.card.due));
    counts[day]=(counts[day]||0)+1;
  }
  return {counts,rest:state.settings?.studyPlan?.restDays||[]};
}
export function diagnostics(items,now,days){
  const groups=[{n:0,pass:0},{n:0,pass:0}];
  for(const item of items)for(const h of item.fsrs?.history||[]){
    const time=Date.parse(h.at);
    if(!Number.isFinite(time)||time>now||time<now-days*86400000||!h.before||!['again','hard','good','easy'].includes(h.ratingKey))continue;
    const g=groups[h.before.scheduled_days>=21?1:0];
    g.n++;if(h.ratingKey!=='again')g.pass++;
  }
  return groups;
}
