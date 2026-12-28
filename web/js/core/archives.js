import {toast} from './util.js';
const cache=new Map();
let lastState;
export function withArchives(state,redraw){
  const years=Object.keys(state.archivedYears||{});
  if(!years.length)return state;
  if(lastState!==state.archivedYears){cache.clear();lastState=state.archivedYears;}
  const result={...state,days:{...state.days},tasks:[...state.tasks],examLogs:[...state.examLogs],courses:[...state.courses]};
  for(const year of years){
    if(!cache.has(year)){
      const source=lastState;
      cache.set(year,null);
      fetch('/api/study/archive?year='+year,{headers:{'X-Study-Account':document.documentElement.dataset.account},cache:'no-store'})
        .then(r=>{if(!r.ok)throw Error();return r.json();})
        .then(data=>{if(lastState===source){cache.set(year,data);redraw();}})
        .catch(()=>{cache.delete(year);toast(year+' 年归档暂不可用，当前统计不含该年归档','err');});
    }
    const data=cache.get(year);
    if(!data)continue;
    Object.assign(result.days,data.days);
    result.tasks.push(...data.tasks);
    result.examLogs.push(...data.examLogs);
    result.courses.push(...data.archivedCourses);
  }
  return result;
}
