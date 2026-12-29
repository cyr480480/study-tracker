import {examDate,setExamDate} from '../core/exam-date.js';
import {lightDay} from '../features/light-day.js';
/* 智能学习计划页面：今日 / 一周 / 参数设置与真实任务联动。 */
import { state, ui, save } from '../core/store.js';
import { esc, todayStr, shiftDay, fmtDate, toast } from '../core/util.js';
import { burndown, normalizePlan, generateDayPlan, weekPlan, togglePlanTask, lockPlanTask, orderPlanTasks, planCompletion, PLAN_SUBJECTS } from '../core/plan.js';
import { startFocusTimer } from '../features/planner.js';

const ps={tab:'today',weekStart:''};
function planSettings(){return normalizePlan({...state.settings.studyPlan,examDate:examDate(state.settings)});}
function ensureWeek(){if(!ps.weekStart||ps.weekStart>todayStr()||ps.weekStart<shiftDay(todayStr(),-31))ps.weekStart=todayStr();}
function taskRow(t,date,allTasks){
  const idx=allTasks.findIndex(x=>x.id===t.id);
  const statusBadge=t.done?'<span class="tag ok">已完成</span>':t.skipped?'<span class="tag">已跳过</span>':t.locked?'<span class="tag gold">已锁定</span>':'<span class="tag blue">未开始</span>';
  return `<div class="plan-item ${t.done?'done':''} ${t.skipped?'skipped':''} ${t.locked?'locked':''}" data-plan-date="${date}" data-plan-id="${esc(t.id)}">
    <label class="plan-check"><input type="checkbox" data-plan-done="${esc(t.id)}" ${t.done?'checked':''}><span class="plan-subject" style="--c:${PLAN_SUBJECTS[t.subject]?.color||'#356ae6'}">${esc(PLAN_SUBJECTS[t.subject]?.label||t.subject)}</span></label>
    <div class="plan-main"><b>${esc(t.title)}</b><small>${statusBadge}<span>${esc(t.detail||'')}${t.skipped?' · 已跳过，不计完成':''}${t.locked?' · 已锁定':''}</span></small></div>
    <span class="plan-min">${t.minutes} 分钟</span>
    <div class="plan-ops">
      <button class="btn sm blue" data-plan-start="${esc(t.id)}" title="一键开始专注">开始</button>
      <button class="btn sm ghost" data-plan-lock="${esc(t.id)}">${t.locked?'解锁':'锁定'}</button>
      <button class="btn sm ghost" data-plan-move="-1" ${idx<=0||t.locked||allTasks[idx-1]?.locked?'disabled':''} title="上移">↑</button>
      <button class="btn sm ghost" data-plan-move="1" ${idx>=allTasks.length-1||t.locked||allTasks[idx+1]?.locked?'disabled':''} title="下移">↓</button>
      <button class="btn sm ghost" data-plan-skip="${esc(t.id)}" title="跳过/延后">${t.skipped?'恢复安排':t.type==='task'?'延后':'跳过'}</button>
    </div>
  </div>`;
}
function dayCard(plan,compact=false){
  const comp=planCompletion(plan);
  return `<section class="card plan-day ${compact?'compact':''}" data-plan-day="${plan.date}">
    <div class="card-h"><h3>${plan.date===todayStr()?'今日计划':compact?fmtDate(plan.date)+' 周'+'一二三四五六日'[new Date(plan.date+'T00:00:00Z').getUTCDay()]:fmtDate(plan.date)+' 计划'}</h3>
      <span class="hint">可用 ${plan.available} 分钟 · 已排 ${plan.used} 分钟 · 剩余 ${plan.slack} 分钟</span></div>
    ${!compact?`<div class="plan-summary-strip"><div class="plan-sum-box"><span>今日可用</span><b>${plan.available} 分钟</b></div><div class="plan-sum-box"><span>已安排</span><b>${plan.used} 分钟</b></div><div class="plan-sum-box"><span>剩余弹性</span><b>${plan.slack} 分钟</b></div></div>`:''}
    ${plan.warnings.filter(Boolean).length?`<div class="plan-warnings">${plan.warnings.filter(Boolean).map(w=>`<p role="status">⚠ ${esc(w)}</p>`).join('')}</div>`:''}
    ${plan.tasks.length?`<div class="plan-items">${plan.tasks.map(t=>taskRow(t,plan.date,plan.tasks)).join('')}</div>`:'<div class="empty">当前没有需要安排的任务或可用时间为 0</div>'}
    <div class="plan-foot"><span class="hint">完成 ${comp.done} / ${comp.total} · ${comp.pct}%</span><span class="pill-bar"><i style="width:${comp.pct}%"></i></span></div>
    ${!compact?`<details class="study-detail"><summary>安排依据</summary><p>${esc(plan.explain)}</p>${plan.allocations.length?`<p>${plan.allocations.map(a=>esc(a.subjectLabel)+' '+a.minutes+' 分钟').join(' · ')}</p>`:''}${plan.projection?`<p>考试日期 ${plan.projection.examDate}，距考试 ${plan.examDaysLeft} 天；可用总时长 ${plan.projection.capacityMinutes} 分钟，剩余课程约 ${plan.projection.remainingCourseMinutes} 分钟${plan.gapMinutes>0?`，预计缺口 ${plan.gapMinutes} 分钟`:''}。</p>`:''}</details>`:''}
  </section>`;
}
function settingsHtml(){
  const p=planSettings();
  return `<section class="card"><div class="card-h"><h3>计划参数</h3><span class="hint">保存后立即重新计算，不修改已有学习记录</span></div>
    <div class="plan-settings">
      <label>考试日期<input type="date" data-plan-set="examDate" value="${esc(p.examDate)}"></label>
      <label>每周学习天数<input type="number" data-plan-set="studyDaysPerWeek" min="1" max="7" value="${p.studyDaysPerWeek}"></label>
      <label>工作日可用（分钟）<input type="number" data-plan-set="weekdayMinutes" min="0" max="1440" value="${p.weekdayMinutes}"></label>
      <label>周末可用（分钟）<input type="number" data-plan-set="weekendMinutes" min="0" max="1440" value="${p.weekendMinutes}"></label>
      <label>每日开始<input type="time" data-plan-set="dayStart" value="${p.dayStart}"></label>
      <label>每日结束<input type="time" data-plan-set="dayEnd" value="${p.dayEnd}"></label>
      <label>每日最低（分钟）<input type="number" data-plan-set="dailyMin" min="0" max="720" value="${p.dailyMin}"></label>
      <label>每日最大（分钟）<input type="number" data-plan-set="dailyMax" min="30" max="1440" value="${p.dailyMax}"></label>
      <label>单次专注（分钟）<input type="number" data-plan-set="focusMinutes" min="5" max="120" value="${p.focusMinutes}"></label>
      <label>休息日（0=周日，可多选）<span class="plan-days">${[1,2,3,4,5,6,0].map(d=>`<label><input type="checkbox" data-plan-rest="${d}" ${p.restDays.includes(d)?'checked':''}>周${'日一二三四五六'[d]}</label>`).join('')}</span></label>
    </div>
    <div class="plan-weights"><b>每日科目目标（分钟）</b><div>${Object.entries(PLAN_SUBJECTS).map(([k,d])=>`<label>${d.label}<input type="number" min="0" max="300" data-plan-target="${k}" value="${p.targets[k]}"></label>`).join('')}</div></div>
    <p class="help">从周一开始，依次选择有空余时间的非休息日。每日时长受开始和结束时间限制。</p>
    <div class="plan-weights"><b>科目权重（0-100）</b><div>${Object.entries(PLAN_SUBJECTS).map(([k,d])=>`<label>${d.label}<input type="number" min="0" max="100" data-plan-weight="${k}" value="${p.weights[d.weightKey]}"></label>`).join('')}</div></div>
    <div class="plan-actions"><button class="btn primary" id="planSave">保存计划设置</button><span class="hint">科目目标与权重为本地透明规则；不会生成超过每日可用时间的虚假任务。</span></div>
  </section>`;
}
export function renderPlan(){
  const el=document.getElementById('view-plan');if(!el)return;
  const p=planSettings();
  ensureWeek();
  const todayPlan=generateDayPlan(state,p,todayStr());
  const html=`<div class="page-head"><div><h1>学习计划</h1><div class="sub">结合考试日期、剩余课时、到期任务与每日可用时间，按可解释规则自动安排；支持锁定、调整顺序与一键专注。</div></div>
    <div class="head-actions"><button class="btn ${ps.tab==='today'?'primary':''}" data-plan-tab="today">今日计划</button><button class="btn ${ps.tab==='week'?'primary':''}" data-plan-tab="week">一周计划</button><button class="btn ${ps.tab==='settings'?'primary':''}" data-plan-tab="settings">计划设置</button></div></div>
    ${todayPlan.examDaysLeft!==null?`<div class="plan-countdown"><b>距考试 ${todayPlan.examDaysLeft} 天</b>${todayPlan.gapMinutes>0?`<span class="tag bad">预计缺口 ${todayPlan.gapMinutes} 分钟</span>`:'<span class="tag ok">时间充足</span>'}<span class="hint">按当前参数估算，可在设置中调整</span></div>`:''}
    ${ps.tab==='settings'?settingsHtml():ps.tab==='week'?`<div class="plan-week">${weekPlan(state,p,ps.weekStart).map(d=>dayCard(d,true)).join('')}</div>`:dayCard(todayPlan)}`;
  el.innerHTML=html;
  if(ps.tab==='today')lightDay(el);
  if(ps.tab==='today')timeline(el,p,todayPlan);
}
function saveSettings(){
  const el=document.getElementById('view-plan');
  const raw={...planSettings(),weights:{...planSettings().weights},restDays:[...document.querySelectorAll('[data-plan-rest]:checked')].map(x=>Number(x.dataset.planRest))};
  for(const inp of el.querySelectorAll('[data-plan-set]')){const k=inp.dataset.planSet;raw[k]=inp.type==='number'?Number(inp.value)||0:inp.value;}
  for(const inp of el.querySelectorAll('[data-plan-weight]'))raw.weights[inp.dataset.planWeight]=Number(inp.value)||0;
  if(raw.dayEnd<=raw.dayStart){toast('结束时间必须晚于开始时间','err');return;}
  raw.targets={};
  for(const inp of el.querySelectorAll('[data-plan-target]'))raw.targets[inp.dataset.planTarget]=Math.min(300,Number(inp.value)||0);
  state.settings.studyPlan=normalizePlan(raw);
  setExamDate(state.settings,state.settings.studyPlan.examDate);
  if(!save())return;
  toast('计划设置已保存','ok');renderPlan();
}
function visibleDay(date){
  return (ps.tab==='week'&&weekPlan(state,planSettings(),ps.weekStart).find(d=>d.date===date))||generateDayPlan(state,planSettings(),date);
}
function findTask(date,id){return visibleDay(date).tasks.find(t=>t.id===id);}
document.getElementById('view-plan').addEventListener('click',e=>{
  if(ui.view!=='plan')return;
  const b=e.target.closest('button');if(!b)return;
  const d=b.dataset;
  if(d.planTab){ps.tab=d.planTab;renderPlan();return;}
  if(b.id==='planSave'){saveSettings();return;}
  const date=b.closest('[data-plan-day]')?.dataset.planDay||todayStr();
  const plan=visibleDay(date);
  if(d.planStart){
    const t=plan.tasks.find(x=>x.id===d.planStart);if(!t)return;
    const mins=planSettings().lightDate===date?20:planSettings().focusMinutes||25;
    startFocusTimer(Math.max(5,Math.min(90,t.minutes,mins)),t.title,false,{subject:t.subject,taskId:t.id,refId:t.type==='task'?t.refId:'',planDate:date});
    return;
  }
  if(d.planLock){orderPlanTasks(state,date,plan.tasks.map(t=>t.id));lockPlanTask(state,date,d.planLock,!plan.tasks.find(x=>x.id===d.planLock)?.locked);save();renderPlan();return;}
  if(d.planMove){
    const ids=plan.tasks.map(x=>x.id),i=ids.indexOf(b.closest('[data-plan-id]').dataset.planId),j=i+Number(d.planMove);
    if(i<0||j<0||j>=ids.length||plan.tasks[i].locked||plan.tasks[j].locked)return;
    [ids[i],ids[j]]=[ids[j],ids[i]];orderPlanTasks(state,date,ids);save();renderPlan();return;
  }
  if(d.planSkip){
    const t=findTask(date,d.planSkip);if(!t)return;
    if(t.type==='task'&&t.refId){const task=state.tasks.find(x=>x.id===t.refId);if(task){task.date=shiftDay(date,1);task.done=false;}}
    togglePlanTask(state,date,d.planSkip,t.type==='task'||t.skipped?false:'skipped');
    save();renderPlan();toast(t.type==='task'?'已延后到明天':t.skipped?'已恢复安排':'已跳过，不计入完成','ok');
  }
});
document.getElementById('view-plan').addEventListener('change',e=>{
  if(ui.view!=='plan')return;
  const t=e.target;
  if(t.dataset?.planDone){
    const date=t.closest('[data-plan-day]')?.dataset.planDay||todayStr();
    const plan=visibleDay(date);
    const task=plan.tasks.find(x=>x.id===t.dataset.planDone);
    togglePlanTask(state,date,t.dataset.planDone,t.checked);
    if(task?.type==='task'&&task.refId){const real=state.tasks.find(x=>x.id===task.refId);if(real)real.done=!!t.checked;}
    if(save())renderPlan();
  }
});
export { planSettings };

let showTime=false;
function timeline(el,p,plan){
  const b=burndown(state,plan.date,p.examDate),box=document.createElement('section');
  box.className='card';
  box.innerHTML='<div class="card-h"><h3>考试燃尽预测</h3><button class="btn" id="planLayout">'+(showTime?'列表':'时间轴')+'</button></div>剩余约 '+b.remaining+' 分钟（无时长按 25 分钟估算） · '+
    (!b.remaining?'已完成':!b.rate?'近 14 天无学习时长，无法预测':'近 14 天日均 '+b.rate.toFixed(1)+' 分钟 · 预计完成 '+(b.finish||'超出日期范围'))+
    (b.days&&b.horizon>0?'<svg role="img" aria-label="虚线为考试目标，实线为预测" viewBox="0 0 300 68" width="100%" height="100"><path stroke="currentColor" stroke-dasharray="4 3" fill="none" d="M4 4 L'+(4+292*b.horizon/Math.max(b.days,b.horizon))+' 64"/><path stroke="var(--java-ink)" stroke-width="2" fill="none" d="M4 4 L'+(4+292*b.days/Math.max(b.days,b.horizon))+' 64"/></svg>虚线为考试目标，实线为预测':'');
  el.querySelector('.plan-day').before(box);
  box.firstChild.onclick=()=>{showTime=!showTime;renderPlan();};
  if(!showTime)return;
  const [h,m]=p.dayStart.split(':').map(Number);
  let start=h*60+m;
  const buffer=Math.min(5,Math.floor(Math.max(0,plan.slack)/Math.max(1,plan.tasks.length-1)));
  el.querySelectorAll('[data-plan-id]').forEach((row,i)=>{
    const grip=document.createElement('button');grip.className='btn sm plan-grip';grip.disabled=plan.tasks[i].locked;
    grip.textContent='↕ '+String(Math.floor(start/60)).padStart(2,'0')+':'+String(start%60).padStart(2,'0')+(i?' · 缓冲 '+buffer+' 分钟':'');
    start+=plan.tasks[i].minutes+buffer;
    row.querySelector('.plan-main').prepend(grip);
    grip.onpointerdown=e=>grip.setPointerCapture(e.pointerId);
    grip.onpointerup=e=>{
      const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-plan-id]');
      const j=plan.tasks.findIndex(t=>t.id===target?.dataset.planId);
      if(j<0||i===j||plan.tasks.slice(Math.min(i,j),Math.max(i,j)+1).some(t=>t.locked))return;
      const ids=plan.tasks.map(t=>t.id);ids.splice(j,0,...ids.splice(i,1));orderPlanTasks(state,plan.date,ids);save();renderPlan();
    };
  });
}
