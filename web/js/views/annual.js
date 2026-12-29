import {remoteRead,invalidate,loadInsights} from '../core/remote-cache.js';
import {analysisTabs,retryHint} from '../ui/analysis-tabs.js';
/* 年度学习报告：热力图、年度模块汇总、Canvas 长图/横向导出、Markdown 与打印。 */
import { withArchives } from '../core/archives.js';
let state;
import { state as hotState, ui, save } from '../core/store.js';
import { esc, todayStr, toast } from '../core/util.js';
import { annualReport, annualMarkdown } from '../core/annual.js';
import { segmentPlan, buildAnnualPdf, annualObsidianNote, annualObsidianImageName } from '../core/annual-export.js';
import { download } from '../features/backup.js';
import { openDay } from '../ui/modal.js';

const an={year:'',metric:'minutes',loading:false,data:null,loadedAt:0,privacy:{health:false,course:false},lastReport:null};
// 健康历史按年分页读取（V18.1）：不再受默认最近 90 天限制；旧版数组响应自动兼容。
async function fetchHealthYear(year){
  const rows=[];let cursor='';
  for(let i=0;i<12;i++){
    const r=await remoteRead('/api/health?year='+encodeURIComponent(year)+'&limit=400'+(cursor?'&cursor='+encodeURIComponent(cursor):''));
    const j=await r.json();
    if(Array.isArray(j)){rows.push(...j);break;}
    if(!j||!Array.isArray(j.rows))throw Error('健康记录格式异常');
    rows.push(...j.rows);
    if(!j.nextCursor)break;
    cursor=j.nextCursor;
  }
  return rows;
}
function fetchExtra(channel=''){
  const year=Number(an.year)||Number(todayStr().slice(0,4));
  return loadInsights(an,()=>fetchHealthYear(year),()=>{if(ui.view==='annual')renderAnnual();},channel);
}
function metricLabel(m){return m==='minutes'?'学习时长':m==='episodes'?'完成课时':'刷题数';}
function heatLevel(v,max){if(!v)return 0;const ratio=v/Math.max(1,max);return ratio>0.75?4:ratio>0.5?3:ratio>0.25?2:1;}
function heatHtml(r){
  const list=r.heatmap[an.metric]||r.heatmap.minutes;
  const max=Math.max(1,...list.map(x=>x.value));
  const start=r.range.start;const lead=(new Date(start+'T00:00:00Z').getUTCDay()+6)%7;
  const cells=[];
  for(let i=0;i<lead;i++)cells.push('<span class="ann-heat empty" aria-hidden="true"></span>');
  for(const cell of list){
    const level=cell.future?'future':heatLevel(cell.value,max);
    cells.push(`<button type="button" class="ann-heat l${level}" data-ann-day="${cell.date}" title="${cell.date} · ${metricLabel(an.metric)} ${cell.value}${cell.future?' · 未发生日期':cell.value?'':' · 无记录或零值'}" aria-label="${cell.date} ${metricLabel(an.metric)} ${cell.value}" ${cell.future?'disabled':''}></button>`);
  }
  return `<div class="ann-heatmap-wrap"><div class="ann-heatmap" role="grid" aria-label="${r.year} 年 ${metricLabel(an.metric)}热力图">${cells.join('')}</div></div>
    <div class="ann-heat-legend"><span>无记录</span><i class="l0"></i><i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i><span>高 · ${max} ${an.metric==='minutes'?'分钟':''}</span><span class="future-key">□ 未来日期</span></div>`;
}
function bars(entries,color='#4f8ff7'){
  const max=Math.max(1,...entries.map(x=>x[1]));
  return entries.length?`<div class="an-bars">${entries.map(([l,v])=>`<div><span class="an-bar-label">${esc(l)}</span><span class="an-bar-track"><i style="width:${v/max*100}%;background:${color}"></i></span><b>${v}</b></div>`).join('')}</div>`:'<p class="help">本年度暂无相关记录。</p>';
}
function renderBody(r){
  const o=r.overview,algo=r.algorithm,read=r.reading,anki=r.anki,health=r.health;
  const months=Array.from({length:12},(_,i)=>(i+1)+'月');
  const monthMinutes=months.map((m,i)=>{const k=r.year+'-'+String(i+1).padStart(2,'0');return [m,(r.heatmap.minutes||[]).filter(x=>x.date.startsWith(k)).reduce((n,x)=>n+x.value,0)];});
  const bestHourText=o.bestHour?`${String(o.bestHour[0]).padStart(2,'0')}:00 时段`:'暂无时段样本';
  return `<div class="stat-grid cols-3">
      <div class="stat gold"><div class="k">年度学习时长</div><div class="v">${o.totalMinutes}<small>分钟</small></div><div class="s">约 ${(o.totalMinutes/60).toFixed(1)} 小时</div></div>
      <div class="stat blue-top"><div class="k">学习天数</div><div class="v">${o.studyDays}<small>天</small></div><div class="s">${r.leap?'闰年 366':'平年 365'} 天周期</div></div>
      <div class="stat green"><div class="k">最长连续学习</div><div class="v">${o.longestStreak}<small>天</small></div><div class="s">最常学习时段 ${bestHourText}</div></div>
      <div class="stat"><div class="k">年度完成课时</div><div class="v">${r.courses.lessonsDone}<small>节</small></div><div class="s">年度结课 ${r.courses.finishedCourses} 门</div></div>
      <div class="stat"><div class="k">年度算法完成</div><div class="v">${algo.finished}<small>道</small></div><div class="s">独立完成 ${algo.independent} / 练习 ${algo.trainings} 次</div></div>
      <div class="stat green"><div class="k">年度阅读 / Anki</div><div class="v">${read.available?read.booksThisYear.length:'—'}<small>本</small></div><div class="s">${anki.available?`Anki 作答 ${anki.answers} 次`:'Anki 暂无快照'}</div></div>
    </div>
    <div class="plan-grid">
      <section class="card ann-card"><div class="card-h"><h3>${r.year} 学习热力图</h3><span class="hint">按北京时间自然日 · ${r.leap?'366':'365'} 天</span></div>
        <div class="ann-metrics">${[['minutes','学习时长'],['episodes','完成课时'],['problems','刷题数']].map(([k,l])=>`<button class="algo-chip ${an.metric===k?'on':''}" data-ann-metric="${k}">${l}</button>`).join('')}</div>
        ${heatHtml(r)}
        <p class="help">颜色按学习量深浅分级；未发生的未来日期单独显示为斜纹边框，零值/无记录明确区分。点任意历史日期可查看当日学习记录。</p></section>
      <section class="card ann-card"><div class="card-h"><h3>年度月度趋势</h3></div>${bars(monthMinutes,'#f0a11f')}
        <p class="help">${o.bestDay?`学习最久的一天：${o.bestDay.date}（${o.bestDay.minutes} 分钟）。`:'本年度还没有学习时长记录。'} 年度平均每个自然日 ${o.avgPerDayAll} 分钟，活跃学习日平均 ${o.avgPerActiveDay} 分钟。</p></section>
    </div>
    <div class="plan-grid">
      <section class="card"><div class="card-h"><h3>年度课程与考研</h3></div>
        <div class="study-metrics"><div>完成课时<b>${r.courses.lessonsDone} 节</b></div><div>年度结课<b>${r.courses.finishedCourses} 门</b></div><div>累计课程<b>${(state.courses||[]).length} 门</b></div><div>累计课时<b>${r.courses.lessonsTotal} 节</b></div></div>
        ${r.courses.progressCompleted.length?`<p class="help">年度结课：${r.courses.progressCompleted.map(t=>esc(t)).join('、')}</p>`:'<p class="help">本年度没有归档结课的课程。</p>'}
        <p class="help">年度目标完成率 ${r.goal.rate==null?'未设置':r.goal.rate+'% · '+r.overview.totalMinutes+' / '+r.goal.minutes+' 分钟'}</p>
        <div class="ann-goal-row"><label for="yearTarget" class="help">年度目标（分钟）</label><input type="number" id="yearTarget" min="0" max="527040" value="${r.goal.minutes}"><button type="button" id="saveYearTarget" class="btn sm blue">保存目标</button></div><p class="help">按所选年份保存，填 0 清除目标。按年度累计学习分钟计算。</p></section>
      <section class="card"><div class="card-h"><h3>年度算法报告</h3></div>
        <div class="study-metrics"><div>年度完成<b>${algo.finished} 道</b></div><div>年度练习<b>${algo.trainings} 次</b></div><div>独立完成<b>${algo.independent} 次</b></div><div>独立比例<b>${algo.independentRate==null?'—':algo.independentRate+'%'}</b></div></div>
        <p class="help">年度算法掌握率 ${algo.masteryRate==null?'暂无完整数据':algo.masteryRate+'%（'+algo.masteredYear+' / '+algo.finished+'）'}。分母为当年首次完成的题，当年按当前状态，往年按该年最后保存的状态计算。可核实 ${algo.known} 道。年度完成题目难度：${Object.entries(algo.difficulty).map(([k,v])=>esc(k)+' '+v).join('、')||'暂无'}。</p>
        <p class="help">高频知识点：${algo.topTopics.map(([k,v])=>esc(k)+' '+v).join('、')||'暂无'}；高频错因：${algo.topReasons.map(([k,v])=>esc(k)+' '+v).join('、')||'暂无'}。</p></section>
    </div>
    <section class="card ann-card"><div class="card-h"><h3>年度阅读书墙</h3><span class="hint">${read.available?'来自微信读书缓存快照':'暂无数据'}</span></div>
      ${retryHint(an,'weread')||(read.available?`<div class="ann-shelf">${read.booksThisYear.slice(0,12).map(b=>`<div class="ann-book"><span class="ann-cover" style="background:${b.cover?'#222':'var(--soft-3)'}">${b.cover?`<img src="${esc(b.cover)}" alt="" loading="lazy" referrerpolicy="no-referrer">`:'<b>'+esc((b.title||'书').slice(0,1))+'</b>'}</span><div><b title="${esc(b.title)}">${esc(b.title)}</b><small>${esc(b.author||'')}</small><em>${b.finished?'已读完':(b.last?'最近阅读':'在读')}${b.progress?.percent!=null?' · '+esc(b.progress.percent)+'%':''}</em></div></div>`).join('')}</div>
        <div class="study-metrics"><div>本年度最近阅读<b>${read.booksThisYear.length} 本</b></div><div>书架总数<b>${read.shelfCount} 本</b></div><div>年度阅读时长<b>${read.yearSeconds==null?'暂无该年快照':Math.round(read.yearSeconds/60)+' 分钟'}</b></div><div>缓存笔记计数<b>${read.notesCached}</b></div></div>
        <p class="help">${esc(read.note)} 无法确定读完日期的书籍不会冒充年度读完。</p>`:`<p class="help">${esc(read.note)} 年度阅读书墙仅在连接微信读书并读取到缓存书架后展示；不会把累计书架全部当作当年阅读。</p>`)}</section>
    <div class="plan-grid">
      <section class="card"><div class="card-h"><h3>年度 Anki 报告</h3></div>
        ${retryHint(an,'anki')||(anki.available?`<div class="study-metrics"><div>全年作答<b>${anki.answers} 次</b></div><div>全年用时<b>${Math.round(anki.ms/60000)} 分钟</b></div><div>有效天数<b>${anki.days} 天</b></div><div>最活跃月份<b>${anki.bestMonth?anki.bestMonth[0]+' 月（'+anki.bestMonth[1]+' 次）':'—'}</b></div></div>
        ${bars(['重来','困难','良好','简单'].map((l,i)=>[l,anki.ratings[i]]),'#4f8ff7')}<p class="help">${esc(anki.note)}</p>`:`<p class="help">${esc(anki.note)}</p>`)}</section>
      <section class="card"><div class="card-h"><h3>年度健康与生活回顾</h3></div>
        ${retryHint(an,'health')||(health.available?`<div class="study-metrics"><div>健康记录<b>${health.days} 天</b></div><div>平均睡眠<b>${health.avgSleep==null?'—':health.avgSleep.toFixed(1)+' h'}</b></div><div>睡眠评分<b>${health.avgScore==null?'—':Math.round(health.avgScore)}</b></div><div>平均步数<b>${health.avgSteps==null?'—':Math.round(health.avgSteps)}</b></div></div><p class="help">${esc(health.note)} 仅描述已保存记录，不提供医疗诊断。</p>`:`<p class="help">${esc(health.note)}</p>`)}</section>
    </div>
    <p class="help ann-coverage">${esc(r.coverage.note)}</p>`;
}
export function renderAnnual(){
  state=withArchives(hotState,()=>{if(ui.view==='annual')renderAnnual();});
  const el=document.getElementById('view-annual');if(!el)return;
  if((!an.data||Date.now()-an.loadedAt>60000)&&!an.loading)fetchExtra();
  const current=Number(todayStr().slice(0,4));const year=Number(an.year)||current;
  const r=annualReport(state,year,{health:an.data?.health||[],anki:an.data?.anki||null,weread:an.data?.weread||null});
  if(an.year!==String(year))an.year=String(year);
  an.lastReport=r;
  const years=[];const minYear=Math.min(current-3,...Object.keys(state.days||{}).map(k=>Number(k.slice(0,4))).filter(Number.isFinite));
  for(let y=current;y>=Math.max(2018,Math.min(minYear||current,current-5));y--)years.push(y);
  el.innerHTML=analysisTabs('annual')+`<div class="page-head"><div><h1>年度报告</h1><div class="sub">精选年度回顾：只汇总真实学习记录，支持手机长图与 Markdown 导出。</div></div>
    <div class="head-actions"><select id="annYear" aria-label="选择年份">${years.map(y=>`<option value="${y}" ${y===year?'selected':''}>${y} 年</option>`).join('')}</select><button class="btn primary" id="annLong">下载手机长图</button><details class="action-menu"><summary class="btn">更多导出 ▾</summary><div><button class="btn" id="annMd">导出 Markdown</button><button class="btn" id="annObs">导出 Obsidian</button><button class="btn" id="annPdf">下载 PDF</button><button class="btn" id="annPrint">打印</button><button class="btn blue" id="annWide">下载横向总结图</button><button class="btn" id="annSeg">下载分段图</button></div></details></div></div>
    <section class="card ann-hero"><div class="ann-hero-main"><span class="ann-year">${r.year}</span><h2>${oLine(r)}</h2><p>${r.leap?'闰年 366 天':'平年 365 天'} · 截止 ${todayStr()}</p></div>
      <div class="ann-privacy"><b>导出隐私选项</b><label><input type="checkbox" data-ann-privacy="health" ${an.privacy.health?'checked':''}> 隐藏健康信息</label><label><input type="checkbox" data-ann-privacy="course" ${an.privacy.course?'checked':''}> 隐藏详细课程名称</label><span class="hint">导出时生效，封面缺失或跨域时自动使用文字占位。</span></div></section>
    ${renderBody(r)}`;
}
function oLine(r){const o=r.overview;return `这一年，你学习了 ${o.studyDays} 天，累计 ${o.totalMinutes} 分钟。`;}
function rrect(ctx,x,y,w,h,radius,fill){ctx.beginPath();ctx.moveTo(x+radius,y);ctx.arcTo(x+w,y,x+w,y+h,radius);ctx.arcTo(x+w,y+h,x,y+h,radius);ctx.arcTo(x,y+h,x,y,radius);ctx.arcTo(x,y,x+w,y,radius);ctx.closePath();ctx.fillStyle=fill;ctx.fill();}
function wrapText(ctx,text,x,y,maxWidth,lineHeight,maxLines=2){
  const chars=String(text||'');let line='',lines=0;
  for(const ch of chars){const test=line+ch;if(ctx.measureText(test).width>maxWidth&&line){ctx.fillText(line,x,y+lines*lineHeight);lines++;line=ch;if(lines>=maxLines)return lines;}else line=test;}
  if(line&&lines<maxLines){ctx.fillText(line,x,y+lines*lineHeight);lines++;}
  return lines;
}
function drawAnnual(data,width,height,mode='long',privacy={}){
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext('2d');const style=getComputedStyle(document.documentElement);
  const bg=style.getPropertyValue('--bg').trim()||'#0a0f16',card=style.getPropertyValue('--card').trim()||'#111924',text=style.getPropertyValue('--text').trim()||'#fff',muted=style.getPropertyValue('--muted').trim()||'#94a3b8',brand='#f0a11f';
  ctx.fillStyle=bg;ctx.fillRect(0,0,width,height);
  const o=data.overview,algo=data.algorithm,anki=data.anki,read=data.reading,health=data.health;
  const pad=mode==='wide'?70:64;let y=pad+30;
  ctx.fillStyle=brand;ctx.font='700 64px "Microsoft YaHei","PingFang SC",sans-serif';ctx.fillText(String(data.year),pad,y+50);
  ctx.fillStyle=text;ctx.font='700 38px "Microsoft YaHei","PingFang SC",sans-serif';ctx.fillText(mode==='wide'?'年度学习报告':'我的年度学习报告',pad+230,y+40);
  ctx.fillStyle=muted;ctx.font='22px "Microsoft YaHei","PingFang SC",sans-serif';ctx.fillText(oLine(data),pad,y+100);
  const finished=data.courses?.progressCompleted||[];
  const courseLine=privacy.course?'年度结课：已隐藏（隐私选项）':('年度结课：'+(finished.length?finished.slice(0,3).join('、')+(finished.length>3?' 等 '+finished.length+' 门':''):'本年度暂无归档结课课程'));
  ctx.fillStyle=muted;ctx.font='20px "Microsoft YaHei","PingFang SC",sans-serif';ctx.fillText(courseLine,pad,y+132);y+=160;
  const wide=mode==='wide';
  const cols=wide?8:2;const gap=wide?14:24;const cardW=(width-pad*2-gap*(cols-1))/cols;const cardH=wide?112:190;
  const stats=[['年度学习时长',o.totalMinutes+' 分钟'],['学习天数',o.studyDays+' 天'],['最长连续',o.longestStreak+' 天'],['完成课时',o.lessonsDone+' 节'],['算法完成',algo.finished+' 道'],['目标完成率',data.goal.rate==null?'未设置':data.goal.rate+'%'],['年度阅读',read.available?read.booksThisYear.length+' 本':'暂无数据'],['Anki 作答',anki.available?anki.answers+' 次':'暂无快照']];
  stats.forEach((s,i)=>{
    const cx=pad+(i%cols)*(cardW+gap),cy=y+Math.floor(i/cols)*(cardH+gap);
    rrect(ctx,cx,cy,cardW,cardH,wide?18:24,card);
    ctx.fillStyle=muted;ctx.font=(wide?'18px ':'22px ')+'"Microsoft YaHei","PingFang SC",sans-serif';
    ctx.fillText(s[0],cx+(wide?18:26),cy+(wide?34:48));
    ctx.fillStyle=i===0||i===2?brand:text;ctx.font=(wide?'700 32px ':'700 46px ')+'"Microsoft YaHei","PingFang SC",sans-serif';
    wrapText(ctx,s[1],cx+(wide?18:26),cy+(wide?78:112),cardW-(wide?36:52),wide?30:44,wide?1:2);
  });
  y+=Math.ceil(stats.length/cols)*(cardH+gap)+(wide?14:20);
  // 热力图：按年份起始星期与天数动态计算周列数（可能 53 或 54 列），格子宽度反算防裁切。
  ctx.fillStyle=muted;ctx.font=(wide?'700 24px ':'700 28px ')+'"Microsoft YaHei","PingFang SC",sans-serif';
  const lead=(new Date(data.range.start+'T00:00:00Z').getUTCDay()+6)%7;
  const weekColumns=Math.ceil((lead+data.range.days.length)/7);
  ctx.fillText('年度学习热力图 · 自然日 '+data.range.days.length+' 天 · '+weekColumns+' 周列',pad,y);y+=wide?36:42;
  const heatW=width-pad*2;const hGap=wide?4:3;const cell=Math.max(4,Math.floor((heatW-(weekColumns-1)*hGap)/weekColumns));const maxV=Math.max(1,...data.heatmap.minutes.map(x=>x.value));
  const startY=y;
  data.heatmap.minutes.forEach((cellData,i)=>{const idx=i+lead;const col=Math.floor(idx/7),row=idx%7;const cx=pad+col*(cell+hGap),cy=startY+row*(cell+hGap);let color='#263142';if(cellData.future)color='#1a2433';else{const lv=heatLevel(cellData.value,maxV);color=lv===0?'#263142':lv===1?'#3d5a7a':lv===2?'#4f8ff7':lv===3?'#f0a11f':'#ffd479';}rrect(ctx,cx,cy,cell,cell,Math.min(4,cell/3),color);});
  y=startY+7*(cell+hGap)+(wide?20:28);
  // 摘要块
  const sections=[];
  sections.push(['年度算法', [['完成题目',algo.finished+' 道'],['练习次数',algo.trainings+' 次'],['独立比例',algo.independentRate==null?'—':algo.independentRate+'%'],['年度掌握率',algo.masteryRate==null?'暂无完整数据':algo.masteryRate+'%']]]);
  if(!privacy.health)sections.push(['年度健康', health.available?[['健康记录',health.days+' 天'],['平均睡眠',health.avgSleep==null?'—':health.avgSleep.toFixed(1)+' 小时'],['平均评分',health.avgScore==null?'—':Math.round(health.avgScore)],['平均步数',health.avgSteps==null?'—':Math.round(health.avgSteps)]]:[['状态','本年度暂无健康记录']]]);
  else sections.push(['年度健康',[['隐私','已隐藏']]]);
  sections.push(['年度阅读',read.available?[['本年度阅读',read.booksThisYear.length+' 本'],['书架总数',read.shelfCount+' 本'],['年度时长',read.yearSeconds==null?'暂无该年快照':Math.round(read.yearSeconds/60)+' 分钟'],['数据说明','仅统计缓存快照']]:[['状态',read.note]]]);
  if(wide){
    // 横向画布：摘要采用两列区块、区块内四列小卡，避免纵向溢出与页脚重叠。
    const blockGap=24,itemCols=4,itemGap=14,itemH=60,rowGap=10,blockW=(width-pad*2-blockGap)/2;
    const layout=items=>({colsUsed:items.length===1?1:itemCols,rows:Math.ceil(items.length/(items.length===1?1:itemCols))});
    for(let bi=0;bi<sections.length;bi+=2){
      const rowSec=sections.slice(bi,bi+2);
      const maxRows=Math.max(...rowSec.map(([,items])=>layout(items).rows));
      const blockH=40+maxRows*(itemH+rowGap)-rowGap;
      if(y+blockH>height-70)break;
      rowSec.forEach(([title,items],ci)=>{
        const bx=pad+ci*(blockW+blockGap);
        const colsUsed=layout(items).colsUsed;
        const itemW=colsUsed===1?blockW:(blockW-(itemCols-1)*itemGap)/itemCols;
        ctx.fillStyle=muted;ctx.font='700 26px "Microsoft YaHei","PingFang SC",sans-serif';ctx.fillText(title,bx,y+24);
        items.forEach((it,j)=>{
          const r=Math.floor(j/colsUsed),c=j%colsUsed;
          const cx=bx+c*(itemW+itemGap),cy=y+40+r*(itemH+rowGap);
          rrect(ctx,cx,cy,itemW,itemH,14,card);
          ctx.fillStyle=muted;ctx.font='17px "Microsoft YaHei","PingFang SC",sans-serif';ctx.fillText(it[0],cx+14,cy+23);
          ctx.fillStyle=text;ctx.font='700 20px "Microsoft YaHei","PingFang SC",sans-serif';wrapText(ctx,String(it[1]),cx+14,cy+47,itemW-28,22,1);
        });
      });
      y+=blockH+18;
    }
  }else{
    for(const [title,items] of sections){
      ctx.fillStyle=muted;ctx.font='700 28px "Microsoft YaHei","PingFang SC",sans-serif';ctx.fillText(title,pad,y);y+=24;
      const sw=(width-pad*2-20)/2;const rows=Math.ceil(items.length/2);
      items.forEach((it,i)=>{const cx=pad+(i%2)*(sw+20),cy=y+Math.floor(i/2)*92;rrect(ctx,cx,cy,sw,80,16,card);ctx.fillStyle=text;ctx.font='700 24px "Microsoft YaHei","PingFang SC",sans-serif';ctx.fillText(it[0],cx+20,cy+34);ctx.fillStyle=muted;ctx.font='20px "Microsoft YaHei","PingFang SC",sans-serif';wrapText(ctx,String(it[1]),cx+20,cy+64,sw-40,24,1);});
      y+=rows*92+12;
    }
  }
  ctx.fillStyle=muted;ctx.font='18px "Microsoft YaHei","PingFang SC",sans-serif';ctx.fillText('学习打卡 · 基于真实本机记录与云端快照生成 · '+todayStr(),pad,height-42);
  return canvas;
}
function downloadCanvas(canvas,name){
  canvas.toBlob(blob=>{if(!blob){toast('图片生成失败','err');return;}const a=document.createElement('a');const url=URL.createObjectURL(blob);a.href=url;a.download=name;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(url);a.remove();},1500);toast('已生成 '+name,'ok');},'image/png');
}
let fflateP=null;
async function loadFflateAnnual(){
  if(fflateP)return fflateP;
  fflateP=new Promise((resolve,reject)=>{
    if(globalThis.fflate)return resolve(globalThis.fflate);
    const sc=document.createElement('script');sc.src='/vendor/fflate.js';sc.onload=()=>{sc.remove();globalThis.fflate?resolve(globalThis.fflate):reject(new Error('压缩组件不可用'));};sc.onerror=()=>{sc.remove();fflateP=null;reject(new Error('无法加载本地压缩组件'));};document.head.appendChild(sc);
  });
  return fflateP;
}
function canvasBlob(canvas,type,quality){return new Promise((resolve,reject)=>{try{canvas.toBlob(b=>b?resolve(b):reject(new Error('画布导出失败')),type,quality);}catch(e){reject(e);}});}
async function canvasPngBytes(canvas){return new Uint8Array(await (await canvasBlob(canvas,'image/png')).arrayBuffer());}
function downloadBytes(name,bytes,mime){download(name,new Blob([bytes],{type:mime||'application/octet-stream'}),mime||'application/octet-stream');}

export async function exportAnnualPdf(report,privacy=an.privacy){
  if(!report)throw new Error('年度报告尚未生成');
  const canvas=drawAnnual(report,1080,2100,'long',privacy);
  const blob=await canvasBlob(canvas,'image/jpeg',0.92);
  const jpeg=new Uint8Array(await blob.arrayBuffer());
  const pdf=buildAnnualPdf(jpeg,canvas.width,canvas.height);
  downloadBytes('年度学习报告-'+report.year+'.pdf',pdf,'application/pdf');
  return {bytes:pdf.length,width:canvas.width,height:canvas.height};
}
export async function exportAnnualSegments(report,privacy=an.privacy,segmentHeight=1250){
  if(!report)throw new Error('年度报告尚未生成');
  const fflate=await loadFflateAnnual();
  const canvas=drawAnnual(report,1080,2100,'long',privacy);
  const plan=segmentPlan(canvas.width,canvas.height,{segmentHeight});
  const files={};
  for(const seg of plan){
    const c=document.createElement('canvas');c.width=seg.width;c.height=seg.height;
    const ctx=c.getContext('2d');ctx.drawImage(canvas,seg.x,seg.y,seg.width,seg.height,0,0,seg.width,seg.height);
    files['年度学习报告-'+report.year+'-分段'+(seg.index+1)+'.png']=await canvasPngBytes(c);
  }
  const zipped=fflate.zipSync(files,{level:6});
  downloadBytes('年度学习报告-'+report.year+'-分段图.zip',zipped,'application/zip');
  return {segments:plan.length,height:canvas.height,files:Object.keys(files),bytes:zipped.length};
}
export async function exportAnnualObsidian(report,privacy=an.privacy){
  if(!report)throw new Error('年度报告尚未生成');
  const fflate=await loadFflateAnnual();
  const canvas=drawAnnual(report,1080,2100,'long',privacy);
  const png=await canvasPngBytes(canvas);
  const imageName=annualObsidianImageName(report.year);
  const note=annualObsidianNote(report,{privacy,imageName});
  const zipped=fflate.zipSync({[note.filename]:fflate.strToU8(note.content),[note.attachmentPath]:png},{level:6});
  downloadBytes('年度学习报告-'+report.year+'-Obsidian.zip',zipped,'application/zip');
  return {note:note.filename,attachment:note.attachmentPath,files:[note.filename,note.attachmentPath],bytes:zipped.length};
}

document.getElementById('view-annual').addEventListener('change',e=>{
  if(ui.view!=='annual')return;
  if(e.target.id==='annYear'){an.year=e.target.value;an.data=null;an.errors=null;an.loading=false;renderAnnual();}
  if(e.target.dataset?.annPrivacy){an.privacy[e.target.dataset.annPrivacy]=e.target.checked;}
});
document.getElementById('view-annual').addEventListener('click',e=>{
  if(ui.view!=='annual')return;
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.retry){invalidate(b.dataset.retry);fetchExtra(b.dataset.retry);return;}
  if(b.id==='saveYearTarget'){
    const input=document.getElementById('yearTarget');
    if(!Number.isInteger(input.valueAsNumber)||!input.reportValidity()){toast('请输入有效分钟数','err');return;}
    state.settings.annualGoals={...state.settings.annualGoals,[an.year]:input.valueAsNumber};
    if(save()){renderAnnual();toast('已保存该年度目标','ok');}
    return;
  }
  if(an.loading&&/^ann(Md|Obs|Pdf|Print|Long|Wide|Seg)$/.test(b.id)){toast('正在读取该年数据，请稍后导出');return;}
  if(b.dataset.annMetric){an.metric=b.dataset.annMetric;renderAnnual();return;}
  if(b.dataset.annDay){if(b.disabled)return;openDay(b.dataset.annDay);return;}
  const r=an.lastReport;
  if(b.id==='annMd'){if(r){download('年度学习报告-'+r.year+'.md',annualMarkdown(r,an.privacy),'text/markdown');toast('已导出年度报告 Markdown（隐私选项已生效）','ok');}return;}
  if(b.id==='annObs'){if(r){b.disabled=true;exportAnnualObsidian(r,an.privacy).then(x=>toast('已导出 Obsidian 笔记包（'+x.files.length+' 个文件）','ok')).catch(e=>toast('Obsidian 导出失败：'+e.message,'err')).finally(()=>{b.disabled=false;});}return;}
  if(b.id==='annPdf'){if(r){b.disabled=true;exportAnnualPdf(r,an.privacy).then(x=>toast('已导出 PDF（'+Math.round(x.bytes/1024)+' KB）','ok')).catch(e=>toast('PDF 导出失败：'+e.message,'err')).finally(()=>{b.disabled=false;});}return;}
  if(b.id==='annPrint'){window.print();return;}
  if(b.id==='annLong'&&r){const c=drawAnnual(r,1080,2100,'long',an.privacy);downloadCanvas(c,'年度学习报告-'+r.year+'-长图.png');return;}
  if(b.id==='annWide'&&r){const c=drawAnnual(r,1920,1080,'wide',an.privacy);downloadCanvas(c,'年度学习报告-'+r.year+'-横向.png');return;}
  if(b.id==='annSeg'){if(r){b.disabled=true;exportAnnualSegments(r,an.privacy).then(x=>toast('已导出分段图（共 '+x.segments+' 段）','ok')).catch(e=>toast('分段图导出失败：'+e.message,'err')).finally(()=>{b.disabled=false;});}return;}
});
window.addEventListener('study-account-changed',()=>{Object.assign(an,{ticket:null,loading:false,data:null,loadedAt:0,lastReport:null,errors:null});});
