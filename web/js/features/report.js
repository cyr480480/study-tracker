import {state,ui} from '../core/store.js';
import {EXAM_SUBJECTS} from '../core/config.js';
import {esc,parseday,todayStr,shiftDay,dstr} from '../core/util.js';
import {weekStart,sum} from './exam-log.js';
import {download} from './backup.js';
import {due} from './training.js';
import {render} from '../ui/shell.js';

function period(start,end){
  const within=date=>date>=start && date<=end;
  const days=Object.entries(state.days).filter(([date])=>within(date)).map(([,d])=>d);
  const tasks=state.tasks.filter(t=>within(t.date));
  return {start,end,days:days.filter(d=>d.minutes||d.episodes.length||d.problems.length).length,minutes:sum(days,'minutes'),
    tasks:tasks.length,done:tasks.filter(t=>t.done).length,episodes:days.reduce((n,d)=>n+d.episodes.length,0),
    problems:days.reduce((n,d)=>n+d.problems.length,0),logs:state.examLogs.filter(e=>within(e.date))};
}
function reportData(){
  const monday=shiftDay(weekStart(todayStr()),-7*(ui.weekOffset||0));
  const week=period(monday,shiftDay(monday,6));
  const last=period(shiftDay(monday,-7),shiftDay(monday,-1));
  const delta=week.minutes-last.minutes;
  const subjects=EXAM_SUBJECTS.map(s=>({name:s.name,color:s.color,minutes:sum(week.logs.filter(e=>e.subject===s.id),'minutes')}));
  const mistakes=week.logs.filter(e=>e.kind==='错题'&&!e.fixed).length;
  const text=[
    week.start+' 至 '+week.end+' · 学习周报',
    '学习 '+week.days+' 天，共 '+week.minutes+' 分钟，较上周'+(delta>=0?'增加 ':'减少 ')+Math.abs(delta)+' 分钟。',
    '完成 '+week.episodes+' 节课、刷题 '+week.problems+' 题次（同日去重），计划完成 '+week.done+' / '+week.tasks+' 项。',
    '分科记录　'+subjects.map(s=>s.name+' '+s.minutes+' 分钟').join(' · '),
    '当前建议　'+(mistakes?'回看本周仍未掌握的 '+mistakes+' 道错题。':'')+
      (state.algo.problems.some(due)?'优先复习 '+state.algo.problems.filter(due).length+' 道到期或标记题。':
      week.tasks>week.done?'把未完成的计划拆成更小的任务。':'为下一次学习安排一个明确目标。')
  ];
  return {week,subjects,text};
}
function trend(){
  const mode=ui.trend||'天',today=todayStr(),monday=weekStart(today);
  const rows=Array.from({length:mode==='天'?7:6},(_,i)=>{
    if(mode==='天'){
      const day=shiftDay(today,i-6);
      return period(day,day);
    }
    if(mode==='周'){
      const start=shiftDay(monday,(i-5)*7);
      return period(start,shiftDay(start,6));
    }
    const date=parseday(today);
    date.setUTCDate(1);date.setUTCMonth(date.getUTCMonth()+i-5);
    const start=dstr(date);date.setUTCMonth(date.getUTCMonth()+1);
    return period(start,shiftDay(dstr(date),-1));
  });
  const max=Math.max(...rows.map(r=>r.minutes),1);
  return `<div class="card-h"><h3>学习时长 · 分钟</h3><div class="plan-actions">${['天','周','月'].map(m=>`<button class="btn sm ${mode===m?'blue':'ghost'}" data-trend="${m}">${m}</button>`).join('')}</div></div>
  <div class="spark-bars">${rows.map((r,i)=>`<button data-bar="${i}" data-stat="${r.start} 至 ${r.end} · ${r.minutes} 分钟 · ${r.episodes} 节课 · ${r.problems} 题次"><b>${r.minutes}</b><i style="height:${Math.max(3,r.minutes/max*95)}px"></i><small>${mode==='月'?r.start.slice(5,7)+'月':r.start.slice(5)}</small></button>`).join('')}</div>
  <p class="help" id="barLabel">点柱形查看明细，横轴显示${mode==='周'?'每周一':'日期'}。</p>`;
}
export function report(){
  const {week,subjects,text}=reportData();
  const total=sum(subjects,'minutes');
  const top=Object.entries(state.days).sort((a,b)=>b[1].minutes-a[1].minutes)[0];
  return `<div class="plan-grid"><section class="card">${trend()}
    <div class="help">${top?.[1].minutes?'历史最高　'+top[0]+' · '+top[1].minutes+' 分钟':'开始记录时长后，这里将展示最高纪录。'}</div>
    </section><section class="card"><div class="card-h"><h3>每周分科投入</h3><span class="hint">${week.start} 起</span></div>
    ${subjects.map(s=>{const pct=total?Math.round(100*s.minutes/total):0;return `<div class="subject-line"><b>${s.name}</b><span class="pill-bar"><i style="width:${pct}%;background:${s.color}"></i></span><span>${s.minutes} 分 · ${pct}%</span></div>`;}).join('')}
    <p class="help">来自考研页的分科用时，独立于首页打卡。</p></section></div>
    <section class="card weekly"><div class="card-h"><h3>学习周报</h3><div class="plan-actions">
    <button class="btn sm" data-week="1">上一周</button><button class="btn sm" data-week="-1" ${ui.weekOffset?'':'disabled'}>下一周</button>
    <button class="btn blue sm" id="reportExport">下载周报</button></div></div>
    <strong>${text[0]}</strong><div class="study-metrics"><div>学习时长<b>${week.minutes} 分钟</b></div><div>完成课时<b>${week.episodes} 节</b></div><div>刷题<b>${week.problems} 题次</b></div><div>计划完成率<b>${week.tasks?Math.round(week.done/week.tasks*100)+'%':'暂无计划'}</b></div></div>
    <p>${esc(text[1])}</p><p>${esc(text.at(-1))}</p></section>`;
}
document.addEventListener('click',e=>{
  const b=e.target.closest('#view-records button');
  if(!b)return;
  if(b.dataset.trend){ui.trend=b.dataset.trend;render();}
  if(b.dataset.week){ui.weekOffset=Math.max(0,(ui.weekOffset||0)+Number(b.dataset.week));render();}
  if(b.dataset.stat)document.getElementById('barLabel').textContent=b.dataset.stat;
  if(b.id==='reportExport'){
    const r=reportData();
    download('学习周报-'+r.week.start+'.md','# '+r.text.join('\n\n'),'text/markdown');
  }
});
