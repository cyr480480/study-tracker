const pages=[
  ['today','今日学习','jr jrx xuexi'],['plan','学习计划','jh xxjh'],['courses','课程库','kc kck'],
  ['algo','算法刷题','sf lc hot100'],['mistakes','错题中心','ct ctzx'],['anki','Anki 学习','ak'],
  ['weread','微信读书','wr wxds'],['library','资源库','zyk'],['obsidian','Obsidian 同步','obs'],
  ['records','学习记录','jl xxjl'],['analytics','学习分析','fx'],['health','健康','jk'],
  ['annual','年度报告','ndbg'],['settings','设置与数据','set sz'],['exam','考研','ky'],
  ['exam?subject=math','高数','gs math'],['exam?subject=408','408','408'],
  ['exam?subject=english','英语','yy english'],['exam?subject=politics','政治','zz politics']
];
export function commandPages(q,partial=false){
  return pages.filter(([route,title,keys])=>{
    const aliases=[route,title.toLowerCase(),...keys.split(' ')];
    return aliases.some(x=>partial?x.includes(q):x===q);
  }).map(([route,title])=>({type:'页面',title,route,body:''}));
}
