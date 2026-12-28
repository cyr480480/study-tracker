// 三方比较用的是最近一次成功同步的内容，不依赖各设备的系统时钟。
export function equal(a,b) {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

export function itemKey(v,key) {
  if (typeof v === 'string') return v;
  if(key==='links'&&v?.type&&v?.id)return v.type+':'+v.id;
  if(key==='cards'&&v?.kind)return v.kind+':'+v.id;
  return v?.id ?? v?.ep ?? v?.round;
}

export function fieldDecision(old,here,there,key,restore=false){
  if(equal(here,there))return {value:here};
  if(restore&&['schema','updatedAt','createdAt'].includes(key))return {value:here};
  if(restore&&old===undefined)return null;
  if(equal(old,here))return {value:there};
  if(equal(old,there))return {value:here};
  if(!restore){



    if (key === 'updatedAt' || key === 'lastStudied' || key === 'lastAt') {
      if (here != null && there != null) {
        // 日期字段使用 ISO 字符串，不能被 Math.max 转为数字。
        if (here > there) return {value:here};
        return {value:there};
      }
    }
    if (key === 'createdAt' && here && there) return {value:Math.min(here,there)};
    if (key === 'firstDone' && here && there) {
      if (here < there) return {value:here};
      return {value:there};
    }
  }
  return null;
}
export function missingSide(base,current,incoming,restore=false){
  if(current===undefined&&base!==undefined&&(restore||!equal(base,incoming)))return 'deleted_in_current';
  if(incoming===undefined&&base!==undefined&&!restore&&!equal(base,current))return 'deleted_in_incoming';
  return null;
}
export function keyedMap(list,key,fallback){
  const result=new Map();
  for(const v of list){
    const id=itemKey(v,key);
    const k=fallback?fallback(v,id):id;
    result.set(k,v);
  }
  return result;
}
export function mergedKeys(left,right){return new Set([...left.keys(),...right.keys()]);}
