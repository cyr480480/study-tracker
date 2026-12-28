

/* ========== P1-03 微信读书缓存恢复（只恢复缓存，绝不读写或覆盖 API Key） ========== */
async function bwAuthTag(key){
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(String(key)));
  return Array.from(new Uint8Array(hash)).slice(0,16).map(b=>b.toString(16).padStart(2,'0')).join('');
}
async function bsBinding(user,key,w){
  // 绑定网站身份、当前授权及归档内容。按书籍和分块排序，ZIP 解包顺序不影响校验。
  const enc=new TextEncoder();
  const mac=await crypto.subtle.importKey('raw',enc.encode(key),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const ordered=rows=>rows.map(x=>JSON.stringify(x)).sort();
  const data=['weread-backup-v1',user,w.refreshedAt,w.shelf,ordered(w.progress),ordered(w.notes),ordered(w.chunks)];
  const sig=await crypto.subtle.sign('HMAC',mac,enc.encode(JSON.stringify(data)));
  return Array.from(new Uint8Array(sig),x=>x.toString(16).padStart(2,'0')).join('');
}
function bsWereadValidate(w){
  if(!w||typeof w!=='object'||Array.isArray(w))return 'weread_format';
  for(const k of Object.keys(w))if(/api[_-]?key|^key$|token|secret|password/i.test(k))return 'weread_key_forbidden';
  if(w.shelf!==undefined&&w.shelf!==null&&((typeof w.shelf!=='object'||Array.isArray(w.shelf))||!Number.isSafeInteger(w.refreshedAt)||w.refreshedAt<0))return 'weread_format';
  if(!Array.isArray(w.progress||[])||!Array.isArray(w.notes||[])||!Array.isArray(w.chunks||[]))return 'weread_format';
  if((w.progress||[]).length>5000||(w.notes||[]).length>5000||(w.chunks||[]).length>50000)return 'weread_format';
  const noteIds=new Set();
  for(const p of w.progress||[])if(!p||typeof p.bookId!=='string'||!p.bookId||p.bookId.length>100||!Number.isSafeInteger(p.fetchedAt)||p.fetchedAt<0||p.value===undefined)return 'weread_format';
  for(const n of w.notes||[]){
    if(!n||typeof n.bookId!=='string'||!n.bookId||n.bookId.length>100||!Number.isSafeInteger(n.fetchedAt)||n.fetchedAt<0||!n.meta||typeof n.meta!=='object'||Array.isArray(n.meta))return 'weread_format';
    if(noteIds.has(n.bookId))return 'weread_format';noteIds.add(n.bookId);
  }
  for(const c of w.chunks||[])if(!c||!noteIds.has(c.bookId)||!['bookmark','review'].includes(c.kind)||!Number.isInteger(c.chunkNo)||c.chunkNo<0||c.chunkNo>5000||!Number.isSafeInteger(c.fetchedAt)||c.fetchedAt<0||typeof c.payload!=='string'||c.payload.length>600000)return 'weread_format';
  return null;
}
function bsWereadCount(w){return (w.progress||[]).length+(w.notes||[]).length+(w.chunks||[]).length;}

export { bsBinding, bsWereadValidate, bsWereadCount, bwAuthTag };
