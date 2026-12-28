import { equal, fieldDecision, keyedMap, mergedKeys, missingSide } from '../../../shared/merge-engine.js';
export { equal };

function indexById(list,key) {
  const map = keyedMap(list,key,null);
  return map.size === list.length && !map.has(undefined) && !map.has('') ? map : null;
}

/** @param {'local'|'remote'|Map<string, string|{manual:string}>} [prefer] */
export function mergeRecords(base, local, remote, prefer = 'local') {
  const conflicts = [];
  const record = obj => obj && typeof obj === 'object' && !Array.isArray(obj);
  function visit(old, here, there, path) {
    // 归档索引由带版本校验的服务端事务维护，普通同步无权创建或删除它。
    if(path.length===1&&path[0]==='archivedYears')return there;
    const key=path.at(-1);
    const decision=fieldDecision(old,here,there,key);
    if(decision&&!missingSide(old,here,there))return decision.value;
    if (record(here) && record(there) && (record(old) || old === undefined)) {
      // 同一题各自离线练习的次数按独立事件去重。重试或已合并事件不会再加一次。
      if (path[0] === 'algo' && path[1] === 'problems' && path.length === 3 && old &&
          Array.isArray(here.syncAttempts) && Array.isArray(there.syncAttempts)) {
        const existing = new Set(old.syncAttempts || []);
        const fromLocal = here.syncAttempts.filter(id => !existing.has(id));
        const fromRemote = there.syncAttempts.filter(id => !existing.has(id));
        if (fromLocal.length && fromRemote.length &&
            here.attempts === old.attempts + fromLocal.length && there.attempts === old.attempts + fromRemote.length) {
          const extra = fromLocal.filter(id => !fromRemote.includes(id));
          const attempts = there.attempts + extra.length;
          const ids = [...new Set([...there.syncAttempts,...here.syncAttempts])];
          // 云端已确定的轮次优先，后来的独立练习顺延，心得跟随对应的练习。
          const notes = here.practiceNotes.map(note => {
            const pos = ids.indexOf(fromLocal[note.round - old.attempts - 1]);
            return pos < 0 ? note : {...note,round:attempts - ids.length + pos + 1};
          });
          here = {...here,attempts,syncAttempts:ids,practiceNotes:notes};
          there = {...there,attempts,syncAttempts:ids};
        }
      }
      // 同一天首次记录时，一个设备记时长、另一个写笔记，空字段按初始值处理。
      if (!old && path.length === 2 && path[0] === 'days') {
        old = {minutes:0,note:'',episodes:[],problems:[]};
      }
      // 两台设备各自专注的时间要累加，已同步过的同一场计时只算一次。
      if (path.length===2 && path[0]==='days' && here.focusSessions && there.focusSessions) {
        const baseline=new Set((old.focusSessions||[]).map(s=>s.id));
        const added=d=>d.focusSessions.filter(s=>!baseline.has(s.id));
        const sum=list=>list.reduce((n,s)=>n+s.minutes,0);
        const a=added(here), b=added(there);
        if(a.length && b.length && here.minutes===old.minutes+sum(a) && there.minutes===old.minutes+sum(b)){
          const minutes=Math.min(1440,there.minutes+sum(a.filter(s=>!b.some(x=>x.id===s.id))));
          here={...here,minutes};
          there={...there,minutes};
        }
      }
      const merged = {};
      for (const k of new Set([...Object.keys(here),...Object.keys(there)])) {
        const value = visit(old?.[k],here[k],there[k],[...path,k]);
        if (value !== undefined) merged[k] = value;
      }
      return merged;
    }
    if (Array.isArray(here) && Array.isArray(there) && (!old || Array.isArray(old))) {
      const [b,l,r] = [old || [],here,there].map(value=>indexById(value,key));
      if (b && l && r) {
        const out = [];
        for (const id of mergedKeys(l,r)) {
          const item = visit(b.get(id),l.get(id),r.get(id),[...path,id]);
          if (item !== undefined) out.push(item);
        }
        return out;
      }
    }
    // 包括一端删除、另一端仍在编辑的情况。只有用户选定版本后才允许提交。
    conflicts.push({path,local:here,remote:there});
    if(prefer instanceof Map){
      const choice=prefer.get(JSON.stringify(path));
      if(choice==='remote')return there;
      if(choice==='local')return here;
      if(typeof choice==='object'&&typeof choice?.manual==='string'&&typeof here==='string'&&typeof there==='string')return choice.manual;
      throw new Error('冲突内容已变化，请重新比较');
    }
    return prefer === 'remote' ? there : here;
  }
  return {state:visit(base,local,remote,[]), conflicts};
}

// Markdown 行差异，限制比较矩阵大小，超长文本退化为逐行对照。
export function lineChanges(local,remote){
  const a=local.split(/\r?\n/),b=remote.split(/\r?\n/);
  const out=[];
  if(a.length*b.length>250000){
    for(let i=0;i<Math.max(a.length,b.length);i++)if(a[i]!==b[i]){
      if(i<a.length)out.push('- '+(i+1)+' '+a[i]);
      if(i<b.length)out.push('+ '+(i+1)+' '+b[i]);
    }
    return out.join('\n');
  }
  const w=b.length+1,dp=new Uint32Array((a.length+1)*w);
  for(let i=a.length-1;i>=0;i--)for(let j=b.length-1;j>=0;j--){
    const k=i*w+j;
    dp[k]=a[i]===b[j]?dp[k+w+1]+1:Math.max(dp[k+w],dp[k+1]);
  }
  let i=0,j=0;
  while(i<a.length||j<b.length){
    if(i<a.length&&j<b.length&&a[i]===b[j]){i++;j++;continue;}
    if(j===b.length||(i<a.length&&dp[(i+1)*w+j]>=dp[i*w+j+1]))out.push('- '+(i+1)+' '+a[i++]);
    else out.push('+ '+(j+1)+' '+b[j++]);
  }
  return out.join('\n');
}
