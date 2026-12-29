import {remoteRead} from '../core/remote-cache.js';
import {state,save,dayRec} from '../core/store.js';
import {todayStr,shiftDay,copyText,toast,uid,esc} from '../core/util.js';
import {allMistakes,upsertMistake} from '../core/mistakes.js';
import {rangeStats} from '../core/study-time.js';
import {generateDayPlan} from '../core/plan.js';
import {openModal,closeModal} from '../ui/modal.js';
import {render} from '../ui/shell.js';

function top(list){
  const map=new Map();
  for(const x of list.filter(Boolean))map.set(x,(map.get(x)||0)+1);
  return [...map].sort((a,b)=>b[1]-a[1]).slice(0,5).map(([k,n])=>k+' '+n+' 次').join('、')||'暂无记录';
}
async function diagnosis(button){
  const date=todayStr(),start=shiftDay(date,-6);
  const stats=rangeStats(state,start,date),items=allMistakes(state).filter(m=>!m.archived);
  const plan=generateDayPlan(state,state.settings.studyPlan,date);
  const rows=await remoteRead('/api/health').then(r=>r.json()).catch(()=>null);
  button.textContent=Array.isArray(rows)?'复制 AI 诊断提示词':'健康记录暂不可用 · 重试复制';
  const sleep=(Array.isArray(rows)?rows:[]).filter(x=>x.day>=start&&x.day<=date&&Number.isFinite(x.sleep)&&x.sleep>0);
  const text=['请根据以下真实记录给出下周复习建议和两道变式题，说明数据缺口，不做医学判断。题目用二级标题分为题目、正确答案、解析、知识点、错因、标签。',
    start+' 至 '+date+' 共记录 '+stats.minutes+' 分钟，其中专注 '+stats.focusMinutes+' 分钟。',
    '错题库高频错因 '+top(items.flatMap(m=>m.reasons)),'知识点分布 '+top(items.map(m=>m.topic)),
    '预计考试时间缺口 '+(plan.projection?plan.gapMinutes+' 分钟':'未设置或不可用'),
    '睡眠均值 '+(sleep.length?(sleep.reduce((a,b)=>a+b.sleep,0)/3600/sleep.length).toFixed(1)+' 小时（'+sleep.length+' 天）':'暂无数据')].join('\n');
  await copyText(text);
}
export function bookmark(){
  const target=JSON.stringify(location.origin+'/#/capture?');
  const script='javascript:(()=>{window.open('+target+'+new URLSearchParams({title:document.title,url:location.href,quote:String(window.getSelection()).slice(0,4000)}),"_blank","noopener,noreferrer")})()';
  return '<a class="btn" draggable="true" title="拖到浏览器书签栏，在目标网页点击使用" id="captureBookmark" href="'+esc(script)+'">一键剪藏书签</a>';
}
export function clipRoute(){
  if(!location.hash.startsWith('#/capture?'))return;
  const p=new URLSearchParams(location.hash.slice(10));
  history.replaceState(null,'','#/today');
  let link;
  try{link=new URL(p.get('url'));}catch{return toast('剪藏地址无效','err');}
  if(!['http:','https:'].includes(link.protocol)||link.username||link.password)return toast('只支持普通网页地址','err');
  const url=link.href,slug=/^(?:www\.)?leetcode\.(?:cn|com)$/.test(link.hostname)&&link.pathname.match(/^\/problems\/([\w-]+)/)?.[1];
  const title=(p.get('title')||'').split(/\s+-\s+力扣/)[0].slice(0,250)||slug||link.hostname,quote=(p.get('quote')||'').slice(0,4000);
  openModal({title:'网页剪藏',body:'<p>'+esc(title)+'</p><p>'+esc(url)+'</p><blockquote>'+esc(quote)+'</blockquote><select id="clipWhere"><option value="library">资源库</option><option value="mistake">错题草稿</option><option value="algo" '+(slug?'selected':'')+'>算法题库</option><option value="today">今日笔记</option></select>',okText:'保存剪藏',onOk(){
    const target=document.getElementById('clipWhere').value;
    if(target==='today'){const d=dayRec(todayStr(),true);d.note=[d.note,title,url,quote].filter(Boolean).join('\n');}
    if(target==='library')state.resources.unshift({id:uid('r'),title,url,note:quote,cat:'site',createdAt:Date.now()});
    if(target==='mistake')upsertMistake(state,{title,url,statement:quote});
    if(target==='algo')state.algo.problems.push({id:uid('p'),title,url:slug?link.origin+'/problems/'+slug+'/':url,statement:quote,platform:slug?'leetcode':'other',status:'todo',difficulty:'',tags:[],analysis:'',note:'',attempts:0,training:[],practiceNotes:[],syncAttempts:[],createdAt:Date.now()});
    if(!save())return false;
    closeModal();render();toast('剪藏已保存','ok');
  }});
}
document.addEventListener('click',e=>{
  if(e.target.closest('[data-ai-copy]'))diagnosis(e.target.closest('[data-ai-copy]')).catch(()=>toast('复制失败，请检查剪贴板权限','err'));
  if(e.target.closest('#captureBookmark')){e.preventDefault();toast('请拖到浏览器书签栏，再到目标网页使用');}
});
