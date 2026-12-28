// V18.2 P0-04：本机浏览器缓存按账号隔离（安全快照、搜索历史/索引元数据、同步租约、同步缓存）。
// 纯函数、零 DOM 依赖，可在 Node 单元测试；同一账号得到稳定键，不同账号永不复用。
export function scopeAccount(account){
  const raw=String(account==null?'':account).trim();
  if(!raw)return 'anonymous';
  return encodeURIComponent(raw).replace(/[^A-Za-z0-9._~%-]/g,'_').slice(0,120);
}
export function safetyDbName(account){return 'study-tracker-safety-'+scopeAccount(account);}
export function safetyRecordId(account,id){return scopeAccount(account)+'/'+String(id||'');}
export function searchRecentKey(account){return 'study-tracker/search-recent/'+scopeAccount(account);}
export function searchIndexMetaKey(account){return 'study-tracker/search-index/'+scopeAccount(account);}
export function syncLeaderKey(account){return 'study-tracker/sync-leader/'+scopeAccount(account);}
export function syncCachePrefix(account,baseKey){return String(baseKey||'java-learning-tracker/v1')+'/sync-v1/'+scopeAccount(account)+'/';}
