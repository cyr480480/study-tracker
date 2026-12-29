import {quickCapture} from '../core/quick-capture.js';
import {capture} from './shortcuts.js';
import {startFocusTimer} from './planner.js';
import {nextEpisode} from '../views/today.js';
import {runFullBackup} from './backup/index.js';
import {commandPages} from '../core/commands.js';
/* 全站中文搜索：Ctrl/Cmd+K，n-gram 倒排索引按需构建，结果按模块分组、高亮、键盘选择、搜索历史。 */
import { state, ui } from '../core/store.js';
import { ALGO_HOT100 } from '../core/algo-hot100.js';
import { allMistakes,mistakeDue } from '../core/mistakes.js';
import { esc } from '../core/util.js';
import { openModal, closeModal, openDay } from '../ui/modal.js';
import { render } from '../ui/shell.js';
import { combineIndexes, buildAsync, buildSearchIndex, searchIndex, highlightHtml, snippetAround } from '../core/search/index.js';
import { loadLessons, lessonDocs } from '../views/hot-lesson.js';
import { wereadSearchDocs } from '../views/weread/index.js';
let hotIndex,readingIndex,studyIndex;
import { searchRecentKey } from '../core/account-scope.js';

if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
// V18.2 P0-04：搜索索引、搜索历史与进行中的构建按当前账号隔离；切换账号后旧索引必须失效。
const searchAccount=()=>document.documentElement.dataset.account||'';
const recentKey=()=>searchRecentKey(searchAccount());
let index=null,indexVersion=0,indexAccount='',localStale=true,fullStale=true,fullReady=false,building=null,active=0,flat=[],lastQuery='',debounce=null;
function ensureAccountScope(){
  const ac=searchAccount();
  if(indexAccount===ac)return false;
  readingIndex=studyIndex=null;indexAccount=ac;index=null;indexVersion++;localStale=true;fullStale=true;fullReady=false;building=null;flat=[];lastQuery='';
  return true;
}
function recent(){try{return JSON.parse(localStorage.getItem(recentKey())||'[]').filter(x=>typeof x==='string').slice(0,8);}catch{return [];}}
function pushRecent(q){const item=String(q||'').trim();if(!item)return;try{const list=[item,...recent().filter(x=>x!==item)].slice(0,8);localStorage.setItem(recentKey(),JSON.stringify(list));}catch{/* 忽略 */}}
function clearRecent(){try{localStorage.removeItem(recentKey());}catch{/* 忽略 */}}
function jumpAlgoProblem(p){
  Object.assign(ui,{algoSet:'mine',algoQuery:p.title,algoTag:'',algoDiff:'all',algoStatus:'all'});
  ui.algoOpen.add('list-'+p.id);
}
function localItems(){
  const items=[];
  const add=(type,title,body,route,select,extra={})=>items.push({type,title:String(title||''),body:[body||''].join(' '),route,select,...extra});
  for(const c of state.courses||[]){
    add('课程',c.title,[c.note,c.url].join(' '),'courses',()=>{ui.courseTab=c.archived?'history':'active';ui.courseQuery=c.title;},{subject:c.examSubject,updatedAt:c.createdAt});
    for(const e of c.episodes||[])add('课时',e.title,[c.title,e.note].join(' '),'courses',()=>{ui.courseTab=c.archived?'history':'active';ui.courseQuery=e.title;ui.openNotes[e.id]=true;}, {episodeId:e.id});
    for(const e of c.episodes||[]){if(e.note)add('课时笔记',e.title+' · 笔记',[c.title,e.note].join(' '),'courses',()=>{ui.courseTab=c.archived?'history':'active';ui.courseQuery=e.title;ui.openNotes[e.id]=true;}, {episodeId:e.id});}
  }
  for(const p of state.algo?.problems||[])add('题库',p.title,[p.note,p.statement,p.analysis,...(p.tags||[]),...(p.practiceNotes||[]).map(n=>n.note),...(p.training||[]).map(t=>[t.reason,t.code].join(' '))].join(' '),'algo',()=>jumpAlgoProblem(p),{tags:p.tags,subject:'algo',status:p.status,updatedAt:p.createdAt});
  for(const m of allMistakes(state))add('错题中心',m.title,[m.subject,m.chapter,m.topic,m.statement,m.analysis,m.note,m.answer,m.myAnswer,...m.tags,...m.reasons].join(' '),'mistakes',()=>{},{subject:m.subject,tags:m.tags,status:mistakeDue(m)?'到期':m.mastery,updatedAt:m.updatedAt});
  for(const [date,d] of Object.entries(state.days||{}))if(d)add('每日笔记',date,d.note,'',()=>openDay(date));
  for(const t of state.tasks||[])add('任务',t.title,[t.date,t.subject||''].join(' '),'plan',()=>{ui.view='plan';});
  for(const e of state.examLogs||[])add('考研',e.title,[e.kind,e.note,e.topic,e.date].join(' '),'exam?subject='+e.subject,()=>{ui.examFilter=null;});
  for(const r of state.resources||[])add('资源',r.title||r.fileName||'资源',[r.note,r.url,r.folderName].join(' '),'library',()=>{ui.libQuery=r.title||'';ui.libCat='all';});
  return items;
}
async function hotItems(){
  const items=[];
  for(const h of ALGO_HOT100)addDocs(items,'Hot 100',h.no+'. '+h.title,h.group+' '+(h.topic||''),'algo',()=>{ui.algoSet='hot100';ui.hotQuery=h.title;}, {hotSeq:h.seq});

  // Hot 100 内置题解：按需加载动态 chunk 后索引完整解析与 Java 代码（不阻塞首屏）。
  try{
    await loadLessons();
    for(const h of ALGO_HOT100){
      let docs=null;try{docs=lessonDocs(h);}catch{/* 没有内置讲解的题目 */ }
      if(docs)addDocs(items,'Hot 100 题解',h.no+'. '+h.title,[docs.statement,docs.analysis,docs.code].join(' '),'algo',()=>{ui.algoSet='hot100';ui.hotQuery=h.title;ui.algoDocEdit={seq:h.seq,editing:false};}, {hotSeq:h.seq});
    }
  }catch{/* 忽略题解索引失败 */ }
  return items;
}
async function readingItems(){
  const items=[];
  try{
    const wr=await wereadSearchDocs();
    for(const d of wr)addDocs(items,d.type,d.title,d.body,d.route,()=>{},{bookIndex:d.bookIndex,role:d.role});
  }catch{/* 忽略 */ }
  return items;
}
function addDocs(items,type,title,body,route,select,extra={}){items.push({type,title:String(title||''),body:String(body||''),route,select,...extra});}
function ensureLocal(){
  ensureAccountScope();
  if(localStale||!index){const items=localItems();
    studyIndex=items.length<=1000?buildSearchIndex(items):null;
    index=combineIndexes([studyIndex,hotIndex,readingIndex].filter(Boolean));localStale=false;fullStale=true;fullReady=false;}
  return index;
}
async function ensureIndex(){
  ensureAccountScope();
  if(!fullStale&&fullReady&&index)return index;
  if(building)return building;
  const version=indexVersion,builtFor=searchAccount();
  building=(async()=>{
    const box=document.getElementById('siteResults');
    if(box&&!localStale&&!box.childElementCount)box.innerHTML='<p class="help">正在建立全站索引（含 Hot 100 题解、微信读书）…</p>';
    const started=performance.now();
    const [study,hot,reading]=await Promise.all([studyIndex||buildAsync(localItems()),
      hotIndex||hotItems().then(buildAsync),readingIndex||readingItems().then(buildAsync)]);
    const idx=combineIndexes([study,hot,reading]);idx.buildMs=Math.round(performance.now()-started);
    // 构建期间学习数据或账号若已变化，不把旧索引标记为最新；保留本地即时索引，下次输入再重建。
    if(version!==indexVersion||builtFor!==searchAccount()){fullStale=true;fullReady=false;return index||idx;}
    studyIndex=study;hotIndex=hot;readingIndex=reading;
    index=idx;localStale=false;fullStale=false;fullReady=true;return idx;
  })().catch(e=>{fullStale=true;fullReady=false;const box=document.getElementById('siteResults');if(box)box.innerHTML='<p class="wr-error-line" role="alert">索引建立失败：'+esc(e.message)+'</p>';throw e;}).finally(()=>{building=null;});
  return building;
}
function typeOrder(t){return ['课程','课时','课时笔记','题库','Hot 100','Hot 100 题解','错题中心','每日笔记','任务','计划','考研','资源','微信读书','Obsidian'].indexOf(t);}
function paintResults(q){
  const quick=document.getElementById('quickCommands');
  if(quick)quick.hidden=!!q;
  const box=document.getElementById('siteResults');if(!box)return;
  const cmd=quickCapture(q);
  if(cmd){
    flat=[];box.innerHTML='<button class="btn primary" data-execute>'+esc(cmd.preview)+'</button>'+(cmd.op==='m'?'<button class="btn" data-edit-quick>添加并补全</button>':'');return;
  }
  const res=searchIndex(index,q,{limit:120});flat=[];
  const recentList=recent();
  let head=`<div class="ms-search-meta"><span>${q?`找到 ${res.total} 条`:`共 ${index.docs.length} 条可搜索内容，输入关键词开始`}</span>${res.total>120?'<span class="hint">仅显示前 120 条</span>':''}<button type="button" class="btn sm ghost" id="siteClearRecent" ${recentList.length?'':'hidden'}>清空搜索历史</button></div>${q?'':(recentList.length?`<div class="ms-recent"><b>最近搜索</b>${recentList.map(x=>`<button type="button" class="algo-chip" data-recent="${esc(x)}">${esc(x)}</button>`).join('')}</div>`:'<p class="help">支持课程、课时、笔记、题库、Hot 100 题解、错题中心、任务、资源、微信读书已缓存笔记。中文按 n-gram、英文不区分大小写，多个关键词用空格分隔。</p>')}`;
  res.groups.sort((a,b)=>typeOrder(a.type)-typeOrder(b.type));
  const query=q.replace(/^>/,'').trim().toLowerCase();
  const commands=!q||q.startsWith('>');
  if(commands)res.groups=[];
  const pages=commandPages(query,commands);
  if(pages.length)res.groups.unshift({type:'页面直达',items:pages});
  if(commands){
    const actions=[
      ['开始 25 分钟专注',()=>startFocusTimer(25)],
      ['开始 45 分钟专注',()=>startFocusTimer(45)],
      ['开启正计时',()=>startFocusTimer(180,'自由专注',true)],
      ['记录今日学习时长',()=>jump('today',()=>document.getElementById('logMinutes')?.focus())],
      ['开始今日错题连续复习',()=>jump('mistakes',()=>document.getElementById('msQueue')?.click())],
      ['定位当前课程下一节',()=>{
        ui.courseTab='active';ui.courseQuery='';
        jump('courses',()=>{
          const id=nextEpisode()?.course.id;
          const list=[...document.querySelectorAll('#view-courses .ep-list')].find(el=>el.dataset.cid===id);
          list?.closest('.chapters').querySelector('[data-ep-mode="next"]')?.click();
        });
      }],
      ['切换浅色/深色主题',()=>document.getElementById('topThemeToggle').click()],
      ['立即与云端同步',()=>document.getElementById('syncNow').click()],
      ['下载完整 ZIP 备份',()=>runFullBackup()]
    ].filter(([label])=>label.toLowerCase().includes(query)).map(([title,run])=>({title,run,body:'',type:'操作'}));
    if(actions.length)res.groups.unshift({type:'快捷操作',items:actions});
  }
  if(commands||pages.length){
    const total=res.groups.reduce((sum,g)=>sum+g.items.length,0);
    head=head.replace(/<span>[^<]*<\/span>/,'<span>'+total+' 项 · 输入 &gt; 查看快捷操作</span>');
  }
  if(!res.groups.length){box.innerHTML=head+'<div class="empty">没有找到匹配「'+esc(q)+'」的内容。</div>';return;}
  let idx=0,html=head;
  for(const g of res.groups){
    html+=`<section class="ms-hit-group"><h4>${esc(g.type)} <span class="hint">${g.items.length}</span></h4>`;
    for(const item of g.items){
      const n=idx++;const bodySnippet=snippetAround(item.body,q,110);
      html+=`<button type="button" class="study-hit ms-hit ${n===active?'on':''}" data-hit="${n}" role="option" aria-selected="${n===active}"><span class="tag blue">${esc(item.type)}</span> <b>${highlightHtml(item.title,q)}</b><small>${highlightHtml(bodySnippet,q)}</small></button>`;
    }
    html+='</section>';
  }
  box.innerHTML=html;
  flat=res.groups.flatMap(g=>g.items);
}
function jump(route,after){
  location.hash='#/'+route;
  render();
  requestAnimationFrame(()=>requestAnimationFrame(after));
}
function chooseHit(i){
  const item=flat[i];if(!item)return;
  const input=document.getElementById('siteQuery');if(input&&input.value.trim())pushRecent(input.value.trim());
  closeModal();
  if(item.run)return item.run();
  try{item.select?.();}catch{/* 忽略 */}
  if(item.route){location.hash='#/'+item.route;render();}
  if(item.type==='微信读书'&&item.bookIndex!=null){
    setTimeout(()=>{
      const slot=document.querySelector('#view-weread .wr-slot[data-index="'+item.bookIndex+'"]');
      if(slot)slot.click();
      else setTimeout(()=>document.querySelector('#view-weread .wr-slot[data-index="'+item.bookIndex+'"]')?.click(),350);
    },180);
  }else if(item.route===undefined||item.route===''){
    if(item.select)setTimeout(()=>{try{render();}catch{/* 忽略 */}},20);
  }else if(item.type==='Hot 100 题解'&&item.hotSeq!=null){
    setTimeout(()=>document.querySelector('.hot-item .hot-preview')?.scrollIntoView({block:'center'}),160);
  }
}
function openSearch(){
  if(document.querySelector('#modal.on'))return;
  ensureAccountScope();
  active=0;lastQuery='';
  openModal({title:'全站搜索 · Ctrl / Cmd + K',body:'<div class="ms-search-box"><input type="search" id="siteQuery" autocomplete="off" spellcheck="false" placeholder="输入 > 执行操作，或搜索课程、笔记、错题…" aria-label="全站搜索关键词"><span class="ms-kbd">↑↓ 选择 · Enter 跳转 · Esc 关闭</span></div><div id="quickCommands" class="plan-actions"><button class="btn" data-start-now>开始 25 分钟专注</button><button class="btn" data-quick="log ">快速补记时长</button><button class="btn" data-quick="+ ">添加今日任务</button><button class="btn" data-quick="m ">速记一道错题</button></div><div id="siteResults"  role="listbox" aria-label="搜索结果"><p class="help">正在准备搜索…</p></div>',foot:'<button class="btn" data-act="close-modal">关闭</button>'});
  document.querySelector("[data-start-now]").onclick=()=>capture(quickCapture("t 25"));
  ensureLocal();paintResults('');
  ensureIndex().then(()=>{if(lastQuery)paintResults(lastQuery);else paintResults('');}).catch(()=>{});
  const input=document.getElementById('siteQuery');
  input.oncompositionend=()=>input.oninput({});
  input.oninput=e=>{if(e.isComposing)return;lastQuery=input.value.trim();active=0;ensureLocal();paintResults(lastQuery);clearTimeout(debounce);debounce=setTimeout(async()=>{try{await ensureIndex();if(document.getElementById('siteQuery')?.value.trim()===lastQuery)paintResults(lastQuery);}catch{/* 已显示错误 */ }},60);};
  input.onkeydown=e=>{
    if(e.isComposing||e.keyCode===229){e.stopPropagation();return;}
    if(e.key==='Enter'&&quickCapture(input.value)){e.preventDefault();capture(quickCapture(input.value),e.shiftKey);return;}
    if(e.key==='ArrowDown'&&flat.length){e.preventDefault();active=(active+1)%flat.length;paintResults(lastQuery);document.querySelector('.ms-hit.on')?.scrollIntoView({block:'nearest'});}
    else if(e.key==='ArrowUp'&&flat.length){e.preventDefault();active=(active-1+flat.length)%flat.length;paintResults(lastQuery);document.querySelector('.ms-hit.on')?.scrollIntoView({block:'nearest'});}
    else if(e.key==='Enter'&&flat.length){e.preventDefault();chooseHit(active);}
    else if(e.key==='Escape'){e.preventDefault();closeModal();}
  };
}
document.getElementById('siteSearch').onclick=openSearch;
document.addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();openSearch();}
});
document.addEventListener('click',e=>{
  const b=e.target.closest('#siteResults button');
  if(!b)return;
  if(b.hasAttribute('data-execute')||b.hasAttribute('data-edit-quick'))return capture(quickCapture(document.getElementById('siteQuery').value),b.hasAttribute('data-edit-quick'));
  if(b.id==='siteClearRecent'){clearRecent();paintResults(lastQuery);return;}
  if(b.dataset.recent){const input=document.getElementById('siteQuery');input.value=b.dataset.recent;lastQuery=input.value.trim();input.focus();ensureIndex().then(()=>paintResults(lastQuery));return;}
  if(b.dataset.hit!=null){chooseHit(Number(b.dataset.hit));return;}
});
function markSearchStale(){studyIndex=null;ensureAccountScope();indexVersion++;localStale=true;fullStale=true;fullReady=false;building=null;}
window.addEventListener('weread-updated',()=>{readingIndex=null;markSearchStale();});
window.addEventListener('study-saved',markSearchStale);
window.addEventListener('storage',markSearchStale);
window.addEventListener('study-installed',markSearchStale);
window.addEventListener('study-account-changed',e=>{
  markSearchStale();
  const logout=!e.detail?.to;
  if(logout)localStorage.removeItem('study-tracker/last-account');
  navigator.serviceWorker?.controller?.postMessage({type:'CLEAR_SHELL_CACHE',logout});
});

// V16-05：账号切换（data-account 变化）时自动作废旧索引、清空搜索历史视图与进行中的异步构建。
if(typeof MutationObserver!=='undefined'&&typeof document!=='undefined'&&document.documentElement){
  let lastAccount=searchAccount();
  new MutationObserver(()=>{
    const ac=searchAccount();
    if(ac===lastAccount)return;
    const from=lastAccount;lastAccount=ac;
    markSearchStale();
    if(typeof window!=='undefined'&&typeof CustomEvent==='function')window.dispatchEvent(new CustomEvent('study-account-changed',{detail:{from,to:ac}}));
  }).observe(document.documentElement,{attributes:true,attributeFilter:['data-account']});
}
