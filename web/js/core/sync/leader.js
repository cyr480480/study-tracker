// 多标签页协调：BroadcastChannel + localStorage 租约；通道不可用时仍由 Web Locks 串行写入。
import { syncLeaderKey } from '../account-scope.js';
export function createSyncCoordinator(account,options={}){
  const key=syncLeaderKey(account||'anonymous');
  const id=options.id||('tab-'+Math.random().toString(36).slice(2)+'-'+Date.now().toString(36));
  const now=options.now||(()=>Date.now());
  const storage=options.storage||globalThis.localStorage;
  const Channel=options.BroadcastChannel||globalThis.BroadcastChannel;
  let channel=null;
  const listeners=new Set();
  function read(){try{return JSON.parse(storage.getItem(key)||'{}');}catch{return {};}}
  function acquire(){
    const cur=read(),t=now();
    if(!cur.id||cur.id===id||Number(cur.expires||0)<t){
      try{storage.setItem(key,JSON.stringify({id,expires:t+20000}));}catch{/* 忽略 */}
      return true;
    }
    return cur.id===id;
  }
  function isLeader(){const c=read();return c.id===id&&Number(c.expires||0)>now();}
  function renew(){if(acquire()&&channel)channel.postMessage({type:'heartbeat',id,at:now()});}
  function start(){
    if(Channel){try{channel=new Channel('study-sync/'+account);channel.onmessage=e=>{const d=e.data||{};if(d.type==='dirty')listeners.forEach(fn=>{fn('dirty',d);});else if(d.type==='takeover'&&!isLeader()){listeners.forEach(fn=>{fn('takeover',d);});}else if(d.type==='heartbeat')listeners.forEach(fn=>{fn('heartbeat',d);});};}catch{channel=null;}}
    acquire();renew();
  }
  function stop(){try{channel&&channel.close();}catch{/* 忽略 */}channel=null;}
  return {
    id,start,stop,acquire,renew,isLeader,
    dirty(detail){if(channel){try{channel.postMessage({type:'dirty',id,at:now(),...detail});}catch{/* 忽略 */}}},
    takeover(){if(channel){try{channel.postMessage({type:'takeover',id,at:now()});}catch{/* 忽略 */}}},
    on(fn){listeners.add(fn);return ()=>listeners.delete(fn);}
  };
}
