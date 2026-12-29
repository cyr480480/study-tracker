export function analysisTabs(active){
  return '<nav class="plan-actions analysis-tabs" aria-label="分析视角">'+
    [['analytics','周期分析'],['annual','年度报告']].map(([view,label])=>
      '<a class="btn '+(active===view?'primary" aria-current="page':'ghost')+'" href="#/'+view+'">'+label+'</a>').join('')+'</nav>';
}

export function retryHint(view,channel){
  if(!view.errors?.has(channel))return '';
  const label={health:'健康',anki:'Anki',weread:'微信读书'}[channel];
  return '<p role="alert">'+label+'数据暂时无法更新。 <button class="btn sm" '+(view.loading?'disabled ':'')+'data-retry="'+channel+'">重试</button></p>';
}
