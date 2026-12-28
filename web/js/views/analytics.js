import {svgLineChart,svgStackedBar,svgDonutChart,svgScatterChart} from '../core/charts.js';
import {observeReading} from '../core/reading-trend.js';
/* 学习分析中心：真实数据、描述性统计和自动总结。 */
import { withArchives } from '../core/archives.js';
let state;
import { state as hotState, ui } from '../core/store.js';
import { esc, todayStr, copyText, toast } from '../core/util.js';
import { reportAnalytics, autoSummary } from '../core/analytics.js';
import { download } from '../features/backup.js';

const as={kind:'7d',customStart:'',customEnd:'',loading:false,failed:'',data:null,loadedAt:0,summaryKind:'daily'};
async function healthHistory(){
  const rows=[];
  let before='';
  while(true){
    const response=await fetch('/api/health'+(before?'?before='+encodeURIComponent(before):''),{cache:'no-store'});
    if(!response.ok)throw new Error('健康历史读取失败');
    const page=await response.json();
    if(!Array.isArray(page))throw new Error('健康数据格式错误');
    rows.push(...page);
    if(page.length<90)return rows;
    const cursor=page.at(-1).day;
    if(!cursor||(before&&cursor>=before))throw new Error('健康数据分页异常');
    before=cursor;
  }
}
async function fetchExtra(force=false){
  if(as.loading||(!force&&as.loadedAt&&Date.now()-as.loadedAt<60000))return;
  as.loading=true;as.failed='';
  if(ui.view==='analytics'&&as.loadedAt)renderAnalytics();
  const safe=p=>p.then(r=>r.ok?r.json():null).catch(()=>null);
  try{
    const [health,anki,weread]=await Promise.all([
      healthHistory().catch(e=>{as.failed=e.message;return [];}),
      safe(fetch('/api/anki',{cache:'no-store'})),
      safe(fetch('/api/weread',{cache:'no-store'}))
    ]);
    if(weread)weread.observations=observeReading(weread);
    as.data={health:Array.isArray(health)?health:[],anki:anki||null,weread:weread||null};
    as.loadedAt=Date.now();
  }catch{as.failed='部分云端数据暂不可用，页面显示本机可计算的数据。';}
  as.loading=false;
  if(ui.view==='analytics')renderAnalytics();
}
function bars(entries,color='#4f8ff7',unit='分钟'){
  const max=Math.max(1,...entries.map(x=>x[1]));
  return `<div class="an-bars">${entries.map(([label,val])=>`<div title="${esc(label)} ${val} ${unit}"><span class="an-bar-label">${esc(label)}</span><span class="an-bar-track"><i style="width:${Math.max(0,val)/max*100}%;background:${color}"></i></span><b>${val}</b></div>`).join('')}</div>`;
}
export function renderAnalytics(){
  state=withArchives(hotState,()=>{if(ui.view==='analytics')renderAnalytics();});
  const el=document.getElementById('view-analytics');if(!el)return;
  if(!as.loadedAt&&!as.loading){fetchExtra();}
  const options={today:todayStr(),kind:as.kind,custom:{start:as.customStart||shiftDefault(-6),end:as.customEnd||todayStr()},health:as.data?.health,anki:as.data?.anki,weread:as.data?.weread};
  const r=reportAnalytics(state,options);
  const sum=autoSummary(state,as.summaryKind,options);
  const kinds=[['today','今天'],['yesterday','昨天'],['7d','最近 7 天'],['30d','最近 30 天'],['week','本周'],['month','本月'],['year','本年'],['custom','自定义']];
  const weekdayOrder=[1,2,3,4,5,6,0].map(d=>['周'+(['日','一','二','三','四','五','六'][d]),r.weekday[d]||0]);
  const hourEntries=Object.entries(r.time.hrDistribution||{}).sort((a,b)=>Number(a[0])-Number(b[0])).map(([h,v])=>[String(h).padStart(2,'0')+'时',v]);
  const examNames={math:'高数',english:'英语',politics:'政治','408':'408'};
  const examEntries=Object.entries(r.time.examBySubject||{}).map(([k,v])=>[examNames[k]||k,v]);
  const reading=r.reading;
  const anki=r.anki;
  const health=r.health;
  el.innerHTML=`<div class="page-head"><div><h1>学习分析</h1><div class="sub">按北京时间自然日统计，统一口径、明确数据覆盖；不使用演示数据。</div></div>
    <div class="head-actions"><select id="anKind" aria-label="统计范围">${kinds.map(([v,l])=>`<option value="${v}" ${as.kind===v?'selected':''}>${l}</option>`).join('')}</select>${as.kind==='custom'?`<input id="anStart" type="date" value="${esc(as.customStart||shiftDefault(-6))}"><input id="anEnd" type="date" value="${esc(as.customEnd||todayStr())}">`:''}<button class="btn" data-ai-copy>复制 AI 诊断提示词</button><button class="btn" id="anRefresh">${as.loading?'读取中…':'刷新云端数据'}</button></div></div>
    ${as.failed?`<p class="wr-error-line" role="alert">${esc(as.failed)}</p>`:''}
    <div class="stat-grid">
      <div class="stat gold"><div class="k">总学习时长</div><div class="v">${r.time.minutes}<small>分钟</small></div><div class="s">${esc(r.range.start)} ～ ${esc(r.range.end)}</div></div>
      <div class="stat"><div class="k">有效专注</div><div class="v">${r.time.focusMinutes}<small>分钟</small></div><div class="s">动手/手动记录 ${r.time.manualMinutes} 分钟</div></div>
      <div class="stat"><div class="k">学习天数 / 连续</div><div class="v">${r.time.days}<small>天</small></div><div class="s">范围末连续 ${r.time.streak} 天</div></div>
      <div class="stat green"><div class="k">日均时长</div><div class="v">${r.time.avgPerDay}<small>分钟</small></div><div class="s">按所选范围自然日平均</div></div>
      <div class="stat"><div class="k">完成课时</div><div class="v">${r.completion.episodes}<small>节</small></div><div class="s">任务完成率 ${r.tasks.rate==null?'暂无任务':r.tasks.rate+'%'}</div></div>
      <div class="stat"><div class="k">区间练习 / 当前掌握</div><div class="v">${r.algo.total}<small>题</small></div><div class="s">已掌握 ${r.algo.mastered} · 到期 ${r.algo.due}</div></div>
      <div class="stat"><div class="k">错题新增 / 掌握</div><div class="v">${r.completion.mistakesAdded}<small>道</small></div><div class="s">范围内掌握 ${r.completion.mistakesMastered} 道</div></div>
      <div class="stat green"><div class="k">Anki / 阅读</div><div class="v">${anki.available?anki.answers:'—'}<small>次作答</small></div><div class="s">${reading.available?`区间阅读增量 ${reading.observed==null?'样本不足':Math.round(reading.observed/60)+' 分钟'}`:'阅读数据暂不可用'}</div></div>
    </div>
    <div class="plan-grid">
      <section class="card"><div class="card-h"><h3>专注与学习趋势</h3><span class="hint">${r.time.events.length} 条去重时间事件</span></div>
        ${focusCharts(r.time,examNames)}
        <p class="help">${esc(r.time.note)} 平均单次专注 ${r.time.avgFocus} 分钟，最长 ${r.time.maxFocus} 分钟，共 ${r.time.focusCount} 次。</p></section>
      <section class="card"><div class="card-h"><h3>每周学习分布</h3><span class="hint">按星期统计</span></div>${bars(weekdayOrder,'#356ae6')}
        <h4 class="an-subhead">每小时学习分布</h4>${r.time.hrSamples?bars(hourEntries,'#10b981'):'<p class="help">暂无带开始时间的专注样本；旧专注记录只保存每日总分钟数，不推测具体时段。</p>'}</section>
    </div>
    <div class="plan-grid">
      <section class="card"><div class="card-h"><h3>考研与课程</h3><span class="hint">分科用时</span></div>
        ${distribution(r.time,examNames)}${examEntries.length?bars(examEntries,'#8b5cf6'):'<p class="help">所选范围没有分科学习记录。考研分科用时单独统计，不重复计入首页总时长。</p>'}
        <p class="help">在学剩余课时：${(state.courses||[]).filter(c=>!c.archived).reduce((n,c)=>n+c.episodes.filter(e=>!e.done).length,0)} 节；已归档 ${(state.courses||[]).filter(c=>c.archived).length} 门。考试倒计时：${state.settings?.targetDate?Math.max(0,Math.round((Date.parse(state.settings.targetDate)-Date.parse(todayStr()))/86400000))+' 天':'未设置'}。</p></section>
      <section class="card"><div class="card-h"><h3>算法分析</h3><span class="hint">区间表现</span></div>
        <div class="study-metrics"><div>区间练习<b>${r.algo.total} 题</b></div><div>独立完成<b>${r.algo.independentRate==null?'—':r.algo.independentRate+'%'}</b></div><div>看提示<b>${r.algo.hintRate==null?'—':r.algo.hintRate+'%'}</b></div><div>错题率<b>${r.algo.wrongRate==null?'—':r.algo.wrongRate+'%'}</b></div></div>
        <p class="help">掌握率 ${r.algo.masteryRate==null?'—':r.algo.masteryRate+'%'}；到期 ${r.algo.due} 道。高频错因：${r.algo.topReasons.map(([k,v])=>esc(k)+' '+v).join('、')||'暂无'}。待加强知识点：${r.algo.byTopic.map(([k,v])=>esc(k)+' '+v).join('、')||'暂无'}。</p></section>
    </div>
    <div class="plan-grid">
      <section class="card"><div class="card-h"><h3>Anki 分析</h3><span class="hint">${anki.available?'区间快照':'暂无快照'}</span></div>
        ${anki.available?`<div class="study-metrics"><div>区间累计作答<b>${anki.answers}</b></div><div>学习用时<b>${Math.round(anki.ms/60000)} 分</b></div><div>活跃天数<b>${anki.daysCount}</b></div><div>平均用时<b>${(anki.avgMs/1000).toFixed(1)} 秒</b></div></div>
        ${bars(['重来','困难','良好','简单'].map((k,i)=>[k,anki.ratings[i]]),'#356ae6','次')}${anki.days.length?`<p class="help">最近有作答日期：${anki.days.slice(-7).map(([d,x])=>d.slice(5)+' '+x.answers+' 次').join(' · ')}</p>`:''}`:'<p class="help">云端尚未保存 Anki 统计快照。</p>'}
        <p class="help">${esc(anki.note||'')}</p></section>
      <section class="card"><div class="card-h"><h3>阅读与健康关联</h3><span class="hint">区间增量 / 描述性对照</span></div>
        ${reading.available?`<div class="study-metrics"><div>区间活跃书籍<b>${reading.recentBooks} 本</b></div><div>阅读增量<b>${reading.observed==null?'样本不足':Math.round(reading.observed/60)+' 分'}</b></div></div>
        ${reading.trend.length?bars(reading.trend.slice(-30).map(t=>[t.from.slice(5)+' 至 '+t.to.slice(5),Math.round(t.seconds/60)]),'#10b981'):'<p class="help">至少需要两个日期的累计阅读快照。</p>'}
        <p class="help">仅汇总本机在所选区间内相邻快照的累计时长差，图表显示最近 30 段。未采样的时长不作推算。</p>
        <p class="help">当前书架快照：共 ${reading.books} 本 · 本月 ${Math.round(reading.monthSeconds/60)} 分钟 · 本年 ${Math.round(reading.yearSeconds/60)} 分钟</p>`:`<p class="help">${esc(reading.note)}</p>`}
        <h4 class="an-subhead">健康与学习（描述性）</h4>
        ${health.days?`<p class="help">已读取健康日报 ${health.days} 天，有效学习/健康交叉样本 ${health.sleepStudy.n} 天。睡眠-学习时长 r=${health.sleepStudy.r==null?'样本不足':health.sleepStudy.r.toFixed(2)}；睡眠评分-学习时长 r=${health.scoreStudy.r==null?'样本不足':health.scoreStudy.r.toFixed(2)}；身体电量-学习时长 r=${health.batteryStudy.r==null?'样本不足':health.batteryStudy.r.toFixed(2)}；步数-学习时长 r=${health.stepsStudy.r==null?'样本不足':health.stepsStudy.r.toFixed(2)}。</p><p class="help">${esc(health.note)} 样本不足 5 天或缺失值不会按 0 计算。</p>${health.quality.map(q=>svgScatterChart(q.points,{title:q.title,trend:true})).join('')}`:'<p class="help">暂无健康日报数据；样本不足时不计算相关性。</p>'}</section>
    </div>
    <section class="card an-summary"><div class="card-h"><h3>自动学习总结</h3><div class="plan-actions">${[['daily','每日'],['weekly','每周'],['monthly','每月']].map(([v,l])=>`<button class="btn sm ${as.summaryKind===v?'blue':'ghost'}" data-an-sum="${v}">${l}总结</button>`).join('')}<button class="btn sm" id="anCopy">复制</button><button class="btn sm primary" id="anDownload">下载 Markdown</button></div></div>
      <pre class="an-summary-text">${esc(sum.text)}</pre>
      <p class="help">基于真实数据生成，支持复制、下载 Markdown；周报/月报/年度报告也会随 Obsidian 同步写入。</p></section>`;
}
function shiftDefault(n){const d=new Date(Date.now()+28800000);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
document.getElementById('view-analytics').addEventListener('change',e=>{
  if(ui.view!=='analytics')return;
  if(e.target.id==='anKind'){as.kind=e.target.value;renderAnalytics();}
  if(e.target.id==='anStart'){as.customStart=e.target.value;renderAnalytics();}
  if(e.target.id==='anEnd'){as.customEnd=e.target.value;renderAnalytics();}
});
document.getElementById('view-analytics').addEventListener('click',e=>{
  if(ui.view!=='analytics')return;
  const b=e.target.closest('button');if(!b)return;
  if(b.id==='anRefresh'){fetchExtra(true);return;}
  if(b.dataset.anSum){as.summaryKind=b.dataset.anSum;renderAnalytics();return;}
  const sum=autoSummary(state,as.summaryKind,{today:todayStr(),kind:as.kind,custom:{start:as.customStart||shiftDefault(-6),end:as.customEnd||todayStr()},health:as.data?.health,anki:as.data?.anki,weread:as.data?.weread});
  if(b.id==='anCopy'){copyText(sum.text,'学习总结已复制');return;}
  if(b.id==='anDownload'){download('学习总结-'+as.summaryKind+'-'+todayStr()+'.md',sum.text,'text/markdown');toast('已下载总结','ok');}
});

function distribution(t,names){
  const items=Object.entries(t.focusBySubject),causes=Object.entries(t.interruptions).sort((a,b)=>b[1]-a[1]);
  return '<h3>各科真实专注分布</h3><div style="display:flex;height:12px">'+items.map(([,v],i)=>'<i style="background:hsl('+i*67+' 55% 45%);width:'+v*100/t.focusMinutes+'%"></i>').join('')+'</div><p>'+
    (items.map(([k,v])=>esc(names[k]||k)+' '+v+' 分钟（'+Math.round(v*100/t.focusMinutes)+'%）').join(' · ')||'暂无专注记录')+'</p><p>干扰源 '+(causes.map(([k,v])=>esc(k)+' '+v+' 次').join(' · ')||'暂无记录')+'</p>';
}

function focusCharts(t,names){
  const days=t.daysList.slice(-30),groups=Object.keys(t.focusBySubject);
  const byDay=new Map();
  for(const e of t.events)if(e.source==='focus'){
    const k=e.date+'|'+e.subject;byDay.set(k,(byDay.get(k)||0)+e.minutes);
  }
  return svgLineChart(days.map(label=>({label,value:t.focusByDay.get(label)})),{title:'最近 '+days.length+' 天专注分钟',area:true,ma7:true})+
    (groups.length?svgStackedBar(days,groups.map(k=>({name:names[k]||k,values:days.map(d=>byDay.get(d+'|'+k))})),{title:'每日各科专注'})+
    svgDonutChart(groups.map(k=>({name:names[k]||k,value:t.focusBySubject[k]})),{title:'区间各科专注占比'}):'');
}
