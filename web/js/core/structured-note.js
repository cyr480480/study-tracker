const fields={'题目':'statement','标题':'title','正确答案':'answer','解析':'analysis','知识点':'topic','错因':'reasons','标签':'tags','笔记':'note','type':'type',source_id:'source_id'};
export function structuredNote(input){
  const out=Object.create(null);
  function set(key,value){
    const name=Object.hasOwn(fields,key)?fields[key]:Object.values(fields).includes(key)?key:null;
    if(name&&value!==null&&value!==undefined)out[name]=(Array.isArray(value)?value.join(', '):String(value)).trim();
  }
  const text=input.replace(/\r/g,'').trim();
  const block=text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  try{for(const [k,v] of Object.entries(JSON.parse(block?.[1]||text)))set(k,v);return out;}catch{/* 继续读取 Markdown */}
  const yaml=text.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  if(yaml)for(const line of yaml[1].split('\n')){
    const m=line.match(/^([\w\u3400-\u9fff]+):\s*(.+)$/);if(!m)continue;
    try{set(m[1],JSON.parse(m[2]));}catch{set(m[1],m[2].replace(/^[\['"]|[\]'"]$/g,''));}
  }
  const parts=text.slice(yaml?.[0].length||0).split(/^##\s+(题目|标题|正确答案|解析|知识点|错因|标签|笔记)\s*$/gm);
  for(let i=1;i<parts.length;i+=2)set(parts[i],parts[i+1]);
  if(!out.title&&out.statement)out.title=out.statement.split('\n')[0].slice(0,100);
  return out;
}
