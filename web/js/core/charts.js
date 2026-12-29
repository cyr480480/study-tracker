import {esc} from './util.js';
const colors=['java-ink','ok-ink','gold-ink','bad-ink','muted','text'];
const color=i=>'var(--'+colors[i%colors.length]+',var(--text))';
const finite=Number.isFinite;
const fmt=n=>String(Math.round(n*100)/100);
function point(label,interactive=false){return ' tabindex="0" role="'+(interactive?'button':'img')+'" data-point="" aria-label="'+esc(label)+'"';}
function change(v,prev){return finite(prev)?' · 环比 '+(v>=prev?'+':'')+fmt(v-prev):'';}
function frame(content,o,legend='',width=480){
  return '<figure class="chart"><figcaption>'+esc(o.title||'')+'</figcaption><div class="chart-scroll"><svg role="group" aria-label="'+esc(o.title||'数据图')+'" viewBox="0 0 '+width+' 168" style="--chart-width:'+width+'px">'+content+'</svg></div>'+legend+'</figure>';
}
function axes(max,min=0){
  return [0,.5,1].map(v=>'<path stroke="var(--line-2)" d="M48 '+(140-120*v)+'H470"/><text x="44" text-anchor="end" y="'+(144-120*v)+'">'+fmt(min+v*(max-min))+'</text>').join('');
}
function linePath(data,x,y,area){
  let result='',segment=[];
  function flush(){
    if(segment.length){
      result+='<path fill="'+(area?color(0):'none')+'" '+(area?'opacity=".14"':'')+' d="M'+segment.join(' L')+(area?' L'+segment.at(-1).split(' ')[0]+' 140 L'+segment[0].split(' ')[0]+' 140 Z':'')+'"/>';
      segment=[];
    }
  }
  data.forEach((v,i)=>{if(finite(v))segment.push(x(i)+' '+y(v));else flush();});flush();return result;
}
function labels(names,x){
  return names.map((d,i)=>i===0||i===names.length-1||i%Math.ceil(names.length/5)===0&&names.length-i>Math.ceil(names.length/8)?
    '<text x="'+x(i)+'" y="161" text-anchor="'+(i===0?'start':i===names.length-1?'end':'middle')+'">'+esc(String(d).replace(/^\d{4}-/,''))+'</text>':'').join('');
}
export function svgLineChart(series,opts={}){
  const values=series.map(s=>typeof s==='number'?s:s?.value),names=series.map((s,i)=>s?.label||String(i+1));
  const present=values.filter(finite),zoom=opts.zeroBaseline===false&&present.length;
  const lo=zoom?Math.min(...present):0,hi=zoom?Math.max(...present):Math.max(1,...present);
  const padding=zoom?Math.max(1,(hi-lo)*.12):0,min=lo-padding,max=hi+padding;
  const x=i=>50+i*416/Math.max(1,values.length-1),y=v=>140-(v-min)/(max-min)*120;
  let html=axes(max,min)+labels(names,x);
  if(opts.area)html+=linePath(values,x,y,true);
  html+='<g stroke="'+color(0)+'" stroke-width="2">'+linePath(values,x,y,false)+'</g>';
  if(opts.ma7){
    const avg=values.map((_,i)=>{
      const window=values.slice(Math.max(0,i-6),i+1);
      return window.length===7&&window.every(finite)?window.reduce((a,b)=>a+b)/7:null;
    });
    html+='<g stroke="var(--text)" stroke-dasharray="5 3">'+linePath(avg,x,y,false)+'</g>';
  }
  values.forEach((v,i)=>{
    if(finite(v))html+='<circle '+(opts.clickable?'data-chart-day="'+esc(names[i])+'" ':'')+'cx="'+x(i)+'" cy="'+y(v)+'" r="4" fill="'+color(0)+'"'+point(names[i]+' · '+fmt(v)+(opts.unit||'')+change(v,values[i-1]),opts.clickable)+'/>';
  });
  return frame(html,opts,opts.ma7?'虚线为连续 7 日均值':'');
}
export function svgStackedBar(categories,series,opts={}){
  const totals=categories.map((_,i)=>series.reduce((n,s)=>n+(finite(s.values[i])?s.values[i]:0),0));
  const max=Math.max(...totals,1),step=420/Math.max(categories.length,1),x=i=>48+step*(i+.5);
  let html=axes(max)+labels(categories,x);
  categories.forEach((name,i)=>{
    let y=140;
    series.forEach((s,j)=>{
      const v=s.values[i];if(!finite(v))return;
      const h=v*120/max;y-=h;
      html+='<rect x="'+(x(i)-step*.39)+'" y="'+y+'" width="'+step*.78+'" height="'+Math.max(1,h)+'" fill="'+(opts.rest?.includes(i)?'var(--muted)':color(j))+'"'+point(name+' · '+s.name+' '+v+change(v,s.values[i-1]))+'/>';
    });
  });
  return frame(html,opts,series.map((s,i)=>'<span><i style="background:'+color(i)+'"></i>'+esc(s.name)+'</span>').join(' '));
}
export function svgScatterChart(points,opts={}){
  const data=points.filter(p=>finite(p.x)&&finite(p.y)),n=data.length;
  if(n<5)return '<p>'+esc(opts.title||'')+' · 样本不足（当前 '+n+' / 5 天）</p>';
  const xs=data.map(p=>p.x),lo=Math.min(...xs),hi=Math.max(...xs),max=Math.max(1,...data.map(p=>p.y));
  const x=v=>55+405*(v-lo)/(hi-lo||1),y=v=>140-120*v/max;
  let html=axes(max)+labels([fmt(lo),fmt(hi)],i=>i?460:55);
  if(opts.trend&&hi>lo){
    const mx=xs.reduce((a,b)=>a+b)/n,my=data.reduce((s,p)=>s+p.y,0)/n;
    const slope=data.reduce((s,p)=>s+(p.x-mx)*(p.y-my),0)/xs.reduce((s,v)=>s+(v-mx)**2,0);
    const ref=v=>y(Math.max(0,Math.min(max,my+slope*(v-mx))));
    html+='<path d="M55 '+ref(lo)+'L460 '+ref(hi)+'" stroke="var(--muted)" stroke-dasharray="4 3"/>';
  }
  return frame(html+data.map(p=>'<circle fill="'+color(0)+'" cx="'+x(p.x)+'" cy="'+y(p.y)+'" r="5"'+point(p.label+' · '+fmt(p.x)+' / '+fmt(p.y))+'/>').join(''),opts,'n = '+n+' · 仅描述相关性');
}
export function svgDonutChart(segments,opts={}){
  const data=segments.filter(s=>s.value>0&&finite(s.value)),sum=data.reduce((n,s)=>n+s.value,0);
  let start=0;
  if(!sum)return '<p>暂无记录</p>';
  const html=data.map((s,i)=>{
    const pct=s.value/sum*100;
    const circle='<circle cx="80" cy="84" r="56" fill="none" stroke="'+color(i)+'" stroke-width="22" pathLength="100" stroke-dasharray="'+pct+' '+(100-pct)+'" stroke-dashoffset="'+(-start)+'"'+point(s.name+' '+s.value+' · '+fmt(pct)+'%')+'/>';
    start+=pct;return circle;
  }).join('');
  return frame(html+'<text x="80" y="89" text-anchor="middle">'+fmt(sum)+'</text>',opts,data.map((s,i)=>'<span><i style="background:'+color(i)+'"></i>'+esc(s.name)+' '+fmt(s.value*100/sum)+'%</span>').join(' '),160);
}
export function bindChartTooltip(container){
  const tip=document.createElement('output');tip.className='chart-tip';tip.hidden=true;document.body.append(tip);
  const focusedPoint=()=>document.activeElement?.closest('[data-point]');
  function show(event){
    const node=event.target.closest?.('[data-point]')||focusedPoint();tip.hidden=!node;if(!node)return;
    tip.textContent=node.getAttribute('aria-label');
    const r=node.getBoundingClientRect();
    tip.style.left=Math.max(4,Math.min(r.left,innerWidth-tip.offsetWidth-5))+'px';
    tip.style.top=Math.max(4,r.top-tip.offsetHeight-6)+'px';
  }
  for(const name of ['pointerover','pointerdown','focusin'])container.addEventListener(name,show);
  for(const name of ['pointerout','focusout','scroll'])container.addEventListener(name,e=>{
    if(e.type==='pointerout'&&e.pointerType==='touch')return;
    if(e.type!=='focusout'&&focusedPoint()){
      show({target:document.activeElement});
      return;
    }
    tip.hidden=true;
  },true);
}
