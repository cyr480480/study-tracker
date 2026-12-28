import {scopeAccount} from './account-scope.js';
import {dstr} from './util.js';

// 仅保存账号隔离的每日累计秒数，不包含书名、笔记或授权信息。
export function observeReading(w){
  const seconds=w?.stats?.all?.seconds;
  if(!w?.connected||!Number.isFinite(seconds)||seconds<0||!w.refreshedAt)return [];
  try{
    const account=document.documentElement.dataset.account;
    if(!account)return [];
    const key='study-tracker/reading-observed/'+scopeAccount(account);
    const date=dstr(w.refreshedAt<1e11?w.refreshedAt*1000:w.refreshedAt);
    const records=JSON.parse(localStorage.getItem(key)||'{}');
    const prior=records[date];
    if(!prior||prior.at<w.refreshedAt)records[date]={at:w.refreshedAt,seconds};
    const ordered=Object.entries(records).sort(([a],[b])=>a.localeCompare(b));
    localStorage.setItem(key,JSON.stringify(Object.fromEntries(ordered)));
    return ordered;
  }catch{return [];}
}
export function readingTrend(samples,range){
  const result=[];
  for(let i=1;i<samples.length;i++){
    const [from,a]=samples[i-1],[to,b]=samples[i];
    if(from<range.start||to>range.end||b.seconds<a.seconds)continue;
    result.push({from,to,seconds:b.seconds-a.seconds});
  }
  return result;
}
