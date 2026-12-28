import { equal, fieldDecision, keyedMap, mergedKeys, missingSide } from '../../shared/merge-engine.js';


/* ========== 纯数据工具与字段级合并引擎 ========== */
const BS_KEYED_ARRAYS=new Set(['links','interruptions','courses','episodes','tasks','examLogs','resources','mistakes','training','practiceNotes','focusSessions','problems','history','cards','locks']);
// 系统自动维护的顶层元数据：最终值由 bsMergeState 统一写入，不应作为「需人工选择」的业务字段冲突。
function bsIsObj(v){return !!v&&typeof v==='object'&&!Array.isArray(v);}
function bsClone(v){return v===undefined?undefined:JSON.parse(JSON.stringify(v));}
function bsEq(a,b){return equal(a,b);}
function bsKey(name,item,id){
  if(id!==undefined&&id!==null&&id!=='')return String(id);
  if(item==null)return String(item);
  if(typeof item!=='object')return String(item);
  if(name==='episodes')return [item.id||'',item.ep||item.title||'',item.t||'',item.course||''].join('|');
  return JSON.stringify(item);
}
function bsRecordTitle(item){return item&&typeof item==='object'?(item.title||item.name||item.day||item.date||item.id||''):String(item??'');}
function bsCountAdded(key,kpath,val,ctx){
  if(Array.isArray(val)&&BS_KEYED_ARRAYS.has(key)){
    for(const item of val){
      if((item&&typeof item==='object')||typeof item==='string'||typeof item==='number'){
        ctx.addedRecords++;
        if(ctx.added.length<80)ctx.added.push({path:kpath+'['+bsKey(key,item)+']',title:bsRecordTitle(item)});
      }
    }
    return;
  }
  if(key==='days'&&bsIsObj(val)){
    for(const [day,d] of Object.entries(val)){
      if(d&&typeof d==='object'){
        ctx.addedRecords++;
        if(ctx.added.length<80)ctx.added.push({path:kpath+'.'+day,title:day});
      }
    }
  }
}
function bsManualChoice(choice){return bsIsObj(choice)&&Object.hasOwn(choice,'manual')?{value:choice.manual}:null;}
function bsChoiceResolved(choice){return choice==='backup'||choice==='current'||!!bsManualChoice(choice);}
function bsConflict(cur,bak,base,path,ctx,opts){
  const decision=fieldDecision(base,cur,bak,'',true);
  if(decision)return bsClone(decision.value);
  const choice=opts.conflictChoices&&opts.conflictChoices[path];
  if(choice==='backup'){ctx.resolvedConflicts++;return bsClone(bak);}
  if(choice==='current'){ctx.resolvedConflicts++;return bsClone(cur);}
  const manual=bsManualChoice(choice);
  if(manual){ctx.resolvedConflicts++;return bsClone(manual.value);}
  ctx.conflicts.push({path,kind:'modified',current:cur===undefined?null:cur,backup:bak===undefined?null:bak,base:base===undefined?null:base});
  return bsClone(cur);
}
function bsMergeArraySet(cur,bak){
  const out=[];const seen=new Set();
  for(const v of [...cur,...bak]){
    const k=typeof v==='object'?JSON.stringify(v):typeof v+':'+String(v);
    if(seen.has(k))continue;seen.add(k);out.push(bsClone(v));
  }
  return out;
}
function bsMergeKeyed(name,curArr,bakArr,baseArr,path,ctx,opts){
  const index=items=>keyedMap(items,name,(x,id)=>bsKey(name,x,id));
  const baseMap=index(baseArr||[]);
  const curMap=index(curArr);
  const bakMap=index(bakArr);
  const order=[...mergedKeys(curMap,bakMap)];
  const out=[];
  for(const key of order){
    const c=curMap.get(key),b=bakMap.get(key),baseItem=baseMap.get(key);
    const kpath=path+'['+key+']';
    if(c!==undefined&&b!==undefined){
      let merged;
      if(bsIsObj(c)&&bsIsObj(b))merged=bsMergeObject(c,b,baseItem,kpath,ctx,opts);
      else merged=bsConflict(c,b,baseItem,kpath,ctx,opts);
      if(!bsEq(merged,c))ctx.updatedRecords++;
      out.push(merged);
    }else if(c!==undefined){
      out.push(bsClone(c));
    }else if(b!==undefined){
      if(missingSide(baseItem,c,b,true)){
        const choice=opts.conflictChoices&&opts.conflictChoices[kpath];
        const manual=bsManualChoice(choice);
        if(choice==='backup'){
          ctx.resolvedConflicts++;ctx.addedRecords++;
          if(ctx.added.length<80)ctx.added.push({path:kpath,title:bsRecordTitle(b)});
          out.push(bsClone(b));
        }else if(choice==='current'){
          ctx.resolvedConflicts++;
        }else if(manual){
          ctx.resolvedConflicts++;ctx.addedRecords++;
          if(ctx.added.length<80)ctx.added.push({path:kpath,title:bsRecordTitle(manual.value)});
          out.push(bsClone(manual.value));
        }else{
          ctx.conflicts.push({path:kpath,kind:'deleted_in_current',current:null,backup:bsClone(b),base:bsClone(baseItem)});
        }
      }else{
        ctx.addedRecords++;
        if(ctx.added.length<80)ctx.added.push({path:kpath,title:bsRecordTitle(b)});
        out.push(bsClone(b));
      }
    }
  }
  return out;
}
function bsMergeValue(cur,bak,base,path,name,ctx,opts){
  if(bsEq(cur,bak))return bsClone(cur);
  if(Array.isArray(cur)&&Array.isArray(bak)){
    if(BS_KEYED_ARRAYS.has(name)&&(cur.every(x=>bsIsObj(x)||typeof x!=='object')||bak.every(x=>bsIsObj(x)||typeof x!=='object'))){
      return bsMergeKeyed(name,cur,bak,Array.isArray(base)?base:undefined,path,ctx,opts);
    }
    if(cur.every(x=>x==null||typeof x!=='object')&&bak.every(x=>x==null||typeof x!=='object'))return bsMergeArraySet(cur,bak);
    return bsConflict(cur,bak,base,path,ctx,opts);
  }
  if(bsIsObj(cur)&&bsIsObj(bak))return bsMergeObject(cur,bak,base,path,ctx,opts);
  return bsConflict(cur,bak,base,path,ctx,opts);
}
function bsMergeObject(cur,bak,base,path,ctx,opts){
  const c=bsIsObj(cur)?cur:{},b=bsIsObj(bak)?bak:{},bs=bsIsObj(base)?base:{};
  const out={};
  const keys=new Set([...Object.keys(c),...Object.keys(b)]);
  for(const key of keys){
    const hasC=Object.hasOwn(c,key),hasB=Object.hasOwn(b,key);
    const kpath=path?path+'.'+key:key;
    // 元数据字段不参与业务冲突裁决（schema/updatedAt 由 bsMergeState 覆盖，createdAt 保留当前值）。
    if(!path&&hasC&&hasB){const d=fieldDecision(undefined,c[key],b[key],key,true);if(d){out[key]=bsClone(d.value);continue;}}
    if(hasC&&!hasB){out[key]=bsClone(c[key]);continue;}
    if(!hasC&&hasB){
      if(Object.hasOwn(bs,key)){
        const choice=opts.conflictChoices&&opts.conflictChoices[kpath];
        const manual=bsManualChoice(choice);
        if(choice==='backup'){ctx.resolvedConflicts++;out[key]=bsClone(b[key]);bsCountAdded(key,kpath,b[key],ctx);}
        else if(choice==='current'){ctx.resolvedConflicts++;}
        else if(manual){ctx.resolvedConflicts++;out[key]=bsClone(manual.value);bsCountAdded(key,kpath,manual.value,ctx);}
        else ctx.conflicts.push({path:kpath,kind:'deleted_in_current',current:null,backup:bsClone(b[key]),base:bsClone(bs[key])});
      }else{
        out[key]=bsClone(b[key]);
        bsCountAdded(key,kpath,b[key],ctx);
      }
      continue;
    }
    const baseVal=Object.hasOwn(bs,key)?bs[key]:undefined;
    out[key]=bsMergeValue(c[key],b[key],baseVal,kpath,key,ctx,opts);
  }
  return out;
}
function bsPreviewStats(ctx){
  return {addedRecords:ctx.addedRecords,updatedRecords:ctx.updatedRecords,resolvedConflicts:ctx.resolvedConflicts,conflictCount:ctx.conflicts.length,added:ctx.added.slice(0,80)};
}
function bsMergeState(current,backup,baseline,now,opts={}){
  const ctx={addedRecords:0,updatedRecords:0,resolvedConflicts:0,conflicts:[],added:[]};
  const choiceOpts={conflictChoices:opts.conflictChoices||{}};
  let merged;
  if(!current){
    merged=bsClone(backup);
  }else{
    merged=bsMergeObject(current,backup,baseline||null,'',ctx,choiceOpts);
  }
  if(bsIsObj(merged)){
    merged.schema=2;
    merged.updatedAt=now;
    if(!merged.createdAt&&backup&&backup.createdAt)merged.createdAt=backup.createdAt;
  }
  return {state:merged,conflicts:ctx.conflicts,stats:bsPreviewStats(ctx)};
}

export { bsClone, bsIsObj, bsMergeState, bsChoiceResolved, bsEq, bsMergeValue, bsPreviewStats };
