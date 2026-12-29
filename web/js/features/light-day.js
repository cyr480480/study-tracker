import {remoteRead} from '../core/remote-cache.js';
import {healthInsight} from '../core/health-insight.js';
import {availableMinutes,normalizePlan} from '../core/plan.js';
import {state,save} from '../core/store.js';
import {esc,todayStr,toast} from '../core/util.js';
import {render} from '../ui/shell.js';
let dismissed;
export async function lightDay(root){
  const day=todayStr();
  if(day===dismissed||state.settings.studyPlan?.lightDate===day)return;
  const data=await remoteRead('/api/health').then(r=>r.json()).catch(()=>null);
  if(data===null&&root.classList.contains('on')&&!root.querySelector('.health-retry')){
    const notice=document.createElement('p');
    notice.className='help health-retry';
    notice.innerHTML='暂时无法读取健康建议。 <button class="btn sm">重试</button>';
    notice.querySelector('button').onclick=()=>{notice.remove();lightDay(root);};
    root.append(notice);
    return;
  }
  if(!Array.isArray(data)||!root.classList.contains('on')||root.querySelector('.light-day'))return;
  const reasons=healthInsight(data,day),p=normalizePlan(state.settings.studyPlan),minutes=Math.round(availableMinutes(p,day)*.65);
  if(!minutes||!reasons.length)return;
  const box=document.createElement('aside');box.className='card light-day';
  box.innerHTML='<p>'+esc(reasons.join('、'))+'。基于你的个人历史基准，非医疗建议。</p><button class="btn" data-light>切换今日轻量模式 · '+minutes+' 分钟，优先复习，单次建议 20 分钟</button> <button class="btn">今天关闭</button>';
  box.onclick=e=>{
    if(!e.target.closest('button'))return;
    dismissed=day;box.remove();
    if(e.target.hasAttribute('data-light')){
      p.specialDays[day]=minutes;
      state.settings.studyPlan={...state.settings.studyPlan,...p,lightDate:day};
      if(save()){toast('今日已切换轻量模式','ok');render();}
    }
  };
  root.querySelector('.page-head')?.after(box);
}
