export function entities(state){
  return [['course',state.courses],['episode',state.courses.flatMap(c=>c.episodes||[])],['resource',state.resources],['problem',state.algo.problems],['mistake',state.mistakes]]
    .flatMap(([type,items])=>(items||[]).map(x=>({type,id:x.id,label:x.title||x.fileName||x.id,links:x.links||[]})));
}
export function backlinks(state){
  const index=new Map();
  for(const item of entities(state))for(const link of item.links){
    const key=link.type+':'+link.id;
    if(!index.has(key))index.set(key,[]);
    index.get(key).push(item);
  }
  return index;
}
export function fromReading(b,n,kind){
  const noteId=kind+':'+(n.id||[n.createTime||'',n.text||n.content||'',n.abstract||''].join('|'));
  return {title:'《'+b.title+'》 · '+(n.chapter||'书摘'),subject:'other',source:'微信读书 · 《'+b.title+'》',
    statement:n.text||n.abstract||n.content,note:n.content||'',tags:['书摘',b.title],
    externalRef:{type:'weread',bookId:b.id,noteId},links:[{type:'weread',id:b.id,label:b.title}]};
}
