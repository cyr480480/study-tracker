const initialsTable='阿八嚓搭蛾发噶哈击喀垃妈拿哦啪期然撒塌挖昔压匝';
const alphabet='abcdefghjklmnopqrstwxyz';
const pinyin=new Intl.Collator('zh-CN-u-co-pinyin');
const cache=new Map();
export function initials(text){
  return text.replace(/[\u3400-\u9fff]/g,c=>{
    if(cache.has(c))return cache.get(c);
    let i=initialsTable.length-1;
    while(i>0&&pinyin.compare(c,initialsTable[i])<0)i--;
    cache.set(c,alphabet[i]);return alphabet[i];
  }).toLowerCase();
}
// 全站中文搜索：n-gram 倒排索引，构建一次并增量失效；多关键词 AND 匹配、标题权重更高。
const CJK=/[\u3400-\u9fff\uf900-\ufaff]/;
export function tokenize(text){
  const norm=String(text||'').toLowerCase().replace(/[\u0000-\u001f]+/g,' ');
  const tokens=new Set();
  let cjkBuf='';
  const flush=()=>{
    if(!cjkBuf)return;
    for(let i=0;i<cjkBuf.length;i++){
      tokens.add(cjkBuf[i]);
      if(i+1<cjkBuf.length)tokens.add(cjkBuf.slice(i,i+2));
    }
    cjkBuf='';
  };
  for(const raw of norm.split(/\s+/).filter(Boolean)){
    const parts=raw.match(/[\u3400-\u9fff]+|[a-z0-9_+#.-]+/g)||[];
    for(const part of parts){
      if(CJK.test(part)){cjkBuf=part;flush();}
      else {
        tokens.add(part);
        for(const piece of part.split(/[^a-z0-9_#]+/).filter(Boolean))if(piece.length>=2)tokens.add(piece);
      }
    }
  }
  return [...tokens];
}
export function buildSearchIndex(items){
  const docs=(items||[]).map((item,index)=>({...item,index,tokens:new Set(),titleLower:String(item.title||'').toLowerCase(),bodyLower:String(item.body||'').toLowerCase()}));
  const map=new Map();
  for(const doc of docs){
    doc.tagsLower=(doc.tags||[]).join(' ').toLowerCase();
    doc.initials=initials(doc.titleLower+' '+doc.tagsLower);
    for(const token of new Set([...tokenize(doc.title),...tokenize(doc.body),...tokenize(doc.tagsLower),...tokenize(doc.initials)])){
      doc.tokens.add(token);
      let set=map.get(token);if(!set){set=new Set();map.set(token,set);}set.add(doc.index);
    }
  }
  return {docs,map,buildMs:0,queryCount:0};
}
export function invalidateSearchIndex(index){return index?{...index,docs:[],map:new Map()}:null;}
function queryTerms(q){
  const norm=String(q||'').toLowerCase().trim();if(!norm)return [];
  const terms=new Set();
  for(const raw of norm.split(/\s+/)){
    if(!raw)continue;
    const hasCjk=CJK.test(raw);
    if(hasCjk){
      const cjk=raw.match(/[\u3400-\u9fff]+/g)||[];
      for(const part of cjk){
        if(part.length===1)terms.add(part);
        else for(let i=0;i<part.length-1;i++)terms.add(part.slice(i,i+2));
      }
      const others=raw.match(/[a-z0-9_+#.-]+/g)||[];
      for(const o of others)if(o.length>=1)terms.add(o);
    }else {
      terms.add(raw);
      for(const piece of raw.split(/[^a-z0-9_#]+/).filter(Boolean))if(piece.length>=2)terms.add(piece);
    }
  }
  return [...terms];
}
export function searchIndex(index,query,options={}){
  const q=String(query||'').trim();
  if(!q)return {groups:[],total:0,terms:[]};
  const filters=[];
  const terms=queryTerms(q.replace(/(?:^|\s)(type|tag|subject|status):(\S+)/gi,(_,key,value)=>{filters.push([key.toLowerCase(),value.toLowerCase()]);return ' ';}));
  if(!terms.length&&!filters.length)return {groups:[],total:0,terms:[]};
  const hits=[],N=index.docs.length;
  let candidates=null;
  const weights=new Map();
  for(const term of terms){
    const set=new Set(index.map.get(term)||[]);
    if(/^[a-z]{2,}$/.test(term))index.docs.forEach((doc,i)=>{if(doc.initials.includes(term))set.add(i);});
    if(!set.size)return {groups:[],total:0,terms};
    weights.set(term,Math.log(1+(N-set.size+.5)/(set.size+.5)));
    if(!candidates)candidates=set;else for(const i of candidates)if(!set.has(i))candidates.delete(i);
  }
  const now=Date.now();
  for(const idx of candidates||index.docs.keys()){
    const doc=index.docs[idx];if(!doc)continue;
    if(options.type&&doc.type!==options.type)continue;
    if(!filters.every(([k,v])=>k==='tag'?(doc.tags||[]).some(tag=>String(tag).toLowerCase()===v):k==='type'?String(doc.type).toLowerCase().startsWith(v):String(doc[k]||'').toLowerCase()===v))continue;
    let score=0;
    for(const term of terms){
      for(const [field,weight,average] of [[doc.titleLower,4,18],[doc.tagsLower,2.5,12],[doc.bodyLower,1,120],[doc.initials,1,20]]){
        if(!field.includes(term))continue;
        const tf=field.split(term,10).length-1;
        score+=weight*weights.get(term)*tf*2.2/(tf+1.2*(.25+.75*field.length/average));
      }
    }
    if(doc.updatedAt>0&&doc.updatedAt<=now)score+=.02/(1+(now-doc.updatedAt)/86400000);
    hits.push({doc,score});
  }
  hits.sort((a,b)=>b.score-a.score||String(a.doc.title).localeCompare(String(b.doc.title),'zh-CN'));
  const limit=Math.max(1,Math.min(200,Number(options.limit)||80));
  const limited=hits.slice(0,limit).map(h=>h.doc);
  const groups=[];
  for(const doc of limited){
    let group=groups.find(g=>g.type===doc.type);
    if(!group){group={type:doc.type,items:[]};groups.push(group);}
    group.items.push(doc);
  }
  return {groups,total:hits.length,terms};
}
export function highlightHtml(text,query){
  const raw=String(text||''),lower=raw.toLowerCase(),q=String(query||'').trim().toLowerCase();
  if(!q)return '';
  const snippets=[];const terms=[...new Set([q,...q.split(/\s+/).filter(Boolean)])].sort((a,b)=>b.length-a.length);
  let pos=0,searchStart=0,steps=0;
  while(searchStart<lower.length&&snippets.length<4&&steps<20){
    steps++;let best=-1,bestTerm='';
    for(const t of terms){if(!t)continue;const idx=lower.indexOf(t,searchStart);if(idx>=0&&(best<0||idx<best||idx===best&&t.length>bestTerm.length)){best=idx;bestTerm=t;}}
    if(best<0)break;
    if(best>pos)snippets.push({text:raw.slice(pos,best),hit:false});
    snippets.push({text:raw.slice(best,best+bestTerm.length),hit:true});
    pos=best+bestTerm.length;searchStart=Math.max(pos,best+1);
  }
  if(pos<raw.length)snippets.push({text:raw.slice(pos),hit:false});
  return snippets.map(s=>s.hit?'<mark>'+escapeSearch(s.text)+'</mark>':escapeSearch(s.text)).join('');
}
function escapeSearch(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
export function snippetAround(text,query,length=90){
  const raw=String(text||'').replace(/\s+/g,' ').trim();const q=String(query||'').trim().toLowerCase();
  let idx=raw.toLowerCase().indexOf(q);
  if(idx<0)idx=raw.toLowerCase().indexOf(q.split(/\s+/)[0]||'');
  if(idx<0)return raw.slice(0,length);
  const start=Math.max(0,idx-Math.floor(length/3));
  return (start>0?'…':'')+raw.slice(start,start+length)+(start+length<raw.length?'…':'');
}

// 不合并倒排表。查询时只访问查询词对应的各分区 posting。
export function combineIndexes(parts){
  const docs=[],offsets=[];
  for(const part of parts){offsets.push(docs.length);for(const doc of part.docs)docs.push(doc);}
  return {docs,map:{get(term){
    const result=new Set();
    parts.forEach((part,i)=>{for(const id of part.map.get(term)||[])result.add(offsets[i]+id);});
    return result.size?result:undefined;
  }}};
}
export async function buildAsync(items){
  if(items.length<=1000)return buildSearchIndex(items);
  let worker,url;
  try{
    const src="import {buildSearchIndex} from "+JSON.stringify(new URL('/js/core/search/index.js',location.href).href)+
      ";self.onmessage=e=>self.postMessage(buildSearchIndex(e.data));";
    url=URL.createObjectURL(new Blob([src],{type:'text/javascript'}));
    worker=new Worker(url,{type:'module'});
    const index=await new Promise((resolve,reject)=>{
      worker.onmessage=e=>resolve(e.data);
      worker.onerror=reject;
      worker.postMessage(items.map(({title,body,type,tags,subject,status,updatedAt})=>({title,body,type,tags,subject,status,updatedAt})));
    });
    index.docs.forEach((d,i)=>{Object.assign(d,items[i]);});
    return index;
  }catch{
    const parts=[];
    for(let i=0;i<items.length;i+=75){
      await new Promise(resolve=>globalThis.requestIdleCallback?requestIdleCallback(resolve,{timeout:80}):setTimeout(resolve,0));
      parts.push(buildSearchIndex(items.slice(i,i+75)));
    }
    return combineIndexes(parts);
  }finally{
    worker?.terminate();
    if(url)URL.revokeObjectURL(url);
  }
}
