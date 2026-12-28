import {openModal,closeModal} from '../ui/modal.js';
import {state,save,dayRec} from '../core/store.js';
import {uid,todayStr,toast} from '../core/util.js';
import {upsertMistake} from '../core/mistakes.js';
import {startFocusTimer} from './planner.js';
import {render} from '../ui/shell.js';
import {openEditor} from '../views/mistakes.js';

export function capture(cmd,edit=false){
  const date=todayStr();
  if(cmd.op==='t'){closeModal();return startFocusTimer(cmd.minutes,cmd.label,cmd.flow,{subject:cmd.subject});}
  let item;
  if(cmd.op==='+')state.tasks.push({id:uid('task'),date,done:false,title:cmd.title,subject:cmd.subject});
  if(cmd.op==='log'){
    const d=dayRec(date,true);
    if((d.minutes||0)+cmd.minutes>1440)return toast('当天累计不能超过 1440 分钟','err');
    d.minutes=(d.minutes||0)+cmd.minutes;
    if(cmd.label)d.note=[d.note,cmd.label].filter(Boolean).join('\n');
  }
  if(cmd.op==='m')item=upsertMistake(state,{title:cmd.title,tags:cmd.tags,nextReviewAt:Date.now()});
  if(!save())return;
  closeModal();render();toast(cmd.preview,'ok');
  if(edit&&item)openEditor(item);
}
const routes={t:'today',p:'plan',c:'courses',m:'mistakes',a:'algo',w:'weread',l:'library',h:'health',s:'settings'};
let pending=0;
document.addEventListener('keydown',e=>{
  if(e.isComposing||e.repeat||e.altKey||e.ctrlKey||e.metaKey||e.target.closest('input,textarea,select,[contenteditable]')||document.querySelector('#modal.on,dialog[open]')){pending=0;return;}
  const key=e.key.toLowerCase();
  if(key==='?'){
    openModal({title:'快捷键速查',body:'<p>Ctrl / Cmd + K 全站搜索与快录</p><p>+ 任务 @math · t 45 高数 · t flow 算法 · log 30 复盘 · m 题目 #标签</p><p>先按 G，再按 T 今日、P 计划、C 课程、M 错题、A 算法、W 微信读书、L 资源、H 健康、S 设置。</p><p>复习时 C 逐项揭示，Space 展开，1–4 评分，Z 撤销。</p>',foot:'<button class="btn" data-act="close-modal">关闭</button>'});return;
  }
  if(Date.now()<pending&&Object.hasOwn(routes,key)){e.preventDefault();location.hash='#/'+routes[key];}
  pending=key==='g'?Date.now()+800:0;
});
document.getElementById('quickFab').onclick=()=>openModal({title:'快速记录',body:'<div class="plan-actions">'+[['t 25 ','开始专注'],['log ','记时长'],['+ ','添任务'],['m ','速记错题']].map(([prefix,name])=>'<button class="btn" data-quick="'+prefix+'">'+name+'</button>').join('')+'</div>',foot:'<button class="btn" data-act="close-modal">关闭</button>'});
document.addEventListener('click',e=>{
  const prefix=e.target.closest('[data-quick]')?.dataset.quick;
  if(!prefix)return;
  document.getElementById('siteSearch').click();
  const input=document.getElementById('siteQuery');input.value=prefix;input.dispatchEvent(new Event('input'));input.focus();
});
let swipe=null;
const modal=document.getElementById('modal');
modal.addEventListener('pointerdown',e=>{
  if(innerWidth>768||!e.isPrimary||!modal.querySelector('#reviewProgress')||e.target.closest('button,a,input,textarea,select,pre,img'))return;
  e.target.setPointerCapture?.(e.pointerId);
  swipe={x:e.clientX,y:e.clientY,id:e.pointerId};
});
modal.addEventListener('pointermove',e=>{
  if(swipe?.id!==e.pointerId)return;
  const box=modal.querySelector('.ms-detail');
  if(box)box.style.transform='translateX('+Math.max(-30,Math.min(30,(e.clientX-swipe.x)*.2))+'px)';
});
function release(e){
  if(swipe?.id!==e.pointerId)return;
  const x=e.clientX-swipe.x,y=e.clientY-swipe.y;swipe=null;
  const box=modal.querySelector('.ms-detail');if(!box)return;
  box.style.transform='';
  if(e.type==='pointercancel'||Math.abs(x)<85||Math.abs(x)<Math.abs(y)*2)return;
  if(x>0){
    const reveal=modal.querySelector('[data-ms-reveal]');
    if(reveal)reveal.click();else modal.querySelector('#skipReview')?.click();
  }else modal.querySelector('#queueUndo:not(:disabled)')?.click();
}
modal.addEventListener('pointerup',release);modal.addEventListener('pointercancel',release);
