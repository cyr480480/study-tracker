import {addReview} from './links.js';
import {examDate,setExamDate} from '../core/exam-date.js';
import {state,save,ui} from '../core/store.js';
import {examSubject} from '../core/config.js';
import {todayStr,shiftDay,parseday,weekdayIndex,esc,toast,uid} from '../core/util.js';
import {openModal,closeModal,askConfirm} from '../ui/modal.js';
import {render} from '../ui/shell.js';

const kinds={
  math:['错题','公式','章节练习','模考'],
  english:['背单词','阅读','真题','作文模板','错题','模考'],
  politics:['背诵','选择题','时政','错题','模考'],
  '408':['章节练习','真题','知识点','错题','模考']
};
const stages=['基础','强化','冲刺'];
const options=(list,selected)=>list.map(x=>`<option ${x===selected?'selected':''}>${esc(x)}</option>`).join('');
export function weekStart(date){
  return shiftDay(date,-((weekdayIndex(date)+6)%7));
}
export function sum(list,key){return list.reduce((n,x)=>n+(x[key]||0),0);}
function accuracy(list){
  const total=sum(list,'total');
  return total?Math.round(sum(list,'correct')*100/total)+'%':'暂无';
}
function scoreChart(logs){
  const scored=logs.filter(l=>l.score!=null).slice(0,10).reverse();
  if(!scored.length)return '';
  const max=Math.max(1,...scored.map(l=>l.score));
  return `<h4>最近成绩 · 按日期</h4><div class="spark-bars">${scored.map(e=>`<div title="${esc(e.title)}"><b>${e.score}</b><i style="height:${Math.max(2,e.score/max*70)}px"></i><small>${e.date.slice(5)}</small></div>`).join('')}</div>`;
}
export function examDashboard(subject){
  const id=subject.id,today=todayStr(),monday=weekStart(today);
  const logs=state.examLogs.filter(e=>e.subject===id).sort((a,b)=>b.date.localeCompare(a.date));
  const week=logs.filter(e=>e.date>=monday&&e.date<=today);
  const plans=state.tasks.filter(t=>t.subject===id&&t.date>=monday&&t.date<=shiftDay(monday,6)).sort((a,b)=>a.date.localeCompare(b.date));
  const target=examDate(state.settings);
  const left=target?Math.round((parseday(target)-parseday(today))/86400000):null;
  const filter=ui.examFilter?.id===id?ui.examFilter.kind:'全部';
  const list=logs.filter(e=>filter==='全部'||e.kind===filter);
  return `<section class="card exam-journal">
    <div class="card-h"><h3>本周备考</h3><button class="btn sm ghost" id="examDate">${left===null?'设置考试日期':left<0?'更新考试日期':'距考试 '+left+' 天'}</button></div>
    <div class="study-metrics"><div>分科用时<b>${sum(week,'minutes')} 分钟</b></div><div>答题正确率<b>${accuracy(week)}</b></div>
    <div>${id==='english'?'本周单词<b>'+sum(week,'words')+' 个':'待重做错题<b>'+logs.filter(x=>x.kind==='错题'&&!x.fixed).length+' 道'}</b></div>
    <div>计划完成<b>${plans.filter(t=>t.done).length} / ${plans.length}</b></div></div>
    <div class="plan-actions"><button class="btn primary" id="newExamLog">记一次学习</button><button class="btn blue" id="examPlan">安排周计划</button></div>
    ${plans.map(t=>`<div class="plan-task" data-task="${esc(t.id)}"><label><input type="checkbox" ${t.done?'checked':''}><span>${t.date.slice(5)} · ${esc(t.title)}</span></label><button class="btn sm ghost" data-task-op="edit">编辑</button><button class="btn sm ghost" data-task-op="delete">删除</button></div>`).join('')}
    ${id==='408'?'<div class="study-metrics">'+subject.topics.map(t=>`<div>${t}<b>${sum(logs.filter(e=>e.topic===t),'minutes')} 分钟</b></div>`).join('')+'</div>':''}
    ${scoreChart(logs)}
    <div class="card-h"><h3>分科记录 · ${list.length}</h3><select id="examFilter" aria-label="按类型筛选">${options(['全部',...kinds[id]],filter)}</select></div>
    <div class="journal-rows">${list.map(e=>`<details class="study-detail" data-log="${esc(e.id)}"><summary>${e.date.slice(5)} · ${esc(e.kind)} · ${esc(e.title)} ${e.fixed?'✓ 已掌握':''}</summary>
      <p>${e.date} · ${esc(e.stage)} · ${esc(e.topic)} · ${e.minutes} 分钟 ${e.words?' · '+e.words+' 词':''} ${e.total?' · '+e.correct+'/'+e.total+' 正确':''} ${e.score!=null?' · '+e.score+' 分':''}</p>
      <p class="study-note">${esc(e.note)}</p>
      ${e.kind==='错题'?`<button class="btn sm blue" data-log-op="review">加入错题中心（FSRS）</button><button class="btn sm blue" data-log-op="retry">重做 · 已练 ${1+(e.retries||0)} 次</button><button class="btn sm" data-log-op="fixed">${e.fixed?'重回错题本':'标记掌握'}</button>`:''}
      <button class="btn sm" data-log-op="edit">编辑</button> <button class="btn sm ghost" data-log-op="delete">删除</button></details>`).join('')||'<div class="help">还没有这类记录。可以记下错因、公式、真题成绩或复习收获。</div>'}</div>
    </section>`;
}
function edit(subject,old){
  const id=subject.id;
  openModal({title:subject.name+' · '+(old?'修改记录':'记一次学习'),body:`<div class="form-grid">
    <label>标题<input id="elTitle" placeholder="章节、知识点或真题年份" value="${esc(old?.title)}"></label>
    <div class="study-fields">
    <label>日期<input id="elDay" type="date" max="${todayStr()}" value="${old?.date||todayStr()}"></label>
    <label>阶段<select id="elStage">${options(stages,old?.stage)}</select></label>
    <label>类型<select id="elKind">${options(kinds[id],old?.kind)}</select></label>
    <label>方向<select id="elTopic">${options(subject.topics,old?.topic)}</select></label>
    ${[['Minutes','分科用时（分钟）'],['Score','成绩（分）'],['Correct','答对题数'],['Total','总题数'],...(id==='english'?[['Words','单词数']]:[])].map(([key,label])=>`<label>${label}<input id="el${key}" type="number" min="0" value="${old?.[key.toLowerCase()]??''}"></label>`).join('')}
    </div><label>笔记与错因<textarea id="elNote" rows="4">${esc(old?.note)}</textarea></label>
    <div class="help">分科用时只统计各科投入，不重复加入首页时长。成绩和题数可留空。</div></div>`,
    onOk(){
      const v=k=>document.getElementById('el'+k)?.value.trim()||'';
      const data={id:old?.id||uid('exam'),subject:id,title:v('Title'),date:v('Day'),kind:v('Kind'),stage:v('Stage'),topic:v('Topic'),note:v('Note'),
        words:+v('Words'),minutes:+v('Minutes'),total:+v('Total'),correct:+v('Correct'),score:v('Score')===''?null:+v('Score')};
      if(!data.title||!data.date||data.date>todayStr()||data.minutes>1440||data.correct>data.total||data.score<0||
        [data.words,data.minutes,data.total,data.correct].some(n=>!Number.isSafeInteger(n)||n<0)){
        toast('请检查标题、日期、时长和题数，答对数不能大于总数','err');return false;
      }
      if(old)Object.assign(old,data);else state.examLogs.unshift(data);
      if(!save())return false;
      ui.examFilter=null;closeModal();render();
    }});
}
document.addEventListener('change',e=>{
  if(e.target.id==='examFilter'){ui.examFilter={id:document.getElementById('view-exam').dataset.subject,kind:e.target.value};render();}
});
document.addEventListener('click',e=>{
  const b=e.target.closest('#view-exam button');
  if(!b)return;
  const s=examSubject(document.getElementById('view-exam').dataset.subject);
  if(b.id==='newExamLog')edit(s);
  if(b.id==='examDate'||b.id==='examPlan'){
    const plan=b.id==='examPlan';
    openModal({title:plan?s.name+' · 安排学习任务':'考试日期',body:`<div class="form-grid">
      <input type="date" id="examWhen" aria-label="日期" value="${plan?todayStr():esc(examDate(state.settings))}">
      ${plan?'<input id="examTask" placeholder="任务内容" maxlength="90"><div class="help">到期当天自动出现在首页。当前页面显示本周计划。</div>':'<div class="help">与首页的目标日期共用。</div>'}</div>`,onOk(){
        const date=document.getElementById('examWhen').value;
        const title=document.getElementById('examTask')?.value.trim();
        if(plan&&(!date||!title)){toast('请填写完整','err');return false;}
        if(plan)state.tasks.push({id:uid('task'),title:s.name+' · '+title,date,done:false,subject:s.id});
        else setExamDate(state.settings,date);
        if(!save())return false;closeModal();render();toast('已保存','ok');
      }});
  }
  const op=b.dataset.logOp;
  if(!op)return;
  const entry=state.examLogs.find(l=>l.id===b.closest('[data-log]').dataset.log);
  if(op==='review'&&entry?.kind==='错题'){
    const source='考研错题 · '+entry.id;
    return addReview({source,title:entry.title,subject:entry.subject,topic:entry.topic,note:entry.note},state.mistakes.find(m=>m.source===source));
  }
  if(op==='edit')return edit(s,entry);
  if(op==='delete'){
    return askConfirm('删除这条分科记录？','此操作不可撤销。',()=>{
    state.examLogs=state.examLogs.filter(l=>l!==entry);save();render();});
  }
  if(op==='fixed')entry.fixed=!entry.fixed;
  if(op==='retry')entry.retries=(entry.retries||0)+1;
  save();render();
});
