import {reviewContext} from '../core/review/load-balance.js';
import {fsrsGrade,fsrsSettings} from '../core/review/fsrs.js';
import {reviewMistake,problemSchedule} from '../core/mistakes.js';
import {state,ui,save} from '../core/store.js';
import {esc,todayStr,toast} from '../core/util.js';
import {ALGO_HOT100} from '../core/algo-hot100.js';
import {openModal,closeModal} from '../ui/modal.js';
import {hotMatch,addHotProblem,recordSolve,renderAlgo} from '../views/algo/index.js';
import {renderSide} from '../ui/side-summary.js';

export function nextReview(p){return problemSchedule(p,state).dueDay;}
export function due(p){return problemSchedule(p,state).due;}
export function details(p){
  const logs=p.training||[];
  if(!logs.length)return '';
  return '<p class="help">详细练习 '+logs.length+' 次 · 独立完成 '+logs.filter(t=>t.result==='独立完成').length+' 次 · 总用时 '+logs.reduce((n,t)=>n+t.minutes,0)+' 分钟</p>'+logs.slice().sort((a,b)=>b.date.localeCompare(a.date)).map(t=>{
    const round=p.attempts-(p.syncAttempts||[]).length+(p.syncAttempts||[]).indexOf(t.id)+1;
    return `<details class="study-detail"><summary>第 ${round} 次 · ${t.date} · ${t.result} · ${t.minutes} 分钟</summary>
      <p>${esc(t.reason||'未填写错因')}</p>${t.code?'<pre class="draft-copy">'+esc(t.code)+'</pre>':''}
      <button class="btn sm" data-train="${esc(p.id)}" data-edit-run="${esc(t.id)}">编辑本次</button></details>`;
  }).join('');
}
export function trainingBar(hot){
  const queue=state.algo.problems.filter(due);
  return `<div class="card training-bar"><div class="card-h"><h3>间隔复习 · ${queue.length} 题</h3>
    <div class="plan-actions"><button class="btn sm blue" data-draw="weak">薄弱专项</button>
    <button class="btn sm primary" data-draw="random">随机抽题</button></div></div>
    <div class="help">${fsrsSettings(state.settings).mode==='fsrs'?'使用 FSRS 调度。未通过、看提示、独立完成分别记为重来、困难、良好。':'按不同练习日递进，间隔 1、3、7、14、30 天。看提示或未通过后次日复习。'}已掌握的题暂停提醒。</div>
    ${hot?'<div class="plan-actions hot-tools"><input id="hotFind" placeholder="题号、题名或类型" aria-label="筛选 Hot 100"><button class="btn sm" id="foldHot">全部折叠</button></div><div id="hotCount" class="hint"></div>':''}
    </div>`;
}
function train(p,h,editId){
  const prev=p?.training?.find(s=>s.id===editId);
  const title=p?.title||h.title;
  const url=p?.url||(h?'https://leetcode.cn/problems/'+h.slug+'/':'');
  let start=Date.now();
  openModal({title:(prev?'修改练习 · ':'练习 · ')+title,body:`<div class="form-grid">
    ${url?'<a class="btn blue" target="_blank" rel="noopener" href="'+esc(url)+'">打开原题 ↗</a>':''}
    ${prev?'':'<div class="plan-actions" id="practiceClock"><b>限时自测</b>'+[20,35,45].map(m=>'<button type="button" class="btn sm" data-limit="'+m+'">'+m+' 分钟</button>').join('')+'</div>'}
    <label class="field">Java 默写区<textarea id="runCode" rows="6" spellcheck="false" placeholder="在这里写下代码，保存后可在本题心得中回看">${esc(prev?.code||'')}</textarea></label>
    <label class="field">完成方式<select id="runResult">${['独立完成','看提示','未通过'].map(r=>`<option ${prev?.result===r?'selected':''}>${r}</option>`).join('')}</select></label>
    <label class="field">用时（分钟，留空按打开后的时间计算）<input type="number" id="runTime" min="0" max="1440" value="${prev?.minutes??''}"></label>
    <label class="field">错因与改进<textarea id="runReason" rows="2">${esc(prev?.reason||'')}</textarea></label>
    <div class="help">用时仅用于分析本题，避免与专注计时重复。${prev?'编辑不增加次数。':'本次将新增一次练习。'}</div></div>`,
    okText:prev?'保存修改':'记录本次练习',onOk(){
      const value=id=>document.getElementById(id).value;
      const minutes=value('runTime')===''?Math.max(1,Math.ceil((Date.now()-start)/60000)):Number(value('runTime'));
      if(!Number.isFinite(minutes)||minutes<0||minutes>1440){toast('用时范围为 0 到 1440 分钟','err');return false;}
      const run={id:prev?.id||crypto.randomUUID(),date:prev?.date||todayStr(),minutes,result:value('runResult'),reason:value('runReason'),code:value('runCode')};
      if(!p)p=addHotProblem(h);
      if(!p)return false;
      if(prev){
        Object.assign(prev,run);
        if(!save())return false;
      }else if(fsrsSettings(state.settings).mode==='fsrs'&&!p.fsrs?.paused){
        const now=Date.now(),rating=run.result==='独立完成'?'good':run.result==='看提示'?'hard':'again';
        const grade=fsrsGrade(p.fsrs?.card,rating,now,{...fsrsSettings(state.settings),...reviewContext(state)});
        if(!reviewMistake(state,'algo:'+p.id,{...run,now,fsrs:true,fsrsResult:grade})||!save())return false;
        ui.algoOpen.add('list-'+p.id);
      }else{
        (p.training??=[]).unshift(run);
        if(p.status==='review'||run.result!=='独立完成')p.status='doing';
        if(!recordSolve(p,'list-'+p.id,run.id))return false;
      }
      closeModal();renderAlgo();renderSide();toast('练习已保存','ok');
    }});
  const clock=document.getElementById('practiceClock');
  if(clock)clock.onclick=event=>{
    const minutes=Number(event.target.dataset.limit);
    if(!minutes)return;
    const input=document.getElementById('runTime');
    start=Date.now();
    clock.innerHTML='<strong></strong><button type="button" class="btn sm" id="stopPractice">结束计时</button>';
    const output=clock.querySelector('strong');
    const end=()=>{
      clearInterval(interval);
      if(!input.value)input.value=Math.min(minutes,Math.max(1,Math.ceil((Date.now()-start)/60000)));
      clock.textContent='自测结束 · 已用 '+input.value+' 分钟';
    };
    function update(){
      if(!clock.isConnected||!clock.closest('#modal.on')){clearInterval(interval);return;}
      const seconds=Math.ceil((start+minutes*60000-Date.now())/1000);
      if(seconds<=0)return end();
      output.textContent='限时自测 · '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
    }
    const interval=setInterval(update,500);
    clock.querySelector('#stopPractice').onclick=end;update();
  };
}
export function filterHot(q){
  const query=q.trim().toLowerCase();
  let count=0;
  document.querySelectorAll('.hot-group').forEach(group=>{
    let hits=0;
    group.querySelectorAll('.hot-item').forEach(item=>{
      const match=(group.dataset.group+' '+item.querySelector('.hot-title').textContent+' '+item.querySelector('.hot-seq').textContent).toLowerCase().includes(query);
      item.hidden=!match;
      if(match)hits++;
    });
    group.hidden=!hits;count+=hits;
    if(hits)group.open=true;
  });
  document.getElementById('hotCount').textContent=query?'匹配 '+count+' 道题':'';
  document.getElementById('foldHot').textContent='全部折叠';
}
document.getElementById('view-algo').addEventListener('input',e=>{if(e.target.id==='hotFind'){ui.hotQuery=e.target.value;filterHot(ui.hotQuery);}});
document.getElementById('view-algo').addEventListener('click',e=>{
  const b=e.target.closest('button');
  if(!b)return;
  const d=b.dataset;
  if(b.id==='foldHot'){
    const expand=b.textContent==='全部展开';
    document.querySelectorAll('.hot-group').forEach(g=>{g.open=expand;});
    b.textContent=expand?'全部折叠':'全部展开';
  }
  if(d.train)train(state.algo.problems.find(p=>p.id===d.train),null,d.editRun);
  if(d.trainHot){
    const h=ALGO_HOT100.find(h=>h.seq===Number(d.trainHot));
    train(hotMatch(h),h);
  }
  if(d.draw){
    const hot=ui.algoSet==='hot100' && d.draw==='random';
    const pool=hot?ALGO_HOT100:state.algo.problems.filter(p=>d.draw==='random'||due(p)||p.training?.[0]?.result && p.training[0].result!=='独立完成');
    if(!pool.length)return toast(d.draw==='weak'?'暂无薄弱题或到期题':'请先添加题目或切换到 Hot 100');
    const pick=pool[Math.floor(Math.random()*pool.length)];
    if(hot)train(hotMatch(pick),pick);else train(pick,null);
  }
});
