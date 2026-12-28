import {svgLineChart} from '../core/charts.js';
import {state,ui} from '../core/store.js';
import {shiftDay,esc} from '../core/util.js';

const root=()=>document.getElementById('view-health');
const dateCN=ms=>new Date(ms+8*3600000).toISOString().slice(0,10);
const fmt=(n,u='')=>Number.isFinite(n)?Math.round(n*10)/10+u:'—';
const fmtCard=(n,u='')=>Number.isFinite(n)?Math.round(n*10)/10+u:'暂无记录';
const hours=s=>Number.isFinite(s)?Math.floor(Math.round(s/60)/60)+' 小时 '+Math.round(s/60)%60+' 分':'暂无记录';
const avg=values=>values.length?values.reduce((a,b)=>a+b,0)/values.length:null;
const names={BALANCED:'平衡',UNBALANCED:'不平衡',LOW:'偏低',POOR:'较低',RECOVERY:'恢复期',PRODUCTIVE:'有效训练',MAINTAINING:'维持',DETRAINING:'减少训练',PEAKING:'巅峰期',UNPRODUCTIVE:'无成效',OVERREACHING:'过度训练',STRAINED:'吃力',OPTIMAL:'适中',HIGH:'偏高',VERY_HIGH:'很高'};
const metrics={sleep:['睡眠','小时'],hrv:['夜间 HRV','毫秒'],rhr:['静息心率','次/分'],stress:['压力',''],steps:['步数','步'],exercise:['运动','分钟'],study:['学习','分钟']};
let more=false;
let logRepo='';
let collecting=false,collectNotice='',authFailedAt=0;
async function requestCollection(action,token){
  const response=await fetch('/api/health/collect',{method:'POST',signal:AbortSignal.timeout(22000),
    headers:{'Content-Type':'application/json','X-Garmin-Request':'1'},body:JSON.stringify({action,token})});
  const data=await response.json();
  if(!response.ok)throw new Error(data.error);
  return data.state;
}
function configureCollection(){
  if(collecting||document.getElementById('garminConfig'))return;
  const dialog=document.createElement('dialog');
  dialog.id='garminConfig';
  dialog.className='card';
  dialog.innerHTML=`<form method="dialog" autocomplete="off">
    <h3>配置佳明手动采集</h3>
    <p>在 GitHub <a target="_blank" rel="noopener noreferrer" href="https://github.com/settings/personal-access-tokens/new?name=Garmin%20manual%20sync&amp;actions=write">创建细粒度令牌 ↗</a>，只选择 <strong>garmin-health-daily</strong> 仓库，授予 Actions 读写权限。</p>
    <label>GitHub 细粒度令牌<input type="password" autocomplete="new-password" required maxlength="261" placeholder="github_pat_…"></label>
    <p class="help">首次采集请求获准后，令牌将加密保存在站点后台。移除配置不会影响每日定时任务。</p>
    <div class="head-actions"><button class="btn primary" value="save">保存并采集</button>
    <button class="btn" value="cancel" formnovalidate>取消</button>
    <button class="btn ghost" value="remove" formnovalidate>移除配置</button></div></form>`;
  document.body.append(dialog);
  dialog.onclose=()=>{
    const input=dialog.querySelector('input'),value=input.value.trim();
    input.value='';dialog.remove();
    if(dialog.returnValue==='save'&&value)startCollection(value);
    if(dialog.returnValue==='remove')requestCollection('remove').then(()=>{
      collectNotice='已移除手动采集配置。';paint();
    }).catch(()=>{collectNotice='移除失败，请稍后重试。';paint();});
  };
  dialog.showModal();
}
async function startCollection(token){
  if(collecting)return;
  const previous=rows[0]?.collected||0;
  collecting=true;collectNotice='正在提交采集请求…';paint();
  try{
    let status=await requestCollection('start',token);
    collectNotice='已提交，正在等待佳明数据。请确保手表已同步到 Garmin Connect。';paint();
    for(let i=0;i<40;i++){
      await new Promise(resolve=>setTimeout(resolve,10000));
      if(status==='pending')status=await requestCollection('status');
      if(status==='failed'){
        await refresh();
        collectNotice=authFailedAt?'采集未完成。':'采集未完成，请检查今日数据或查看 GitHub Actions 任务日志。';return;
      }
      if(status==='pending'||running)continue;
      await refresh();
      if(!failed&&rows[0]?.day===dateCN(Date.now())&&rows[0].collected>previous){
        day=rows[0].day;collectNotice='已更新今日数据。';return;
      }
      if(status==='success'){
        collectNotice='采集完成，尚未读到新的今日记录，请稍后刷新云端。';return;
      }
    }
    collectNotice='暂未确认采集结果，请稍后刷新云端。';
  }catch(err){
    const messages={setup:'首次使用请先配置 GitHub 令牌。',token:'请检查令牌有效期、仓库选择和 Actions 读写权限。',
      busy:'刚刚已提交过，请稍后刷新云端或一分钟后重试。',account:'仅原学习账号可发起采集。',signin:'请重新登录后采集。'};
    collectNotice=messages[err.message]||'暂时无法确认采集状态，请稍后刷新云端。';
    if(err.message==='setup'){collecting=false;configureCollection();}
  }finally{collecting=false;paint();}
}
let rows=[],loaded=0,day='',metric='sleep',range=7,running=false,failed=false;
function days(){
  const start=shiftDay(day,1-range);
  return Array.from({length:range},(_,i)=>{
    const date=shiftDay(start,i),r=rows.find(r=>r.day===date);
    const d=state.days[date];
    return {...r,day:date,sleep:r?.sleep==null?null:r.sleep/3600,study:d?.minutes??null};
  });
}
function card(title,value,tip){
  return `<div class="stat"><div class="k">${title}</div><div class="v">${value}</div><div class="s">${tip}</div></div>`;
}
function trend(){
  const series=days(),[name,unit]=metrics[metric];
  const values=series.map(d=>d[metric]).filter(Number.isFinite);
  const max=Math.max(...values,1),mean=avg(values);
  const matched=series.filter(r=>r.sleep!=null&&r.study!=null);
  const sleepAvg=avg(matched.map(r=>r.sleep));
  const long=matched.filter(r=>r.sleep>=sleepAvg),short=matched.filter(r=>r.sleep<sleepAvg);
  const enough=long.length>=2&&short.length>=2;
  return `<section class="card health-block">
    <div class="card-h"><h3>${name}趋势</h3><div class="plan-actions">${[7,14,30].map(n=>`<button class="btn sm ${range===n?'blue':'ghost'}" data-length="${n}">${n} 天</button>`).join('')}</div></div>
    <div class="subject-tabs">${Object.entries(metrics).map(([key,[label]])=>`<button class="btn sm ${key===metric?'blue':'ghost'}" data-metric="${key}">${label}</button>`).join('')}</div>
    ${svgLineChart(series.map(d=>({label:d.day,value:d[metric]})),{title:name,unit,area:true,ma7:true})}
    <div class="health-graph"><div class="spark-bars">${series.map(d=>`<button data-health-day="${d.day}" title="${d.day} · ${fmt(d[metric],unit)}" ${rows.some(r=>r.day===d.day)?'':'disabled'}><b>${fmt(d[metric])}</b><i style="height:${Number.isFinite(d[metric])?Math.max(3,d[metric]/max*102):0}px"></i><small>${d.day.slice(5)}</small></button>`).join('')}</div></div>
    <div class="help">${series[0].day} 至 ${day} · 有记录 ${values.length} 天 · 均值 ${fmt(mean,unit)}。点日期查看当天详情。</div>
    </section>
    <section class="card health-block"><div class="card-h"><h3>睡眠与学习</h3><span class="hint">同日有记录 ${matched.length} 天</span></div>
    <p>${enough?`以这段时间的平均睡眠 ${fmt(sleepAvg)} 小时分组。达到均值的 ${long.length} 天，日均学习 ${fmt(avg(long.map(r=>r.study)))} 分钟；低于均值的 ${short.length} 天，日均学习 ${fmt(avg(short.map(r=>r.study)))} 分钟。`:'两组各积累至少 2 天睡眠和学习记录后，会按个人平均睡眠对比学习时长。'}</p>
    <div class="help">仅对照已有记录，不能说明因果。睡眠按醒来日期归属，学习数据按打卡日期匹配。</div>
    <div class="health-table"><table><thead><tr><th>日期</th><th>睡眠</th><th>HRV</th><th>步数</th><th>运动</th><th>学习</th><th>刷题</th></tr></thead><tbody>
    ${series.reverse().map(r=>`<tr><td>${r.day.slice(5)}</td><td>${fmt(r.sleep,' h')}</td><td>${fmt(r.hrv,' ms')}</td><td>${fmt(r.steps)}</td><td>${fmt(r.exercise,' 分')}</td><td>${fmt(r.study,' 分')}</td><td>${fmt(state.days[r.day]?.problems.length,' 题')}</td></tr>`).join('')}
    </tbody></table></div></section>`;
}
function dailyReport(d){
  const time=d.reportedAt?new Date(d.reportedAt+28800000).toISOString().slice(0,16).replace('T',' '):'';
  const stamp=time && time.slice(0,10)!==d.day?'历史补录 · '+time:time.slice(11)+(time?' 生成':'');
  return `<section class="card health-block daily-report" aria-labelledby="reportTitle">
    <div class="card-h"><h3 id="reportTitle">佳明日报</h3><span class="hint">${d.day}${stamp?' · '+stamp+'（北京时间）':''}</span></div>
    ${d.report?`<div class="report-text">${esc(d.report)}</div><div class="help">日报保留生成时的记录，均值取此前 6 天内有数据的日期。下方指标会随同步更新。</div>`:
      '<div class="help">这一天没有保存日报，仍可查看当天指标和趋势。</div>'}
  </section>`;
}
function paint(){
  if(ui.view!=='health')return;
  const latest=rows[0],today=dateCN(Date.now());
  const current=rows.find(r=>r.day===day)||latest;
  day=current?.day||'';
  const stamp=latest?new Date(latest.collected+28800000).toISOString().slice(0,16).replace('T',' '):'';
  root().innerHTML=`<div class="page-head"><div><h1>健康</h1><div class="sub">佳明中国区 · 每天北京时间 10:00 采集</div></div>
    <div class="head-actions">${latest?`<select aria-label="查看日期" id="healthDate">${rows.map(r=>`<option value="${r.day}" ${day===r.day?'selected':''}>${r.day}${r.report?' · 日报':''}</option>`).join('')}</select>${more?'<button class="btn ghost" id="healthOlder">更早记录</button>':''}`:''}
    <button class="btn blue" id="healthRefresh" ${running?'disabled':''}>${running?'正在读取…':'刷新云端'}</button>
    <button class="btn primary" id="healthCollect" ${collecting||running?'disabled':''}>${collecting?'采集中…':'立即采集'}</button></div></div>
    ${authFailedAt?`<div class="card" role="alert"><strong>佳明登录失败，自动续期未成功</strong>
      <p>${new Date(authFailedAt+28800000).toISOString().slice(0,16).replace('T',' ')}（北京时间） · 已保留历史记录。可点「立即采集」重试。若仍失败，请在本机重新登录佳明，更新云任务的 GARMIN_SESSION。无需修改 GitHub 采集令牌。</p>
      <a class="btn sm" href="https://github.com/${esc(logRepo)}/actions/workflows/garmin.yml" target="_blank" rel="noopener noreferrer">查看任务日志 ↗</a></div>`:''}
    <div class="head-actions"><span class="help" role="status">${esc(collectNotice||(authFailedAt?'':'手动采集前，请先将手表同步到 Garmin Connect。'))}</span>
    <button class="btn sm ghost" id="healthConfigure" ${collecting?'disabled':''}>采集设置</button></div>
    ${failed?'<p role="alert">暂时无法读取健康记录，请重新登录后刷新。</p>':''}
    ${!latest?(running?'':failed?'':'<div class="card">等待佳明日报。请确认手表已同步到 Garmin Connect。</div>'):
      `<div class="health-stamp">最近采集　${stamp}（北京时间） · ${latest.day===today?'今天的数据截至采集时':'最近记录 '+latest.day+'，今天尚未更新'} · — 表示没有数据</div>`}
    <div id="healthBody"></div>`;
  if(!latest)return;
  const d=current,rec=state.days[day],tasks=state.tasks.filter(t=>t.date===day);
  const phases=[['深睡',d.deep,'#356ae6'],['浅睡',d.light,'#709bff'],['REM',d.rem,'#8b5cf6'],['清醒',d.awake,'#f5a623']];
  const seconds=phases.reduce((s,[,n])=>s+(n||0),0);
  const history=rows.filter(r=>r.day<day&&r.day>=shiftDay(day,-7));
  function delta(k,label,divisor,unit){
    const mean=avg(history.map(r=>r[k]).filter(Number.isFinite));
    if(mean==null||d[k]==null)return '';
    const diff=Math.round((d[k]-mean)/divisor);
    return label+(diff===0?'持平':(diff>0?'多 ':'少 ')+Math.abs(diff)+' '+unit);
  }
  const changes=[delta('sleep','睡眠',60,'分钟'),delta('hrv','夜间 HRV',1,'毫秒'),delta('rhr','静息心率',1,'次/分')].filter(Boolean);
  document.getElementById('healthBody').innerHTML=`<div class="health-hero">
    <div><div class="health-eyebrow">${day}　夜间睡眠</div><div class="health-hours">${hours(d.sleep)}</div>
    <div class="sleep-band">${phases.map(([,v,c])=>`<i style="background:${c};width:${seconds?(v||0)*100/seconds:0}%"></i>`).join('')}</div>
    <div class="phase-labels">${phases.map(([label,v,c])=>`<span><i style="background:${c}"></i>${label} ${fmt(v==null?null:Math.round(v/60),' 分')}</span>`).join('')}</div></div>
    <div class="health-score">${fmt(d.score)}<small>睡眠评分</small></div></div>
    ${changes.length?`<p class="health-summary">与此前 7 天已有数据的均值相比，${changes.join('，')}。</p>`:''}
    ${dailyReport(d)}
    <div class="stat-grid">
    ${card('夜间 HRV',fmtCard(d.hrv,' ms'),(names[d.balance]||'暂无状态')+' · 7 日均值 '+fmt(d.hrvWeek,' ms'))}
    ${card('静息心率',fmtCard(d.rhr,' 次/分'),'平均压力 '+fmt(d.stress))}
    ${card('身体电量',fmtCard(d.battery),'最低 '+fmt(d.low)+' · 最高 '+fmt(d.high))}
    ${card('步数',fmtCard(d.steps),'运动 '+fmt(d.workouts,' 次')+' · '+fmt(d.exercise,' 分钟'))}
    </div><div class="plan-grid">
    <section class="card"><div class="card-h"><h3>训练与恢复</h3><span class="tag blue">${names[d.training]||'暂无状态'}</span></div>
    <div class="study-metrics"><div>短期负荷<b>${fmt(d.acute)}</b></div><div>长期负荷<b>${fmt(d.chronic)}</b></div><div>负荷比<b>${fmt(d.ratio)}</b></div><div>剩余恢复<b>${fmt(d.recovery,' h')}</b></div></div>
    <p class="help">运动距离 ${fmt(d.distance,' km')} · 中等强度 ${fmt(d.moderate,' 分')} · 高强度 ${fmt(d.vigorous,' 分')}</p></section>
    <section class="card"><div class="card-h"><h3>当天学习</h3><a href="#/records" class="btn sm ghost">学习记录</a></div>
    <div class="study-metrics"><div>学习时长<b>${fmt(rec?.minutes,' 分')}</b></div><div>课时<b>${fmt(rec?.episodes.length)}</b></div><div>刷题<b>${fmt(rec?.problems.length)}</b></div><div>任务完成<b>${tasks.length?tasks.filter(t=>t.done).length+' / '+tasks.length:'—'}</b></div></div>
    <div class="help">${esc(rec?.note?.slice(0,100)||'当天没有学习笔记')}</div></section></div>
    ${trend()}<div class="help">由 GitHub Actions 在云端同步。设备估算仅供日常回顾。健康数据与学习备份分开保存。</div>`;
  const graph=root().querySelector('.health-graph');
  graph.scrollLeft=graph.scrollWidth;
}
async function refresh(older=false){
  if(running)return;
  running=true;paint();
  try{
    const url=older?'/api/health?before='+rows.at(-1).day:'/api/health';
    const r=await fetch(url,{cache:'no-store'});
    if(!r.ok)throw Error();
    const list=await r.json();
    if(!Array.isArray(list))throw Error();
    logRepo=r.headers.get('X-Garmin-Repo')||'';
    authFailedAt=Number(r.headers.get('X-Garmin-Auth-Failed'))||0;
    if(older){
      rows.push(...list);
      if(list.length)day=list[0].day;
      more=list.length===90;
    }else{
      if(day===rows[0]?.day)day='';
      const tail=list.length===90?rows.filter(r=>r.day<list.at(-1).day):[];
      if(!tail.length)more=list.length===90;
      rows=list.concat(tail);
    }
    loaded=Date.now();failed=false;
  }catch{failed=true;}
  finally{running=false;paint();}
}
export function renderHealth(){
  if(!running&&Date.now()-loaded>60000)refresh();else paint();
}
root().addEventListener('change',e=>{if(e.target.id==='healthDate'){day=e.target.value;paint();}});
root().addEventListener('click',e=>{
  const b=e.target.closest('button');
  if(!b)return;
  if(b.id==='healthOlder')return refresh(true);
  if(b.id==='healthRefresh')return refresh();
  if(b.id==='healthCollect')return startCollection();
  if(b.id==='healthConfigure')return configureCollection();
  if(b.dataset.healthDay){day=b.dataset.healthDay;window.scrollTo(0,0);}
  if(b.dataset.metric)metric=b.dataset.metric;
  if(b.dataset.length)range=Number(b.dataset.length);
  paint();
});
setInterval(()=>{if(!document.hidden && ui.view==='health')refresh();},300000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&ui.view==='health')renderHealth();});
