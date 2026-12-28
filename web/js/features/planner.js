import {ambient,adjustVolume} from './ambient-audio.js';
import {focusBar} from '../ui/focus-bar.js';
import {PLAN_SUBJECTS,togglePlanTask} from '../core/plan.js';
import { readRaw } from '../core/storage-engine.js';
import {askConfirm,openModal,closeModal} from '../ui/modal.js';
import {nextEpisode} from '../views/today.js';
import {toggleEpisode} from './episodes.js';
import {KEY} from '../core/config.js';
import {state,ui,save,dayRec,storageStatus} from '../core/store.js';
import {esc,todayStr,toast,uid} from '../core/util.js';
import {focusElapsedMs,focusSettlement} from '../core/focus-time.js';
import {render} from '../ui/shell.js';

const timerKey=KEY+'/focus';
let taskText='',duration=25;
function readTimer(){
  try{return JSON.parse(localStorage.getItem(timerKey));}catch{return null;}
}
function writeTimer(timer){
  try{
    if(timer)localStorage.setItem(timerKey,JSON.stringify(timer));
    else localStorage.removeItem(timerKey);
    return true;
  }catch{toast('无法保存计时状态，请检查本机存储','err');return false;}
}
function elapsed(t){
  return focusElapsedMs(t,Date.now());
}
function clock(t){
  const left=t?.flow?Math.floor(elapsed(t)/1000):t?Math.ceil((t.minutes*60000-elapsed(t))/1000):duration===180?0:duration*60;
  return [Math.floor(left/60),left%60].map(x=>String(x).padStart(2,'0')).join(':');
}
function interruption(){
  return '<label>打断原因<select id="interruption"><option value="">不记录</option>'+['消息通知','资料查阅','走神疲劳','外部打断'].map(v=>'<option>'+v+'</option>').join('')+'</select></label>';
}
function logBreak(){
  const reason=document.getElementById('interruption')?.value;
  if(reason){const d=dayRec(todayStr(),true);(d.interruptions??=[]).push({id:uid('pause'),reason,at:Date.now()});save();}
}
function finish(t){
  if(t.rest){writeTimer(null);render();tick();toast('休息结束');return;}
  const now=Date.now();
  const settle=focusSettlement(t,now);
  const minutes=settle.totalMinutes;
  if(!minutes){if(companion&&!companion.closed)companion.document.querySelector('header').textContent='不足一分钟，请继续计时';toast('不足一分钟，继续计时或取消本次专注');return;}
  if(storageStatus.failed || readRaw()!==storageStatus.raw){
    toast('记录有变化，请刷新后再结算','err');return;
  }
  let changed=false;
  for(const {date,mins} of settle.days.map(d=>({date:d.date,mins:d.minutes}))){
    if(mins<=0)continue;
    const d=dayRec(date,true);
    const sid=date===t.date?t.id:t.id+':'+date;
    if((d.focusSessions||[]).some(s=>s.id===sid))continue;
    d.focusSessions=[...(d.focusSessions||[]),{id:sid,minutes:mins,label:t.label||"",subject:t.subject||"",courseId:t.courseId||"",episodeId:t.episodeId||"",taskId:t.taskId||"",...(date===t.date&&Number.isFinite(t.start)&&t.start>0?{start:t.start,end:now}:{})}];
    d.minutes=Math.min(1440,(d.minutes||0)+mins);
    changed=true;
  }
  if(changed && !save())return;
  writeTimer(null);
  render();tick();
  ambient('');
  if(changed&&!document.querySelector('#modal.on'))openModal({title:'已记录 '+minutes+' 分钟 · '+(t.label||'专注'),okText:'完成',
    body:(t.episodeId||t.taskId?'<label><input type="checkbox" id="finishItem"> 标记关联任务或课时完成</label>':'')+
      '<label class="field">一句话复盘<input id="reflection" maxlength="300"></label><label>接下来<select id="restMinutes"><option value="0">结束</option><option value="5">5 分钟短休</option><option value="15">15 分钟长休</option></select></label>',
    onOk(){
      const text=document.getElementById('reflection').value.trim(),rest=Number(document.getElementById('restMinutes').value);
      if(text){const d=dayRec(todayStr(),true);d.note=[d.note,text].filter(Boolean).join('\n');}
      if(document.getElementById('finishItem')?.checked){
        if(t.taskId){togglePlanTask(state,t.planDate||t.date,t.taskId);const task=state.tasks.find(x=>x.id===t.refId);if(task)task.done=true;}
        if(t.episodeId&&state.courses.find(c=>c.id===t.courseId)?.episodes.some(e=>e.id===t.episodeId&&!e.done))toggleEpisode(t.episodeId);
      }
      if(!save())return false;
      closeModal();
      if(rest)startFocusTimer(rest,'休息',false,{rest:true});else render();
    }});
  const split=settle.days.filter(d=>d.minutes>0);
  toast(split.length>1
    ? '本次专注 '+minutes+' 分钟：'+split.map(d=>d.date.slice(5)+' '+d.minutes+' 分钟').join('、')
    : '本次专注 '+minutes+' 分钟，已计入 '+split[0].date+'（当日最多 1440 分钟）','ok');
}
function timerHTML(t){
  return '<div class="card-h"><h3>专注计时'+(t?.flow?' · 正计时':'')+'</h3><span class="hint">'+(t?(t.start?'专注中':'已暂停'):'完成自动记时')+'</span></div>'+
    '<div class="focus-time" id="focusTime">'+clock(t)+'</div>'+
    '<div class="plan-actions">'+(t?
      '<button class="btn blue" data-focus="toggle">'+(t.start?'暂停':'继续')+'</button><button class="btn primary" data-focus="finish">结束并记录</button><button class="btn ghost" data-focus="cancel">取消</button>':
      '<select aria-label="专注分钟数" id="duration">'+[5,15,20,25,45,60,90,180].map(m=>'<option '+(duration===m?'selected':'')+' value="'+m+'">'+(m===180?'正计时 · 最长 3 小时':m+' 分钟')+'</option>').join('')+'</select><button class="btn primary" data-focus="start">开始专注</button>')+
    '<button class="btn sm ghost" data-focus="sound" aria-pressed="'+!muted()+'">'+(muted()?'已静音':'提示音开')+'</button>'+
    (!t?'<select aria-label="专注科目" id="focusSubject"><option value="">跟随课程</option>'+Object.entries(PLAN_SUBJECTS).map(([k,v])=>'<option value="'+k+'">'+v.label+'</option>').join('')+'</select>':
      '<select aria-label="环境音" id="ambient"><option value="">关闭环境音</option><option value="white">白噪音</option><option value="pink">粉红噪音</option><option value="brown">棕噪音</option></select><input type="range" aria-label="音量" value="20" id="ambientVolume">')+
    (t&&window.documentPictureInPicture?'<button class="btn sm ghost" data-focus="pip">悬浮窗</button>':'')+
    '</div><div class="help">计时保留在本机，暂停/刷新不丢；跨午夜按北京时间自然日拆分时长。</div>';
}
export function startFocusTimer(minutes,label,flow=false,context={}){
  const m=flow?180:Math.max(5,Math.min(180,Math.round(Number(minutes)||25)));
  duration=flow?180:m;
  const prev=readTimer();
  if(prev){toast('已有专注计时进行中，请先在今日页结束或取消','err');return false;}
  unlockAudio();
  if(!writeTimer({...context,flow,id:uid('focus'),date:todayStr(),minutes:m,start:Date.now(),used:0,segments:[],label:String(label||'专注').slice(0,60)}))return false;
  tick();
  if(ui.view==='today')render();
  toast('已开始 '+(flow?'正计时':m+' 分钟专注')+'：'+String(label||'学习任务'),'ok');
  return true;
}
export function planner(){
  const today=todayStr(),tasks=state.tasks.filter(t=>t.date===today);
  const pending=state.tasks.filter(t=>!t.done&&t.date<today);
  const count=tasks.filter(t=>t.done).length;
  return '<div class="plan-grid"><section class="card plan-list"><div class="card-h"><h3>今日任务</h3><span class="hint">已完成 '+count+' / '+tasks.length+'</span></div>'+
    '<form id="addTask"><input id="taskTitle" aria-label="任务名称" maxlength="100" placeholder="添加一项学习任务" value="'+esc(taskText)+'" required><button class="btn blue">添加</button></form>'+
    tasks.map(t=>'<div class="plan-task" data-task="'+esc(t.id)+'"><label><input type="checkbox" '+(t.done?'checked':'')+'><span>'+esc(t.title)+'</span></label>'+
      '<button class="btn sm ghost" data-task-op="edit">编辑</button><button class="btn sm ghost" data-task-op="delete">删除</button></div>').join('')+
    (pending.length?'<button class="btn sm ghost" id="carryTasks">将之前未完成的 '+pending.length+' 项移到今天</button>':'')+
    '</section><section class="card" id="focusPanel">'+timerHTML(readTimer())+'</section></div>';
}

document.addEventListener('input',e=>{
  if(e.target.id==='taskTitle')taskText=e.target.value;
});
document.addEventListener('submit',e=>{
  if(e.target.id!=='addTask')return;
  e.preventDefault();
  const title=e.target.querySelector('input').value.trim();
  if(!title)return;
  state.tasks.push({id:uid('task'),title,date:todayStr(),done:false});
  if(save())taskText='';
  render();
});
function taskFor(el){
  return state.tasks.find(t=>t.id===el.closest('[data-task]')?.dataset.task);
}
document.addEventListener('change',e=>{
  if(e.target.id==='duration'){
    duration=Number(e.target.value);
    document.getElementById('focusTime').textContent=clock(null);
  }
  if(e.target.matches('.plan-task input')){
    const t=taskFor(e.target);
    if(t){t.done=e.target.checked;save();render();}
  }
});
document.addEventListener('click',e=>{
  const b=e.target.closest('button');
  if(!b)return;
  if(b.id==='carryTasks'){
    state.tasks.forEach(t=>{if(!t.done&&t.date<todayStr())t.date=todayStr();});
    save();render();
  }
  if(b.dataset.taskOp){
    const task=taskFor(b);
    if(!task)return;
    if(b.dataset.taskOp==='edit'){
      return openModal({title:'修改今日任务',body:'<input id="editTaskTitle" maxlength="100" aria-label="任务名称" value="'+esc(task.title)+'">',onOk(){
        const title=document.getElementById('editTaskTitle').value.trim();
        if(!title)return false;
        task.title=title;save();closeModal();render();
      }});
    }
    return askConfirm('删除这项任务？',esc(task.title),()=>{state.tasks=state.tasks.filter(t=>t!==task);save();render();});
  }
  const action=b.dataset.focus;
  if(!action)return;
  const t=readTimer();
  if(action==='pip'&&t)return openCompanion();
  if(action==='sound'){
    localStorage.setItem(timerKey+'/mute',muted()?'0':'1');
    unlockAudio();render();return;
  }
  if(action==='start'&&!t){
    const c=nextEpisode()?.course,subject=document.getElementById('focusSubject')?.value;
    return startFocusTimer(duration,subject?PLAN_SUBJECTS[subject].label:c?.title,duration===180,{subject:subject||c?.examSubject||'',courseId:subject?'':c?.id||''});
  }
  changeTimer(action,t);
});
function changeTimer(action,t){
  unlockAudio();
  if(action==='toggle'&&t){
    const now=Date.now();
    if(t.start){
      // 记录实际运行时间段；旧计时数据没有 segments，先把旧 used 固化为 legacyUsed 再追加新段。
      const base=Array.isArray(t.segments)?t:{...t,legacyUsed:Math.max(0,Number(t.used)||0),segments:[]};
      ambient("");writeTimer({...base,pausedAt:now,used:elapsed(t),segments:[...base.segments,{s:t.start,e:now}],start:0});
    }else{
      writeTimer({...t,start:now});
      if(now-t.pausedAt>300000)openModal({title:'暂停超过 5 分钟',body:interruption(),onOk(){logBreak();closeModal();}});
    }
  }
  if(action==='cancel'&&t)return askConfirm('取消本次计时？','本次时长不会记入学习记录。'+interruption(),()=>{logBreak();ambient('');
    if(readTimer()?.id===t.id){writeTimer(null);render();tick();}
  },'取消计时');
  if(action==='finish'&&t)return finish(t);
  render();tick();
}
window.addEventListener('storage',e=>{
  if(e.key===timerKey&&ui.view==='today')document.getElementById('focusPanel').innerHTML=timerHTML(readTimer());
});
function tick(){
  const timer=readTimer();
  focusBar(ui.view==='today'?null:timer,clock(timer),a=>changeTimer(a,readTimer()));
  const title=timer?(timer.start?'⏱ ':'⏸ ')+clock(timer)+' · 学习打卡':originalTitle;
  if(document.title!==title)document.title=title;
  if(!timer){companion?.close();companion=null;return;}
  if(companion&&!companion.closed)paintCompanion(timer);
  if(elapsed(timer)>=timer.minutes*60000&&alerted!==timer.id){
    alerted=timer.id;
    notifyEnd(timer);
  }
  const label=document.getElementById('focusTime');
  if(label)label.textContent=clock(timer);
  if(elapsed(timer)>=timer.minutes*60000 && !document.hidden && !document.querySelector('#modal.on') &&
      document.getElementById('cloudChoices').hidden &&
      document.getElementById('view-settings').dataset.dirty!=='yes' &&
      !document.activeElement?.matches('input,textarea,select') && !storageStatus.failed && readRaw()===storageStatus.raw)finish(timer);
}
const originalTitle=document.title;
let companion,audio,alerted;
function muted(){return localStorage.getItem(timerKey+'/mute')==='1';}
function unlockAudio(){
  try{
    if(!muted()&&window.AudioContext){
      audio??=new AudioContext();
      audio.resume().catch(()=>{});
    }
  }catch{/* 音频不可用时仍可计时 */}
}
function notifyEnd(timer){
  try{
    if(audio&&!muted())for(const delta of [0,.32]){
      const osc=audio.createOscillator(),gain=audio.createGain(),at=audio.currentTime+delta;
      osc.frequency.value=delta?660:528;
      gain.gain.setValueAtTime(0,at);
      gain.gain.linearRampToValueAtTime(.07,at+.025);
      gain.gain.exponentialRampToValueAtTime(.0001,at+.29);
      osc.connect(gain).connect(audio.destination);osc.start(at);osc.stop(at+.3);
    }
    if(window.Notification?.permission==='granted')new Notification('专注结束',{body:timer.label,tag:timer.id});
  }catch{/* 浏览器可能限制通知 */}
}
function paintCompanion(t){
  const d=companion.document,nx=nextEpisode();
  d.body.style.colorScheme=document.documentElement.dataset.theme==='light'?'light':'dark';
  d.querySelector('strong').textContent=clock(t);
  d.querySelector('header').textContent=t.label||'专注';
  d.querySelector('#pause').textContent=t.start?'暂停':'继续';
  const lesson=d.querySelector('#lesson');
  lesson.hidden=!nx;
  lesson.textContent=nx?'完成本节 · '+nx.ep.title:'';
  lesson.dataset.id=nx?.ep.id||'';
}
async function openCompanion(){
  if(companion&&!companion.closed)return companion.focus();
  try{
    const w=await window.documentPictureInPicture.requestWindow({width:320,height:196});
    companion=w;
    w.document.body.innerHTML='<style>body{background:Canvas;color:CanvasText;text-align:center;font:14px system-ui}header,#lesson{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:95%}strong{display:block;font:600 38px monospace}button{font:inherit;padding:6px 14px;border-radius:12px;border:0;margin:4px;cursor:pointer}#pause{background:#2457bc;color:white}</style><header></header><strong></strong><button id="pause"></button><button id="end">结束并记录</button><br><button id="lesson"></button>';
    w.document.querySelector('#pause').onclick=()=>changeTimer('toggle',readTimer());
    w.document.querySelector('#end').onclick=()=>changeTimer('finish',readTimer());
    w.document.querySelector('#lesson').onclick=e=>{
      const id=e.target.dataset.id;
      if(id&&nextEpisode()?.ep.id===id&&toggleEpisode(id))render();
      tick();
    };
    w.addEventListener('pagehide',()=>{if(companion===w)companion=null;});
    tick();
  }catch{toast('当前环境无法打开悬浮窗，请使用主页面计时');}
}
window.addEventListener('pagehide',()=>companion?.close());
setInterval(tick,1000);
document.addEventListener('input',e=>{
  const t=readTimer();
  if(!t?.start)return;
  const seconds=t.minutes*60-elapsed(t)/1000;
  if(e.target.id==='ambient')ambient(e.target.value,document.getElementById('ambientVolume').value,seconds);
  if(e.target.id==='ambientVolume')adjustVolume(e.target.value,seconds);
});
