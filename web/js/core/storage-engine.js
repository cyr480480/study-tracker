import { KEY } from './config.js';
const marker='idb:';
let db,channel,large=null,version='',pending=Promise.resolve();
export function engineName(){return db?'IndexedDB':'localStorage';}
export function readRaw(){
  const raw=localStorage.getItem(KEY);
  if(!raw?.startsWith(marker))return raw;
  if(version!==raw||!large)throw Error('正在读取跨页更新，请稍后重试');
  return large;
}
function transaction(mode,action){
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('state',mode);
    const req=action(tx.objectStore('state'));
    tx.oncomplete=()=>resolve(req.result);
    tx.onabort=()=>reject(tx.error);
  });
}
async function refresh(){
  const id=localStorage.getItem(KEY);
  if(!id?.startsWith(marker)||id===version)return;
  const row=await transaction('readonly',s=>s.get(KEY));
  if(row?.version!==id)throw Error('本机记录版本不一致');
  large=row.json;version=id;
}
export async function initEngine(){
  try{
    db=await new Promise((resolve,reject)=>{
      const req=indexedDB.open('study-store-v2',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('state');
      req.onsuccess=()=>resolve(req.result);
      req.onerror=()=>reject(req.error);
    });
    await refresh();
    if(typeof BroadcastChannel==='function'){
      channel=new BroadcastChannel(KEY+'/updates');
      channel.onmessage=async()=>{
        try{await refresh();}catch{return;}
        window.dispatchEvent(new StorageEvent('storage',{key:KEY}));
      };
    }
    const raw=readRaw();
    if(raw&&!version)await transaction('readwrite',s=>s.put({json:raw,version:''},KEY));
  }catch{db=null;}
}
export function flushStorage(){return pending;}
export function writeRaw(json,onFailure){
  const big=json.length>=1572864;
  if(!db){localStorage.setItem(KEY,json);return;}
  const id=big?marker+crypto.randomUUID():'';
  if(!big)localStorage.setItem(KEY,json);
  const prior=localStorage.getItem(KEY);
  const previous={large,version};
  if(big){localStorage.setItem(KEY,id);large=json;version=id;}
  pending=pending.then(()=>transaction('readwrite',s=>s.put({version:id,json},KEY))).then(()=>{
    if(big)channel?.postMessage(id);
  }).catch(error=>{
    if(!big){db=null;return;}
    if(localStorage.getItem(KEY)===id){
      large=previous.large;
      version=previous.version;
      if(prior===null)localStorage.removeItem(KEY);
      else localStorage.setItem(KEY,prior);
      onFailure(error);
    }
  });
}
