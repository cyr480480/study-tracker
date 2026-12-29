import {loadChunk} from '../core/chunk.js';
import {morph} from '../ui/morph.js';
import {svgStackedBar} from '../core/charts.js';
import {linkedHtml} from '../features/links.js';
import {reviewContext,diagnostics} from '../core/review/load-balance.js';
import {buildAnkiExport} from '../features/anki-export.js';
/* 统一错题中心：算法题库与自定义错题共用同一视图与复习记录。 */
import { esc, toast, todayStr, uid, dstr, shiftDay } from '../core/util.js';
import { state, ui, save } from '../core/store.js';
import { setMistakePaused, resetMistakeFsrs, undoMistakeGrade, mistakeDueInfo, allMistakes, filterMistakes, mistakeStats, patchMistake, deleteMistake, upsertMistake, reviewMistake, exportMistakesMarkdown, MISTAKE_REASONS, MISTAKE_SUBJECTS, mistakeDue } from '../core/mistakes.js';
import { fsrsSettings, fsrsGrade, fsrsPreview, fsrsRetrievability } from '../core/review/fsrs.js';
import { renderMarkdown } from '../core/markdown.js';
import { openModal, closeModal, askConfirm } from '../ui/modal.js';
import { download } from '../features/backup.js';

const root=()=>document.getElementById('view-mistakes');
const ms={
  query:'',subject:'all',chapter:'all',reason:'all',difficulty:'all',status:'all',tag:'',page:1,pageSize:20,showFilters:false,
  selected:new Set(),editing:null,revealed:new Set()
};
function all(){return allMistakes(state);}
function difficult(m){return m.fsrs?.card?.lapses>=5||m.history.filter(h=>h.result==='未通过').length>=5;}
function filtered(){
  return ms.status==='leech'?filterMistakes(all().filter(difficult),{...ms,status:'all'}):filterMistakes(all(),ms);
}
function dueList(items,rescue=false){
  const cfg=fsrsSettings(state.settings),now=Date.now();
  const done=items.reduce((n,m)=>n+m.history.filter(h=>h.date===todayStr()).length,0);
  const key=m=>{
    if(rescue||cfg.sortMode==='retrievability-desc')return -(fsrsRetrievability(m.fsrs?.card,now,cfg)??-1);
    const date=Date.parse(mistakeDueInfo(m).dueDay||todayStr());
    return cfg.sortMode==='overdueness'?(date-now)/Math.max(1,m.fsrs?.card?.scheduled_days||1):date;
  };
  const ids=items.filter(m=>mistakeDue(m)).map(m=>({id:m.id,key:key(m),wrong:m.wrongCount}))
    .sort((a,b)=>a.key-b.key||b.wrong-a.wrong).map(m=>m.id);
  return cfg.dailyReviewLimit?ids.slice(0,Math.max(0,cfg.dailyReviewLimit-done)):ids;
}
function loadPanel(records){
  const {counts,rest}=reviewContext(state);
  const next=Array.from({length:30},(_,i)=>shiftDay(todayStr(),i+1));
  const peak=Math.max(...next.map(d=>counts[d]||0));
  const target=fsrsSettings(state.settings).requestRetention;
  const hint=g=>g.pass/g.n<target?'，低于目标，可减少新题或调整保持率':'，达到目标';
  return '<details class="card"><summary>复习负荷与保持率 · 未来 30 天高峰 '+peak+' 道</summary>'+svgStackedBar(next,[{name:'到期',values:next.map(d=>counts[d]||0)}],{title:'未来 30 天 · 高峰 '+(peak?next.filter(d=>counts[d]===peak).join('、'):'暂无'),rest:next.map((d,i)=>rest.includes(new Date(d).getUTCDay())?i:-1)})+'<p>灰色为休息日。目标保持率 '+Math.round(fsrsSettings(state.settings).requestRetention*100)+'%</p>'+
    [30,90].map(days=>'<p>近 '+days+' 天非重来评分 · '+diagnostics(records,Date.now(),days).map((g,i)=>(i?'成熟卡':'年轻卡')+' '+(g.n?Math.round(100*g.pass/g.n)+'%（'+g.n+' 次）'+hint(g):'暂无评分')).join(' · ')+'</p>').join('')+'</details>';
}
function subjectLabel(id){return MISTAKE_SUBJECTS.find(s=>s[0]===id)?.[1]||id;}
function difficultyLabel(v){return v==='easy'?'简单':v==='hard'?'困难':'中等';}
function masteryLabel(v){return v==='mastered'?'已掌握':v==='review'?'待复习':v==='learning'?'学习中':'未开始';}
function filtersHtml(){
  const list=all();
  const chapters=[...new Set(list.map(m=>m.chapter).filter(Boolean))].sort();
  const tags=[...new Set(list.flatMap(m=>m.tags))].sort();
  return `<div class="ms-filters">
    <input id="msQuery" type="search" placeholder="搜索题目、知识点、解析、笔记、错因…" value="${esc(ms.query)}" aria-label="搜索错题">
    <select id="msSubject" aria-label="科目筛选"><option value="all">全部科目</option>${MISTAKE_SUBJECTS.map(([v,l])=>`<option value="${v}" ${ms.subject===v?'selected':''}>${l}</option>`).join('')}</select>
    <select id="msStatus" aria-label="掌握状态筛选">${[['all','全部状态'],['due','今日待复习'],['leech','易错难点'],['unmastered','尚未掌握'],['mastered','已掌握']].map(([v,l])=>`<option value="${v}" ${ms.status===v?'selected':''}>${l}</option>`).join('')}</select>
    <select id="msReason" aria-label="错因筛选"><option value="all">全部错因</option>${MISTAKE_REASONS.map(r=>`<option value="${esc(r)}" ${ms.reason===r?'selected':''}>${esc(r)}</option>`).join('')}</select>
    <select id="msDiff" aria-label="难度筛选">${[['all','全部难度'],['easy','简单'],['medium','中等'],['hard','困难']].map(([v,l])=>`<option value="${v}" ${ms.difficulty===v?'selected':''}>${l}</option>`).join('')}</select>
    <select id="msChapter" aria-label="章节筛选"><option value="all">全部章节</option>${chapters.map(c=>`<option value="${esc(c)}" ${ms.chapter===c?'selected':''}>${esc(c)}</option>`).join('')}</select>
    <select id="msTag" aria-label="标签筛选"><option value="">全部标签</option>${tags.map(t=>`<option value="${esc(t)}" ${ms.tag===t?'selected':''}>${esc(t)}</option>`).join('')}</select>
  </div>`;
}
function cardHtml(m,selected){
  const next=mistakeDueInfo(m).dueDay;
  const due=(difficult(m)?'<span class="tag bad">易错难点</span>':'')+(mistakeDue(m)?'<span class="tag gold">今日到期</span>':'');
  return `<article class="card ms-card ${m.mastery==='mastered'?'mastered':''}" data-key="m-${esc(m.id)}" data-ms-open="${esc(m.id)}">
    <div class="ms-card-head">
      <label class="chk-wrap" title="批量选择"><input type="checkbox" class="chk" data-ms-check="${esc(m.id)}" ${selected?'checked':''}></label>
      <div class="ms-card-main"><h3>${esc(m.title)}</h3>
        <div class="ms-badges"><span class="tag blue">${esc(subjectLabel(m.subject))}</span>${m.chapter?`<span class="tag">${esc(m.chapter)}</span>`:''}<span class="tag">${difficultyLabel(m.difficulty)}</span>${due}
          <span class="tag ${m.mastery==='mastered'?'ok':m.mastery==='review'?'gold':''}">${masteryLabel(m.mastery)}</span>
          ${m.favorite?'<span class="tag gold">★ 收藏</span>':''}${m.archived?'<span class="tag">已归档</span>':''}</div>
      </div>
    </div>
    ${m.topic?`<p class="ms-topic">知识点：${esc(m.topic)}</p>`:''}
    ${m.statement?`<p class="ms-statement">${esc(m.statement.slice(0,160))}${m.statement.length>160?'…':''}</p>`:''}
    ${m.reasons.length||m.tags.length?`<div class="ms-badges">${m.reasons.map(r=>`<span class="tag bad">${esc(r)}</span>`).join('')}${m.tags.map(t=>`<span class="tag">#${esc(t)}</span>`).join('')}</div>`:''}
    <div class="ms-card-foot"><span class="hint">${m.fsrs?.paused?'已暂停 · ':''}${m.history.length} 次复习 · 独立 ${m.independentCount} 次${next?' · 下次 '+next:''}${m.fsrs?.card?` · 稳定度 ${Number(m.fsrs.card.stability||0).toFixed(1)}`:''}</span>
      <span class="ms-card-actions"><button class="btn sm blue" data-ms-review="${esc(m.id)}">复习</button><button class="btn sm ghost" data-ms-edit="${esc(m.id)}">编辑</button></span></div>
  </article>`;
}
function renderMistakes(filterOnly = false){
  const el=root();if(!el)return;
  const records=all(),list=filtered(),stats=mistakeStats(records,todayStr());
  const today=todayStr(),week=shiftDay(today,7),month=shiftDay(today,30);
  const dates=records.map(m=>mistakeDueInfo(m).dueDay).filter(day=>day>today&&day<=month);
  const pages=Math.max(1,Math.ceil(list.length/ms.pageSize));ms.page=Math.min(pages,Math.max(1,ms.page));
  const pageItems=list.slice((ms.page-1)*ms.pageSize,ms.page*ms.pageSize);
  const results=`    <div class="ms-list">${pageItems.length?pageItems.map(m=>cardHtml(m,ms.selected.has(m.id))).join(''):'<div class="card empty">没有符合条件的错题。调整筛选，或点击「+ 添加错题」记录一道。</div>'}</div>
    ${pages>1?`<div class="ms-pager"><button class="btn sm ghost" data-ms-page="-1" ${ms.page<=1?'disabled':''}>上一页</button><span>第 ${ms.page} / ${pages} 页 · 共 ${list.length} 道</span><button class="btn sm ghost" data-ms-page="1" ${ms.page>=pages?'disabled':''}>下一页</button></div>`:''}`;
  if(filterOnly===true && el.querySelector('#msResults')){
    morph(el.querySelector('#msResults'),results);
    el.querySelector('#msAll').checked=pageItems.length>0 && pageItems.every(m=>ms.selected.has(m.id));
    return;
  }
  el.innerHTML=`<div class="page-head"><div><h1>错题中心</h1><div class="sub">统一管理各科错题、错因、复习历史与 FSRS 状态；算法题与「算法刷题」共用同一份记录。</div></div>
    <div class="head-actions"><button class="btn primary" id="msQueue">开始今日复习（${dueList(records).length} 道）</button><button class="btn" data-ai-copy>复制 AI 诊断提示词</button><button class="btn" id="msExport">导出 Markdown</button><button class="btn" id="msRandom">随机抽题</button><button class="btn primary" id="msAdd">+ 添加错题</button></div></div>
    ${loadPanel(records)}${stats.due>30?'<button class="btn" id="rescueQueue">积压较多 · 高回忆率优先</button>':''}
    <p class="help">从明天起，未来 7 天有 ${dates.filter(day=>day<=week).length} 道到期，30 天内共 ${dates.length} 道。已暂停 ${records.filter(m=>m.fsrs?.paused).length} 道。</p>
    <div class="stat-grid">
      <div class="stat"><div class="k">全部错题</div><div class="v">${stats.total}<small>道</small></div><div class="s">已归档 ${stats.archived} 道不参与复习</div></div>
      <div class="stat gold"><div class="k">今日待复习</div><div class="v">${stats.due}<small>道</small></div><div class="s">${fsrsSettings(state.settings).mode==='fsrs'?'FSRS 智能调度':'固定 1/3/7/14/30 天'}</div></div>
      <div class="stat"><div class="k">尚未掌握</div><div class="v">${stats.unmastered}<small>道</small></div><div class="s">已掌握 ${stats.mastered} 道</div></div>
      <div class="stat green"><div class="k">本周新增</div><div class="v">${stats.weekNew}<small>道</small></div><div class="s">高频错因：${stats.topReasons[0]?esc(stats.topReasons[0][0])+' '+stats.topReasons[0][1]+' 道':'暂无'}</div></div>
    </div>
    <section class="card ms-insights"><div class="card-h"><h3>薄弱知识点与高频错因</h3><span class="hint">来自真实错题记录</span></div>
      <div class="ms-insight-grid"><div><b>高频错因</b>${stats.topReasons.length?stats.topReasons.map(([r,n])=>`<span class="ms-bar"><i style="width:${Math.min(100,n*12)}%"></i><em>${esc(r)}</em><b>${n}</b></span>`).join(''):'<p class="help">暂无错因记录。</p>'}</div>
      <div><b>薄弱知识点</b>${stats.weakTopics.length?stats.weakTopics.map(([t,n])=>`<span class="ms-bar blue"><i style="width:${Math.min(100,n*12)}%"></i><em>${esc(t)}</em><b>${n}</b></span>`).join(''):'<p class="help">暂无知识点记录。</p>'}</div></div></section>
    ${filtersHtml()}
    <div class="ms-batch"><label><input type="checkbox" id="msAll" ${pageItems.length&&pageItems.every(m=>ms.selected.has(m.id))?'checked':''}> 全选本页</label>
      <span class="hint">${ms.selected.size?'已选 '+ms.selected.size+' 道':'勾选错题后可批量操作'}</span>
      ${ms.selected.size?`
      <button class="btn sm ghost" data-ms-batch="favorite">收藏</button>
      <button class="btn sm ghost" data-ms-batch="mastered">标记掌握</button>
      <button class="btn sm ghost" data-ms-batch="pause">暂停复习</button>
      <button class="btn sm ghost" data-ms-batch="resume">恢复复习</button>
      <button class="btn sm ghost" data-ms-batch="reset">重置 FSRS</button>
      <button class="btn sm ghost" data-ms-batch="archive">归档</button>
      <button class="btn sm ghost" data-ms-batch="delete">删除自定义错题</button>
      <button class="btn sm blue" data-ms-batch="anki">预览并导出 Anki</button>
      <button class="btn sm ghost" data-ms-batch="export">导出所选 Markdown</button>`:''}
    </div>
    <div id="msResults">${results}</div>`;
}
function reviewPanel(m,revealed,preview){
  const fsrsMode=fsrsSettings(state.settings).mode==='fsrs';
  const modes=fsrsMode?[['again','重来','无法独立完成'],['hard','困难','需要较多提示'],['good','良好','能够独立完成'],['easy','简单','熟练且快速完成']]:[['again','未通过','再次练习'],['hard','看提示','需要提示'],['good','独立完成','按计划推进间隔'],['easy','熟练掌握','轻松且快速完成']];
  if(m.fsrs?.paused)return '<p class="help">已暂停复习，勾选题目后可恢复。</p>';
  if(!revealed)return `<div class="ms-review-gate"><p class="help">专注复习模式：先独立思考解题思路，准备好后再展开答案与解析。</p><button class="btn primary" data-ms-reveal="${esc(m.id)}">显示答案与评分</button></div>`;
  return `<div class="ms-review-body">${m.answer?`<div class="ms-answer"><b>正确答案</b><div class="md">${renderMarkdown(m.answer)}</div></div>`:'<p class="help">还没有记录正确答案。</p>'}
    ${m.analysis?`<div class="ms-answer"><b>解析</b><div class="md">${renderMarkdown(m.analysis)}</div></div>`:''}
    ${m.note?`<div class="ms-answer"><b>个人笔记</b><div class="md">${renderMarkdown(m.note,m.url)}</div></div>`:''}
    <div class="ms-rating"><b>本次复习评分${fsrsMode?'（FSRS）':''}</b><div class="ms-rating-btns">${modes.map(([k,l,d])=>{
      const hint=preview&&preview[k]?`${preview[k].scheduledDays} 天后`:d;
      return `<button class="ms-rate-btn ms-rate-${k}" data-ms-rate="${esc(m.id)}" data-ms-rating="${k}" title="${esc(d)}"><span>${esc(l)}</span><small>${esc(hint)}</small></button>`;
    }).join('')}</div>
    <span class="hint">${fsrsMode?'根据真实 FSRS 算法计算下次间隔，可撤销上一次评分。':'当前为固定间隔模式。'}</span></div></div>`;
}
export function openDetail(id,inQueue=false){
  const m=all().find(x=>x.id===id);if(!m){toast('错题不存在','err');return;}
  const fsrs={...fsrsSettings(state.settings),...reviewContext(state)};
  let recall=null;
  try{if(m.fsrs?.card)recall=fsrsRetrievability(m.fsrs.card,Date.now(),fsrs);}catch{recall=null;}
  const preview=m.fsrs?.card&&fsrs.mode==='fsrs'?(()=>{try{return fsrsPreview(m.fsrs.card,Date.now(),fsrs);}catch{return null;}})():null;
  const body=`<div class="ms-detail" data-ms-detail="${esc(m.id)}">
    <div class="ms-badges"><span class="tag blue">${esc(subjectLabel(m.subject))}</span>${m.chapter?`<span class="tag">${esc(m.chapter)}</span>`:''}<span class="tag">${difficultyLabel(m.difficulty)}</span><span class="tag">${masteryLabel(m.mastery)}</span>${m.archived?'<span class="tag">已归档</span>':''}</div>
    <h3 class="ms-detail-title">${esc(m.title)}</h3>
    ${m.topic?`<p class="help">知识点：${esc(m.topic)}</p>`:''}
    ${m.reasons.length?`<p class="help">错因：${m.reasons.map(r=>`<span class="tag bad">${esc(r)}</span>`).join(' ')}</p>`:''}
    ${m.tags.length?`<p class="help">标签：${m.tags.map(t=>`<span class="tag">#${esc(t)}</span>`).join(' ')}</p>`:''}
    ${m.statement?`<div class="ms-detail-section"><b>题目</b><div class="md">${renderMarkdown(m.statement,m.url)}</div></div>`:''}
    ${m.myAnswer?`<div class="ms-detail-section"><b>我的答案</b><div>${renderMarkdown(m.myAnswer,m.url)}</div></div>`:''}
    ${m.source||m.url?`<p class="help">来源：${esc(m.source||'')} ${/^https?:\/\//.test(m.url)?`<a href="${esc(m.url)}" target="_blank" rel="noopener">${esc(m.url)}</a>`:''}</p>`:''}
    ${preview?`<div class="ms-fsrs-preview"><b>四种评分下次复习预览</b><div class="study-metrics">${[['again','重来'],['hard','困难'],['good','良好'],['easy','简单']].map(([k,l])=>`<div>${l}<b>${dstr(Date.parse(preview[k].due))}</b><small>${preview[k].scheduledDays} 天后 · 稳定度 ${preview[k].stability.toFixed(2)}</small></div>`).join('')}</div><p class="help">当前预计回忆率 ${recall===null?'暂无':(recall*100).toFixed(1)+'%'} · 目标保持率 ${(fsrs.requestRetention*100).toFixed(0)}% · 稳定度 ${Number(m.fsrs?.card?.stability||0).toFixed(2)} · 难度 ${Number(m.fsrs?.card?.difficulty||0).toFixed(2)} · 复习 ${m.fsrs?.card?.reps||0} 次 · 遗忘 ${m.fsrs?.card?.lapses||0} 次</p></div>`:''}
    ${linkedHtml(m)}<div id="msReviewPanel">${reviewPanel(m,ms.revealed.has(id),preview)}</div>
    <details class="study-detail"><summary>复习历史（${m.history.length} 次）</summary>${m.history.length?m.history.slice().reverse().map(h=>`<p>${h.date} · ${h.result} · ${h.minutes||0} 分钟${h.reason?' · '+esc(h.reason):''}</p>`).join(''):'<p>暂无复习记录。</p>'}</details>
  </div>`;
  if(inQueue){
    const n=session.grades.length,total=session.ids.length;
    openModal({title:'今日复习 · 第 '+(n+1)+' / '+total+' 题',
      body:'<div class="review-top">'+(session.last?'<button class="btn sm" id="queueUndo">撤销上一题</button>':'')+'<progress id="reviewProgress" style="width:100%" max="'+total+'" value="'+n+'"></progress></div>'+body,
      foot:'<button class="btn" id="skipReview">稍后复习</button>'+queueFooter(false)});
    document.getElementById('modalBody').scrollTop=0;
  }else openModal({title:'错题详情',body,foot:`<button class="btn ghost" data-ms-edit="${esc(m.id)}">编辑</button>${m.fsrs?.history?.at(-1)?.runId?`<button class="btn ghost" data-ms-undo="${esc(m.id)}">撤销上次评分</button>`:''}<button class="btn ghost" data-ms-togglefav="${esc(m.id)}">${m.favorite?'取消收藏':'收藏'}</button><button class="btn" data-act="close-modal">关闭</button>`});
  if(ms.revealed.has(id))for(const b of document.querySelectorAll('#modal .cloze'))b.setAttribute('aria-expanded','true');
}
async function rate(id,key){
  const m=all().find(x=>x.id===id);if(!m)return;
  const fsrs={...fsrsSettings(state.settings),...reviewContext(state)},now=Date.now();
  const queued=!!document.querySelector('#modal.on #reviewProgress')&&session?.ids[session.grades.length]===id;
  const before=queued?reviewSnapshot(m,todayStr()):null;
  let res;
  try{
    if(fsrs.mode==='fsrs'){
      const stored=m.fsrs||{card:null,history:[]};
      const grade=fsrsGrade(stored.card,key,now,fsrs);
      res=reviewMistake(state,id,{fsrs:true,fsrsResult:grade,now});
    }else{
      const map={again:'未通过',hard:'看提示',good:'独立完成',easy:'独立完成'};
      res=reviewMistake(state,id,map[key],{now});
    }
  }catch(e){toast('评分失败：'+e.message,'err');return;}
  if(!res||!save())return;
  if(queued){
    ms.revealed.delete(id);
    session.grades.push({key,id});
    session.last={before,after:JSON.stringify(reviewSnapshot(m,before.day)),id};
    return advance();
  }
  const next=res.mistake.fsrs?.card?.due?dstr(Date.parse(res.mistake.fsrs.card.due)):'';
  closeModal();renderMistakes();toast('已记录：'+(fsrs.mode==='fsrs'&&next?'下次复习 '+next:'复习状态已更新'),'ok');
}
function undo(id){
  const m=all().find(x=>x.id===id);if(!m||!m.fsrs?.history?.length){toast('没有可撤销的评分','err');return;}
  if(!undoMistakeGrade(state,id)){toast('缺少关联记录或已有后续练习，无法安全撤销','err');return;}
  if(!save())return;closeModal();renderMistakes();toast('已撤销上一次评分','ok');
}
export function openEditor(raw){
  const m=raw?all().find(x=>x.id===raw):null;
  const isAlgo=m?.sourceType==='algo';
  const body=`<div class="form-grid ms-form">
    <label>题目名称<input id="mfTitle" maxlength="300" value="${esc(m?.title||'')}"></label>
    <div class="study-fields">
      <label>科目<select id="mfSubject">${MISTAKE_SUBJECTS.map(([v,l])=>`<option value="${v}" ${m?.subject===v?'selected':''}>${l}</option>`).join('')}</select></label>
      <label>章节<input id="mfChapter" maxlength="120" value="${esc(m?.chapter||'')}"></label>
      <label>知识点<input id="mfTopic" maxlength="160" value="${esc(m?.topic||'')}"></label>
      <label>难度<select id="mfDiff">${[['easy','简单'],['medium','中等'],['hard','困难']].map(([v,l])=>`<option value="${v}" ${(m?.difficulty||'medium')===v?'selected':''}>${l}</option>`).join('')}</select></label>
      <label>来源<input id="mfSource" maxlength="120" value="${esc(m?.source||'')}"></label>
      <label>来源链接<input id="mfUrl" maxlength="500" value="${esc(m?.url||'')}"></label>
      <label>标签（逗号分隔）<input id="mfTags" maxlength="200" value="${esc((m?.tags||[]).join(', '))}"></label>
      <label>错因<select id="mfReasons" multiple size="5">${MISTAKE_REASONS.map(r=>`<option value="${esc(r)}" ${m?.reasons?.includes(r)?'selected':''}>${esc(r)}</option>`).join('')}</select></label>
    </div>
    <label>题目正文（支持 Markdown / 代码块）<textarea id="mfStatement" rows="4">${esc(m?.statement||'')}</textarea></label>
    <label>正确答案<textarea id="mfAnswer" rows="2">${esc(m?.answer||'')}</textarea></label>
    <label>我的答案<textarea id="mfMyAnswer" rows="2">${esc(m?.myAnswer||'')}</textarea></label>
    <label>题目解析<textarea id="mfAnalysis" rows="4">${esc(m?.analysis||'')}</textarea></label>
    <label>个人笔记<textarea id="mfNote" rows="3">${esc(m?.note||'')}</textarea></label>
    ${isAlgo?'<p class="help">这是算法题关联记录：保存会同步更新算法题库的标题、标签、解析和笔记，不会创建重复题目。</p>':'<p class="help">自定义错题会同步到本账号其他设备，并进入完整备份与 Obsidian 错题中心。</p>'}
  </div>`;
  openModal({title:m?'编辑错题':'添加错题',body,okText:'保存错题',onOk(){
    const v=id=>document.getElementById(id)?.value||'';
    const title=v('mfTitle').trim();if(!title){toast('请填写题目名称','err');return false;}
    const url=v('mfUrl').trim();if(url&&!/^https?:\/\//i.test(url)){toast('来源链接必须以 http(s):// 开头','err');return false;}
    const tags=v('mfTags').split(/[,，]/).map(x=>x.trim()).filter(Boolean).slice(0,20);
    const reasons=[...document.getElementById('mfReasons').selectedOptions].map(o=>o.value);
    const data={title,subject:v('mfSubject'),chapter:v('mfChapter').trim(),topic:v('mfTopic').trim(),difficulty:v('mfDiff'),source:v('mfSource').trim(),url,tags,reasons,statement:v('mfStatement'),answer:v('mfAnswer'),myAnswer:v('mfMyAnswer'),analysis:v('mfAnalysis'),note:v('mfNote')};
    if(m){
      if(m.sourceType==='algo'){
        patchMistake(state,m.id,{title,analysis:data.analysis,note:data.note,tags});
      }else{
        const item=state.mistakes.find(x=>x.id===m.id);if(!item)return false;
        Object.assign(item,data,{updatedAt:Date.now()});
      }
    }else upsertMistake(state,{...data,id:uid('m'),nextReviewAt:Date.now()});
    if(!save())return false;closeModal();renderMistakes();toast('错题已保存','ok');
  }});
}
async function previewCards(ids){

  const chosen=new Set(ids);
  const text=s=>esc(String(s||'')).replaceAll('\n','<br>');
  const cards=all().filter(m=>chosen.has(m.id)).map(m=>{
    if(m.sourceType==='algo'){
      const problem=state.algo.problems.find(p=>p.id===m.linkedProblemId);
      return buildAnkiExport([problem]).problems[0];
    }
    return {custom:true,id:m.id,title:m.title,tags:['学习打卡',subjectLabel(m.subject),...m.tags],
      front:'<h3>'+text(m.title)+'</h3>'+text(m.statement),
      back:[['答案',m.answer],['解析',m.analysis],['我的作答',m.myAnswer],['笔记',m.note],['错因',m.reasons.join('、')]]
        .filter(([,value])=>value).map(([label,value])=>'<h4>'+label+'</h4>'+text(value)).join('')||'暂未填写答案'};
  });
  if(!cards.length){toast('所选题目已变化，请重新选择','err');return;}
  openModal({title:'Anki 卡片预览',body:'<p>共 '+cards.length+' 张。自定义题写入「各科错题」，算法题保留原牌组。</p><div id="msCardPreview"></div>',
    foot:'<button class="btn" data-act="close-modal">取消</button><button class="btn primary" id="msApkg">下载 APKG</button>'});
  const box=document.getElementById('msCardPreview'),btn=document.getElementById('msApkg');
  function show(i){
    const card=cards[i];
    box.innerHTML='<button class="btn sm" id="msPrev">上一张</button> '+(i+1)+' / '+cards.length+' <button class="btn sm" id="msNext">下一张</button><hr>'+card.front+'<hr>'+card.back;
    box.querySelector('#msPrev').onclick=()=>show((i+cards.length-1)%cards.length);
    box.querySelector('#msNext').onclick=()=>show((i+1)%cards.length);
  }
  show(0);
  btn.onclick=async()=>{
    btn.disabled=true;
    try{
      const {buildApkg}=await loadChunk(import('../features/anki-package/builder.js'));
      const result=await buildApkg(cards,{shouldCancel:()=>!btn.isConnected,onProgress:p=>{btn.textContent=p.done+' / '+p.total;}});
      if(result.count!==cards.length)throw new Error('存在无效卡片，请检查题目');
      if(!btn.isConnected)return;
      if(!download('学习打卡-各科错题-'+todayStr()+'.apkg',new Blob([result.bytes]),'application/zip'))throw new Error('无法发起下载');
      closeModal();toast('已导出 '+result.count+' 张卡片','ok');
    }catch(e){toast(e.message,'err');}finally{btn.disabled=false;btn.textContent='下载 APKG';}
  };
}
function batch(op){
  const ids=[...ms.selected];if(!ids.length){toast('请先勾选错题','err');return;}
  if(op==='anki'){previewCards(ids).catch(e=>toast(e.message,'err'));return;}
  if(op==='export'){download('错题中心-'+todayStr()+'.md',exportMistakesMarkdown(all().filter(m=>ids.includes(m.id))),'text/markdown');return;}
  if(op==='reset'){
    askConfirm('重置 FSRS？',`将清除所选 ${ids.length} 道题的调度和评分历史，保留题目与练习记录。`,()=>{
      for(const id of ids)resetMistakeFsrs(state,id);
      if(!save())return false;
      ms.selected.clear();closeModal();renderMistakes();toast('已重置调度','ok');
    });
    return;
  }
  if(op==='delete'){
    const removable=ids.filter(id=>!id.startsWith('algo:'));
    askConfirm('删除所选自定义错题？',`将删除 ${removable.length} 道自定义错题；关联算法题不会在此删除，只会忽略。`,()=>{
      for(const id of removable)deleteMistake(state,id);
      ms.selected.clear();if(!save())return false;closeModal();renderMistakes();toast('已删除','ok');
    });
    return;
  }
  for(const id of ids){
    if(op==='pause'||op==='resume')setMistakePaused(state,id,op==='pause');
    else if(op==='favorite'){const m=all().find(x=>x.id===id);patchMistake(state,id,{favorite:!m?.favorite});}
    else if(op==='mastered')patchMistake(state,id,{mastery:'mastered'});
    else if(op==='archive')patchMistake(state,id,{archived:true});
  }
  if(!save())return;ms.selected.clear();renderMistakes();toast('已批量更新','ok');
}
function handleMistakeQuery(e){
  if(e.target.id!=='msQuery'||e.isComposing||ms.query===e.target.value)return;
  ms.query=e.target.value;
  ms.page=1;
  renderMistakes(true);
}
document.getElementById('view-mistakes').addEventListener('input',handleMistakeQuery);
document.getElementById('view-mistakes').addEventListener('compositionend',handleMistakeQuery);
document.getElementById('view-mistakes').addEventListener('change',e=>{
  const t=e.target;
  if(t.dataset?.msCheck){if(t.checked)ms.selected.add(t.dataset.msCheck);else ms.selected.delete(t.dataset.msCheck);renderMistakes();return;}
  if(t.id==='msAll'){for(const m of filtered().slice((ms.page-1)*ms.pageSize,ms.page*ms.pageSize)){if(t.checked)ms.selected.add(m.id);else ms.selected.delete(m.id);}renderMistakes();return;}
  const map={msSubject:'subject',msStatus:'status',msReason:'reason',msDiff:'difficulty',msChapter:'chapter',msTag:'tag'};
  if(map[t.id]){ms[map[t.id]]=t.value;ms.page=1;renderMistakes();}
});
for(const root of document.querySelectorAll('#view-mistakes,#modal'))root.addEventListener('click',e=>{
  if(e.target.closest('#msQueue,#rescueQueue')){
    const ids=dueList(all(),e.target.id==='rescueQueue');
    if(!ids.length)return toast('今天没有待复习的错题');
    session={ids,grades:[]};
    return advance();
  }
  if(e.target.closest('#skipReview')&&session){
    const n=session.grades.length;
    if(n+1<session.ids.length){session.ids.push(...session.ids.splice(n,1));return advance();}
    return toast('已是最后一道，请评分或退出');
  }
  if(e.target.closest('#queueUndo'))return undoLast();
  if(ui.view!=='mistakes'&&!e.target.closest('#view-mistakes,#modal.on'))return;
  const t=e.target.closest('[data-ms-open],[data-ms-review],[data-ms-edit],[data-ms-page],[data-ms-batch],[data-ms-reveal],[data-ms-rate],[data-ms-undo],[data-ms-togglefav],#msAdd,#msRandom,#msExport');
  if(!t)return;
  if(t.dataset.msOpen&&!e.target.closest('button,input,label')){openDetail(t.dataset.msOpen);return;}
  if(t.dataset.msReview){e.stopPropagation();openDetail(t.dataset.msReview);return;}
  if(t.dataset.msEdit){e.stopPropagation();openEditor(t.dataset.msEdit);return;}
  if(t.dataset.msPage){ms.page+=Number(t.dataset.msPage);renderMistakes();return;}
  if(t.dataset.msBatch){batch(t.dataset.msBatch);return;}
  if(t.dataset.msReveal){ms.revealed.add(t.dataset.msReveal);openDetail(t.dataset.msReveal,!!document.querySelector('#modal.on #reviewProgress'));return;}
  if(t.dataset.msRate){rate(t.dataset.msRate,t.dataset.msRating);return;}
  if(t.dataset.msUndo){undo(t.dataset.msUndo);return;}
  if(t.dataset.msTogglefav){const m=all().find(x=>x.id===t.dataset.msTogglefav);patchMistake(state,m.id,{favorite:!m.favorite});if(save()){openDetail(m.id);renderMistakes();}return;}
  if(t.id==='msAdd'){openEditor(null);return;}
  if(t.id==='msRandom'){const list=filtered();if(!list.length){toast('没有可抽取的错题','err');return;}openDetail(list[Math.floor(Math.random()*list.length)].id);return;}
  if(t.id==='msExport'){download('错题中心-'+todayStr()+'.md',exportMistakesMarkdown(filtered()),'text/markdown');toast('已导出 Markdown','ok');}
});
export { renderMistakes, reviewPanel };

// 只保留上一题受影响的记录。若远端或其他操作已改动这些记录，则拒绝覆盖。
let session=null;
function reviewSnapshot(m,day){
  const algo=m.sourceType==='algo';
  const item=algo?state.algo.problems.find(p=>p.id===m.linkedProblemId):state.mistakes.find(x=>x.id===m.id);
  return structuredClone({algo,day,item,record:algo?state.days[day]:undefined});
}
function queueFooter(undo=true){
  return '<span class="hint review-keys">空格 / Enter 展开 · 1–4 评分 · Z 撤销</span>'+
    (undo&&session.last?'<button class="btn ghost" id="queueUndo">撤销上一题</button>':'')+
    '<button class="btn" data-act="close-modal">结束</button>';
}
function advance(){
  renderMistakes();
  const n=session.grades.length,id=session.ids[n];
  if(id){
    ms.revealed.delete(id);
    openDetail(id,true);
  }else{
    const good=session.grades.filter(g=>['good','easy'].includes(g.key)).length;
    openModal({title:'今日复习完成',body:'<h3 id="queueSummary">共复习 '+n+' 道 · 独立率 '+Math.round(good/n*100)+'%</h3><p>独立完成 '+good+' 道，需要提示或重来 '+(n-good)+' 道。</p>',foot:queueFooter()});
  }
}
function undoLast(){
  if(!session?.last)return;
  const {id,before,after}=session.last;
  const m=all().find(x=>x.id===id);
  if(!m||JSON.stringify(reviewSnapshot(m,before.day))!==after)return toast('记录已有变化，无法安全撤销','err');
  const list=before.algo?state.algo.problems:state.mistakes;
  const index=list.findIndex(x=>x.id===before.item.id);
  if(index<0)return;
  list[index]=structuredClone(before.item);
  if(before.algo){
    if(before.record)state.days[before.day]=structuredClone(before.record);
    else delete state.days[before.day];
  }
  if(!save())return;
  session.last=null;session.grades.pop();advance();
}
document.addEventListener('keydown',e=>{
  const panel=document.querySelector('#modal.on');
  if(!panel?.querySelector('#msReviewPanel,#queueSummary')||e.ctrlKey||e.altKey||e.metaKey||e.isComposing||e.target.closest('input,textarea,select,[contenteditable]'))return;
  let btn;
  if(e.key.toLowerCase()==='c'){document.querySelector('#modal.on .cloze[aria-expanded=false]')?.click();return;}
  if(e.key===' '||e.key==='Enter')btn=panel.querySelector('[data-ms-reveal]');
  if(/^[1-4]$/.test(e.key))btn=panel.querySelectorAll('[data-ms-rate]')[Number(e.key)-1];
  if(e.key.toLowerCase()==='z')btn=panel.querySelector('#queueUndo,[data-ms-undo]');
  if(btn){e.preventDefault();if(!e.repeat)btn.click();}
});
new MutationObserver(()=>{
  if(!document.querySelector('#modal.on #reviewProgress,#modal.on #queueSummary'))session=null;
}).observe(document.getElementById('modal'),{attributes:true,attributeFilter:['class']});
