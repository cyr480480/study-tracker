

// V18.2 云端业务数据备份/恢复：
// - 恢复任务状态机（running → committing[原子批内] → verified / failed / needs_recovery）
// - 账号绑定预览（previewId + 账号 + 版本 + 预览输入摘要）、账号级恢复锁
// - 学习记录版本隔离：未恢复 study 时不触碰 study_records（不增加 revision/history）
// - 统一模块完整性校验（状态 + 数量 + SHA-256），旧版备份走 legacy 安全合并
// - Anki 双时间戳一致性校验、健康覆盖保护、单批原子事务、回读校验与幂等
async function backupInflate(bytes){
  const stream=new Response(new Uint8Array(bytes)).body.pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).json();
}
async function backupDeflate(value){
  const stream=new Response(JSON.stringify(value)).body.pipeThrough(new CompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}
async function bsSha256(text){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}

export { bsSha256, backupInflate, backupDeflate };
