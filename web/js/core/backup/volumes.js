// 使用分块索引记录逻辑文件，每块仍由原 SHA-256 清单独立校验。
const indexPath='volumes/index.json';
const encode=new TextEncoder();
export function packVolumes(files){
  const packed=Object.create(null),index=[],notes=[];
  const group=Object.keys(files).length>1000;
  let counter=0;
  function split(path,value){
    const parts=[];
    for(let i=0;i<value.length;){
      let end=Math.min(value.length,i+800000);
      if(end<value.length&&/[\uD800-\uDBFF]/.test(value[end-1]))end--;
      const key='volumes/'+(counter++)+'.txt';
      packed[key]=value.slice(i,end);parts.push(key);i=end;
    }
    index.push([path,parts]);
  }
  for(const [path,value] of Object.entries(files)){
    if(group&&path.startsWith('weread/notes/'))notes.push([path,value]);
    else if(encode.encode(value).length>5000000)split(path,value);
    else packed[path]=value;
  }
  if(notes.length)split('notes',JSON.stringify(notes));
  if(index.length)packed[indexPath]=JSON.stringify(index);
  return packed;
}
export function unpackVolumes(files,valid){
  const physical=Object.keys(files).filter(k=>k.startsWith('volumes/'));
  if(!physical.length)return files;
  const fail=()=>{throw new Error('备份分块缺失或索引不一致');};
  if(!files[indexPath])fail();
  const index=JSON.parse(files[indexPath]);delete files[indexPath];
  if(!Array.isArray(index))fail();
  let n=0;
  function put(k,v){
    if(!valid(k)||!k.endsWith('.json')||k.startsWith('volumes/')||k in files||typeof v!=='string')fail();
    files[k]=v;
  }
  for(const [path,parts] of index){
    if(!Array.isArray(parts)||!parts.length)fail();
    const data=parts.map(k=>{
      if(k!=='volumes/'+(n++)+'.txt'||!files[k])fail();
      const v=files[k];delete files[k];return v;
    }).join('');
    if(path==='notes'){
      for(const [k,v] of JSON.parse(data)){
        if(!k.startsWith('weread/notes/'))fail();
        put(k,v);
      }
    }else put(path,data);
  }
  if(n+1!==physical.length)fail();
  return files;
}
