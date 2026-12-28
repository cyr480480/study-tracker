import {state} from '../core/store.js';
import {addReview} from '../features/links.js';
import {esc} from '../core/util.js';
import {ui} from '../core/store.js';
import {parseAnkiSnapshot, conservation} from '../core/anki-model.js';

const root=document.getElementById('view-anki');
const cn=ms=>new Date(Number(ms)+28800000).toISOString().slice(0,16).replace('T',' ');
const sum=xs=>(xs||[]).reduce((a,b)=>a+(Number(b)||0),0);
const num=n=>Number(n||0).toLocaleString('zh-CN');
function duration(ms){
  const s=Math.round((Number(ms)||0)/1000);
  return (s>=3600?Math.floor(s/3600)+' 小时 ':'')+(s>=60?Math.floor(s/60)%60+' 分 ':'')+s%60+' 秒';
}
const durationHtml=time=>duration(time).replace(/(\d+) (小时|分|秒)/g,'<span class="anki-unit">$1 $2</span>');
const states=['新卡','学习中','复习阶段','重学中','暂停','搁置'];
const grades=['重来','困难','良好','简单'];
const gradeColors=['#e47b76','#efad45','#4175e6','#2ab596'];
const palette=['#8a9db8','#458ced','#19ab91','#ad80ea','#efad58','#9ca3af'];
let tree=[],index=0,date='',query='',loaded=0,busy=false,failed=false,stamp=0,dates=[],unassigned=null,check=null,_snapshot=null;
let showEmpty=false,recentOnly=false,sortBy='answers';
function build(data){
  _snapshot=data;
  const old=JSON.stringify(tree[index]?.path);
  tree=[];stamp=data?.collected||0;unassigned=null;check=null;
  if(!data)return;
  const parsed=parseAnkiSnapshot(data);unassigned=parsed.unassigned;check=conservation(data);
  function node(path){
    const item={path,id:tree.length,counts:[0,0,0,0,0,0],children:new Map(),days:new Map()};
    tree.push(item);return item;
  }
  const all=node([]);
  for(const d of parsed.decks){
    let current=all;const chain=[all];
    for(const name of d.path){
      if(!current.children.has(name))current.children.set(name,node([...current.path,name]));
      current=current.children.get(name);chain.push(current);
    }
    for(const item of chain){
      d.counts.forEach((n,i)=>{item.counts[i]+=n;});
      for(const [day,...values] of d.days){
        if(!item.days.has(day))item.days.set(day,[0,0,0,0,0,0]);
        const row=item.days.get(day);values.forEach((v,i)=>{row[i]+=v;});
      }
    }
  }
  // 根汇总纳入历史未归属统计：可归属 + 独立历史 = 全部有效，不在任何具体牌组中伪造归属。
  if(unassigned.found){
    unassigned.counts.forEach((n,i)=>{all.counts[i]+=n;});
    for(const row of unassigned.days){
      if(!all.days.has(row.day))all.days.set(row.day,[0,0,0,0,0,0]);
      const target=all.days.get(row.day);
      target[1]+=row.time;row.ratings.forEach((v,i)=>{target[2+i]+=v;});
    }
  }
  index=Math.max(0,tree.findIndex(t=>JSON.stringify(t.path)===old));
  dates=Array.from(new Set([cn(Date.now()).slice(0,10),...all.days.keys()])).sort().reverse();
  if(!dates.includes(date))date='';
}
function stats(item){
  const result=[0,0,0,0,0,0];
  for(const [key,values] of item.days){if(!date||key===date)values.forEach((v,i)=>{result[i]+=v;});}
  const ratings=result.slice(2);
  return {answers:sum(ratings),ratings,time:result[1],cards:result[0]};
}
const tile=(title,value,detail)=>`<div class="stat"><div class="k">${title}</div><div class="v">${value}</div><div class="s">${detail}</div></div>`;
function bar(names,values,colors){
  const total=sum(values);
  return `<div class="anki-band">${values.map((v,i)=>`<i style="width:${100*v/(total||1)}%;background:${colors[i]}"></i>`).join('')}</div>
    <div class="anki-legend">${names.map((n,i)=>`<span><i style="background:${colors[i]}"></i>${n} <b>${num(values[i])}</b></span>`).join('')}</div>`;
}
function answerTrend(days){
  const recent=[...days].sort(([a],[b])=>a.localeCompare(b)).slice(-14).map(([day,values])=>{
    const ratings=values.slice(2);
    return {day,ratings,answers:sum(ratings),time:values[1]};
  });
  if(!recent.length)return '';
  const peak=Math.max(1,...recent.map(d=>d.answers));
  const columns=recent.map(({day,ratings,answers,time})=>{
    const details=grades.map((name,i)=>name+' '+num(ratings[i])).join('，');
    const label=day+' · '+num(answers)+' 次 · '+duration(time)+' · '+details;
    const stack=ratings.map((value,i)=>value?`<em style="flex:${value};background:${gradeColors[i]}"></em>`:'').join('');
    return `<div tabindex="0" role="img" data-point aria-label="${esc(label)}">
      <b>${num(answers)}</b><i style="height:${answers?Math.max(4,answers/peak*116):0}px">${stack}</i>
      <small>${esc(day.slice(5))}</small></div>`;
  }).join('');
  return `<section class="card health-block">
    <div class="card-h"><h3>每日作答趋势</h3><span class="hint">${date?'不随日期筛选 · ':''}最近 ${recent.length} 个活跃日</span></div>
    <div class="anki-legend">${grades.map((name,i)=>`<span><i style="background:${gradeColors[i]}"></i>${name}</span>`).join('')}</div>
    <div class="chart anki-trend" role="group" aria-label="每日作答评分">
      <div class="spark-bars" style="--days:${recent.length}">${columns}</div>
    </div></section>`;
}
function filteredHistory(){
  if(!unassigned)return null;
  const days=unassigned.days.filter(d=>!date||d.day===date);
  const ratings=[0,0,0,0];let answers=0,time=0;
  for(const d of days){answers+=d.answers;time+=d.time;d.ratings.forEach((v,i)=>{ratings[i]+=v;});}
  return {answers,time,ratings,days,dateRange:unassigned.dateRange,fullAnswers:unassigned.answers,fullTime:unassigned.time,answerDays:days.filter(d=>d.answers>0).length};
}
function historyHtml(){
  const h=filteredHistory();
  if(!unassigned||!h)return '';
  if(!h.answers&&!h.time&&!h.days.length)return '';
  return `<details class="card anki-history">
    <summary><span class="anki-history-title"><b>历史作答记录</b> <span class="tag">ⓘ 独立统计</span></span>
      <span class="hint">${h.answers} 次作答 · ${duration(h.time)}</span></summary>
    <p class="help">${esc(unassigned.reason)} 这些记录仍计入累计学习统计，不会从总量中删除；由于缺少可靠的原始牌组信息，不猜测归属。</p>
    <div class="study-metrics"><div>作答次数<b>${h.answers}</b></div><div>学习用时<b>${duration(h.time)}</b></div><div>有效天数<b>${h.answerDays}</b></div><div>日期范围<b>${h.dateRange?h.dateRange[0]+' ～ '+h.dateRange[1]:'—'}</b></div></div>
    <div class="anki-history-days">${h.days.slice().reverse().slice(0,31).map(d=>`<span><b>${d.day}</b> ${d.answers} 次 · ${duration(d.time)}</span>`).join('')||'<span class="help">所选日期没有历史作答</span>'}</div>
    <p class="help">数据来源：Anki 快照中已删除卡片仍保留下来的 revlog 历史；不会修改或恢复真实 Anki 数据。</p>
  </details>`;
}
function list(){
  const current=tree[index];
  if(!current)return;
  const filter=query.trim().toLowerCase();
  const choices=filter?tree.slice(1).filter(t=>t.path.join(' / ').toLowerCase().includes(filter)):[...current.children.values()];
  let rows=choices.map(t=>({t,...stats(t)})).filter(r=>{
    const cards=sum(r.t.counts);
    if(!showEmpty&&cards===0&&r.answers===0&&r.time===0)return false;
    if(recentOnly&&r.answers===0)return false;
    return true;
  });
  rows.sort((a,b)=>sortBy==='cards'?sum(b.t.counts)-sum(a.t.counts)||b.answers-a.answers:sortBy==='time'?b.time-a.time||b.answers-a.answers:b.answers-a.answers||sum(b.t.counts)-sum(a.t.counts));
  const hidden=choices.length-rows.length;
  document.getElementById('ankiDecks').innerHTML=rows.length?`<table><thead><tr><th>牌组</th><th>卡片</th><th>新卡</th><th>学习中</th><th>复习阶段</th><th>作答</th><th>用时</th></tr></thead><tbody>${rows.map(({t,answers,time})=>`<tr><td><button class="anki-link" data-deck="${t.id}">${esc(filter?t.path.join(' / '):t.path.at(-1))}</button>${t.children.size?' <small class="hint">含 '+t.children.size+' 个子牌组</small>':''}</td><td data-label="卡片">${num(sum(t.counts))}</td><td data-label="新卡">${num(t.counts[0])}</td><td data-label="学习中">${num(t.counts[1]+t.counts[3])}</td><td data-label="复习阶段">${num(t.counts[2])}</td><td data-label="作答">${num(answers)}</td><td data-label="用时">${durationHtml(time)}</td></tr>`).join('')}</tbody></table>${hidden>0?`<p class="help">已隐藏 ${hidden} 个空牌组，可勾选「显示全部牌组」查看。</p>`:''}`:`<p class="help">${filter?'没有匹配的牌组。':'当前已是最下级牌组，可在上方查看统计或返回父牌组。'}</p>`;
}
function paint(){
  const item=tree[index];
  root.innerHTML=`<div class="page-head"><div><h1>Anki 学习</h1><div class="sub">${stamp?'AnkiWeb 云端快照 · '+cn(stamp)+'（北京时间）':'官方 AnkiWeb 牌组与学习记录'}</div></div>
    <div class="head-actions">${item?`<select aria-label="作答日期" id="ankiDate"><option value="">全部作答日期</option>${dates.map(d=>`<option value="${d}" ${date===d?'selected':''}>${d}</option>`).join('')}</select>`:''}
    <button id="ankiRefresh" class="btn" ${busy||collecting?'disabled':''}>${busy?'读取中…':'刷新云端'}</button>
    <button id="ankiSyncConfig" class="btn" ${collecting||busy?'disabled':''}>同步设置</button>
    <button id="ankiSync" class="btn primary" ${collecting||busy?'disabled':''}>${collecting?'同步中…':'立即同步 AnkiWeb'}</button></div></div>
    ${notice?`<p role="status" class="card">${esc(notice)} ${logRepo?`<a target="_blank" rel="noopener noreferrer" href="https://github.com/${esc(logRepo)}/actions">查看任务日志 ↗</a>`:''}</p>`:''}
    ${failed?'<p role="alert">暂时无法读取 Anki 统计，请稍后重试。</p>':''}<div id="ankiBody"></div>`;
  const body=document.getElementById('ankiBody');
  if(!item){if(!busy&&!failed)body.innerHTML='<div class="card">请先在手机或电脑上打开 Anki，点击同步将记录上传到 AnkiWeb，再点击右上角「立即同步 AnkiWeb」。<details><summary>本机同步方式</summary>也可以运行「同步Anki.bat」，再点击「刷新云端」。</details></div>';return;}
  const {answers,ratings,time,cards}=stats(item),total=sum(item.counts);
  let nav=tree[0];
  const crumbs=[nav,...item.path.map(name=>nav=nav.children.get(name))];
  const ck=check?`<p class="help anki-conservation">总量核对：可归属作答 <b>${check.deckAnswers}</b> + 历史作答 <b>${check.historyAnswers}</b> = 全部有效作答 <b>${check.totalAnswers}</b>；可归属用时 <b>${duration(check.deckTime)}</b> + 历史用时 <b>${duration(check.historyTime)}</b> = <b>${duration(check.totalTime)}</b>${check.answersOk&&check.timeOk?' ✓':' ⚠ 不一致'}。</p>`:'';
  const trendCard=answerTrend(item.days);
  body.innerHTML=`<nav class="anki-path" aria-label="牌组路径">${crumbs.map(t=>`<button data-deck="${t.id}" class="anki-link" ${t===item?'aria-current="page"':''}>${esc(t.path.at(-1)||'全部牌组')}</button>`).join('<span>/</span>')}</nav>
    <div class="stat-grid">
      ${tile('当前卡片',num(total),'复习阶段 '+num(item.counts[2])+' 张')}
      ${tile(date?'当日作答':'累计作答',num(answers)+' 次',date?'涉及 '+cards+' 张卡片':'共 '+item.days.size+' 天有记录')}
      ${tile('作答用时',durationHtml(time),answers?'平均每次 '+(time/answers/1000).toFixed(1)+' 秒':'暂无作答')}
      ${tile('重来占比',answers?(ratings[0]*100/answers).toFixed(1)+'%':'—','重来 '+ratings[0]+' 次')}
    </div>
    <div class="plan-grid"><section class="card health-block"><div class="card-h"><h3>卡片进度</h3><span class="hint">最新快照</span></div>
      ${bar(states,item.counts,palette)}<p class="help">卡片状态按本次同步统计，不随作答日期变化。</p></section>
    <section class="card health-block"><div class="card-h"><h3>作答评分</h3><span class="hint">${date||'全部日期'}</span></div>
      ${bar(grades,ratings,gradeColors)}
      <p class="help">${answers?'同一张卡的多次作答分别计数，用时按 Anki 记录累计。':'所选范围暂无作答记录。'}</p></section></div>
    ${trendCard}
    <section class="card health-block"><div class="card-h"><h3>牌组明细</h3><input type="search" id="ankiSearch" placeholder="搜索全部牌组（含父/子牌组）" aria-label="搜索全部牌组" value="${esc(query)}"></div>
    <div class="anki-controls">
      <label>排序 <select id="ankiSort" aria-label="牌组排序"><option value="answers" ${sortBy==='answers'?'selected':''}>作答次数</option><option value="cards" ${sortBy==='cards'?'selected':''}>卡片数</option><option value="time" ${sortBy==='time'?'selected':''}>学习用时</option></select></label>
      <label class="anki-opt"><input type="checkbox" id="ankiEmpty" ${showEmpty?'checked':''}><span>显示全部牌组（含空牌组）</span></label>
      <label class="anki-opt"><input type="checkbox" id="ankiRecent" ${recentOnly?'checked':''}><span>只看最近学习过</span></label>
    </div>
    <div id="ankiDecks" class="health-table" tabindex="0" role="region" aria-label="牌组明细"></div>
    ${ck}
    <p class="help">点牌组名进入下一级查看子牌组，父牌组汇总包含下级，表中仅列当前层级，避免同层重复累计。默认隐藏没有卡片、作答与用时的空牌组；作答按北京时间自然日统计。</p></section>
    ${historyHtml()}${leechHtml()}`;
  list();
}
async function refresh(){
  if(busy)return;
  busy=true;paint();
  try{
    const res=await fetch('/api/anki',{cache:'no-store',signal:AbortSignal.timeout(15000)});
    if(!res.ok)throw Error();
    const repo=res.headers.get('X-Anki-Repo');
    logRepo=/^[\w.-]+\/[\w.-]+$/.test(repo)?repo:'';
    build(await res.json());loaded=Date.now();failed=false;
  }catch{failed=true;}
  finally{busy=false;paint();}
}
export function renderAnki(){
  if(Date.now()-loaded>60000&&!busy)refresh();else paint();
}
root.addEventListener('input',e=>{if(e.target.id==='ankiSearch'){query=e.target.value;list();}});
root.addEventListener('change',e=>{
  if(e.target.id==='ankiDate'){date=e.target.value;paint();}
  if(e.target.id==='ankiSort'){sortBy=e.target.value;list();}
  if(e.target.id==='ankiEmpty'){showEmpty=e.target.checked;list();}
  if(e.target.id==='ankiRecent'){recentOnly=e.target.checked;list();}
});
root.addEventListener('click',e=>{
  const b=e.target.closest('button');
  if(!b)return;
  if(b.id==='ankiSync')return startCollection();
  if(b.id==='ankiSyncConfig')return configureCollection();
  if(b.id==='ankiRefresh')return refresh();
  if(b.dataset.deck){index=Number(b.dataset.deck);query='';paint();window.scrollTo(0,0);}
});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&ui.view==='anki')renderAnki();});

function leechHtml(){
  const rows=_snapshot?.leeches||[];
  if(!rows.length)return '';
  return '<section class="card"><h3>高频遗忘卡预警（Leech）</h3>'+rows.map((x,i)=>'<p>'+esc(x.deckPath)+' · '+esc(x.title)+' · 遗忘 '+x.lapses+' 次，作答 '+x.reps+' 次 <button class="btn sm" data-leech="'+i+'">加入错题复盘</button></p>').join('')+'</section>';
}
root.addEventListener('click',e=>{
  const item=_snapshot?.leeches?.[e.target.closest('[data-leech]')?.dataset.leech];
  if(!item)return;
  const source='Anki · '+item.deckPath,title=item.title||'待补充卡片标题';
  addReview({title,source,subject:'other',tags:['Leech']},state.mistakes.find(m=>m.source===source&&m.title===title));
});

let logRepo='';
let collecting=false,notice='';
async function requestCollection(action,token){
  const response=await fetch('/api/anki/collect',{method:'POST',signal:AbortSignal.timeout(22000),
    headers:{'Content-Type':'application/json','X-Anki-Request':'1'},body:JSON.stringify({action,token})});
  const data=await response.json();
  if(!response.ok)throw new Error(data.error);
  return data.state;
}
function configureCollection(){
  if(collecting||document.getElementById('ankiSyncDialog'))return;
  const dialog=document.createElement('dialog');
  dialog.id='ankiSyncDialog';
  dialog.setAttribute('aria-label','AnkiWeb 同步设置');dialog.className='card';
  dialog.innerHTML=`<form method="dialog" autocomplete="off">
    <h3>AnkiWeb 同步设置</h3>
    <p>在 GitHub <a target="_blank" rel="noopener noreferrer" href="https://github.com/settings/personal-access-tokens/new?name=AnkiWeb%20sync&amp;target_name=${esc(logRepo.split("/")[0])}&amp;actions=write">创建细粒度令牌 ↗</a>，只选择 <strong>${esc(logRepo||"Anki 云任务")}</strong> 仓库，授予 Actions 读写权限。</p>
    <label>GitHub 细粒度令牌<input type="password" autocomplete="new-password" required maxlength="261" placeholder="github_pat_…"></label>
    <p class="help">首次同步请求获准后，令牌将加密保存在站点后台。移除配置不会影响每日定时任务。</p>
    <div class="head-actions"><button class="btn primary" value="save">保存并同步</button>
    <button class="btn" value="cancel" formnovalidate>取消</button>
    <button class="btn ghost" value="remove" formnovalidate>移除配置</button></div></form>`;
  document.body.append(dialog);
  dialog.onclose=()=>{
    const input=dialog.querySelector('input'),value=input.value.trim();
    input.value='';dialog.remove();
    if(dialog.returnValue==='save'&&value)startCollection(value);
    if(dialog.returnValue==='remove')removeCollection();
  };
  dialog.showModal();
}
async function removeCollection(){
  collecting=true;
  notice='正在移除配置…';paint();
  try{
    await requestCollection('remove');
    notice='已移除手动同步配置，定时同步不受影响。';
  }catch{notice='移除失败，请稍后重试。';}
  finally{collecting=false;paint();}
}
async function startCollection(token){
  if(collecting)return;
  const previous=stamp;
  collecting=true;notice='正在提交同步请求…';paint();
  try{
    let status=await requestCollection('start',token);
    token='';
    notice='已提交云端同步，正在从官方 AnkiWeb 拉取最新数据（请确保手机端已点击 Anki 同步）…';paint();
    const deadline=Date.now()+180000;
    for(let i=0;i<30&&Date.now()<deadline;i++){
      await new Promise(resolve=>setTimeout(resolve,6000));
      if(status==='pending')status=await requestCollection('status');
      if(status==='failed'){notice='同步失败，请查看 GitHub Actions 日志。';return;}
      if(status==='success'||status==='unknown'){
        await refresh();
        if(failed){notice='暂时无法读取同步结果，请稍后刷新云端。';return;}
        if(stamp>previous){notice='已从官方 AnkiWeb 更新最新数据。';return;}
        if(status==='success'){
          notice='同步完成，未发现更新的 AnkiWeb 记录，请确认手机端已点击同步。';return;
        }
      }
    }
    notice='尚未确认同步结果，请查看任务日志，稍后刷新云端。';
  }catch(err){
    if(err.message==='setup'){collecting=false;notice='';configureCollection();return;}
    notice=({token:'令牌无效或权限不足，请在同步设置中重新配置。',busy:'请求过于频繁，请稍后再试。',config:'服务端加密密钥不可用，请检查配置。',account:'仅站点唯一所有者可同步。',signin:'请重新登录后再试。'})[err.message]||'同步请求失败，请稍后重试。';
  }finally{collecting=false;paint();}
}

