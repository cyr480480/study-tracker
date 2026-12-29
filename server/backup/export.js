import { bsSha256, backupInflate } from './codec.js';
import { bsSanitizeState, bsSliceExport } from './slices.js';
import { base64, quota } from '../attachments.js';
import { wrAccount } from '../../weread.js';
import { bsBinding } from './reading.js';
import { reply } from '../http.js';

/* ========== 备份导出（模块状态明确，不以空数组掩盖失败；附带完整性摘要） ========== */
function backupAnkiSummary(snapshot){
  if(!snapshot||!Array.isArray(snapshot.decks))return null;
  let cards=0,answers=0,ms=0;const days=new Set();
  for(const d of snapshot.decks){
    for(const n of d.counts||[])cards+=Number(n)||0;
    for(const row of d.days||[]){
      if(!Array.isArray(row)||row.length<7)continue;
      days.add(row[0]);ms+=Number(row[2])||0;
      for(const v of row.slice(3))answers+=Number(v)||0;
    }
  }
  return {collected:Number(snapshot.collected)||0,cards,answers,ms,days:days.size,decks:snapshot.decks.length};
}
async function backupExport(db,user,env){
  const out={version:1,app:'study-tracker',generatedAt:Date.now(),account:user,modules:{},moduleStatus:{},status:'complete',complete:true};
  let revision=0,studyState=null;
  async function loadModule(name,fn){
    try{
      const r=await fn();
      out.modules[name]=r.value;
      const hashTarget=r.hashValue!==undefined?r.hashValue:r.value;
      const digest=hashTarget===undefined||hashTarget===null?null:await bsSha256(JSON.stringify(hashTarget));
      const count=r.count===undefined?null:r.count;
      out.moduleStatus[name]={status:r.status||'complete',count,error:null,checksum:digest,sha256:digest};
      if(r.revision!==undefined)revision=Math.max(revision,Number(r.revision)||0);
    }catch(e){
      out.modules[name]=null;
      out.moduleStatus[name]={status:'failed',count:null,error:e&&e.message?String(e.message).slice(0,120):'read_failed',checksum:null,sha256:null};
      out.status='partial';out.complete=false;
    }
  }
  await loadModule('study',async()=>{
    const row=await db.prepare('SELECT revision,updated_at,payload FROM study_records WHERE account=?').bind(user).first();
    if(!row)return {value:null,status:'missing',count:0};
    const state=bsSanitizeState(await backupInflate(row.payload));
    studyState=state;
    return {value:{revision:row.revision,updatedAt:row.updated_at,state},hashValue:state,status:'complete',count:1,revision:row.revision};
  });
  // V18.2 P1-03：全部业务子模块（课程与课时、考研计划、专注、算法、错题、FSRS、学习计划、非敏感设置）独立导出与完整性摘要。
  for(const name of ['courses','examPlan','focus','algo','mistakes','review','planner','settings']){
    await loadModule(name,async()=>{
      if(!studyState||typeof studyState!=='object')return {value:null,status:'empty',count:0};
      const s=bsSliceExport(studyState,name);
      return {value:s.value,hashValue:s.value,status:s.count?'complete':'empty',count:s.count};
    });
  }
  await loadModule('attachments',async()=>{
    const rows=await db.prepare('SELECT id,mime,size,sha256,created_at FROM study_attachments WHERE account=? ORDER BY id').bind(user).all();
    for(const item of rows.results){
      const record=await db.prepare('SELECT bytes FROM study_attachments WHERE account=? AND id=?').bind(user,item.id).first();
      item.data=base64(new Uint8Array(record.bytes));
    }
    return {value:rows.results,hashValue:rows.results.map(({id,mime,size,sha256,created_at})=>({id,mime,size,sha256,created_at})),status:rows.results.length?'complete':'empty',count:rows.results.length};
  });
  await loadModule('archives',async()=>{
    const rows=await db.prepare('SELECT year,payload FROM study_archives WHERE account=? ORDER BY year').bind(user).all();
    const value={};
    for(const r of rows.results)value[r.year]=await backupInflate(r.payload);
    return {value,count:rows.results.length,status:rows.results.length?'complete':'empty'};
  });
  await loadModule('history',async()=>{
    const rows=await db.prepare('SELECT revision,updated_at,payload FROM study_history WHERE account=? ORDER BY revision DESC LIMIT 30').bind(user).all();
    const outList=[];
    for(const r of rows.results||[])outList.push({revision:r.revision,updatedAt:r.updated_at,state:bsSanitizeState(await backupInflate(r.payload))});
    return {value:outList,status:outList.length?'complete':'empty',count:outList.length};
  });
  await loadModule('health',async()=>{
    const rows=await db.prepare('SELECT day,collected,metrics FROM health_days WHERE account=? ORDER BY day').bind(user).all();
    const list=(rows.results||[]).map(r=>({day:r.day,collected:r.collected,metrics:JSON.parse(r.metrics)}));
    return {value:list,status:list.length?'complete':'empty',count:list.length};
  });
  await loadModule('anki',async()=>{
    const row=await db.prepare('SELECT collected,payload FROM anki_stats WHERE account=?').bind(user).first();
    if(!row)return {value:null,status:'empty',count:0};
    const payload=JSON.parse(row.payload);
    return {value:{collected:row.collected,payload},hashValue:payload,status:'complete',count:1};
  });
  await loadModule('weread',async()=>{
    const wr=await wrAccount(env,user);
    if(!wr)return {value:{connected:false},status:'empty',count:0};
    const progress=await db.prepare('SELECT book_id,conn_id,fetched_at,payload FROM weread_progress WHERE account=? AND conn_id=?').bind(user,wr.conn_id).all();
    const notes=await db.prepare('SELECT book_id,conn_id,fetched_at,payload FROM weread_notes WHERE account=? AND conn_id=?').bind(user,wr.conn_id).all();
    const chunks=await db.prepare('SELECT book_id,kind,chunk_no,conn_id,fetched_at,payload FROM weread_note_chunks WHERE account=? AND conn_id=? ORDER BY book_id,kind,chunk_no').bind(user,wr.conn_id).all();
    const value={
      connected:true,refreshedAt:wr.refreshed_at,shelf:JSON.parse(wr.payload),
      progress:(progress.results||[]).map(r=>({bookId:r.book_id,fetchedAt:r.fetched_at,value:JSON.parse(r.payload)})),
      notes:(notes.results||[]).map(r=>({bookId:r.book_id,fetchedAt:r.fetched_at,meta:JSON.parse(r.payload)})),
      chunks:(chunks.results||[]).map(r=>({bookId:r.book_id,kind:r.kind,chunkNo:r.chunk_no,fetchedAt:r.fetched_at,payload:r.payload}))
    };
    value.binding=await bsBinding(user,wr.api_key,value);
    return {value,status:'complete',count:value.progress.length+value.notes.length+value.chunks.length};
  });
  out.sourceRevision=revision;
  if(out.status!=='complete')out.moduleStatus.note='存在未完整导出的模块；不得把本结果当作完整备份。';
  out.modules.onlyBusinessData=true;
  out.modules.note='不包含 API Key、登录会话、Cookie、Writer 密钥或其他账号数据；微信读书缓存不含密钥，恢复缓存仍需原账号重新连接授权。';
  const connection=await db.prepare('SELECT scope_mode FROM baidu_accounts WHERE account=?').bind(user).first();
  out.baidu={connected:!!connection,mode:connection?.scope_mode};
  return reply(out);
}

// 单条查询保证各计数来自同一快照，只返回标量。附件按元数据计量。
export async function backupSummary(db,user){
  const stats=await db.prepare(`
    WITH owner AS (SELECT ? AS account),
    wr AS (SELECT account,conn_id,json_array_length(payload,'$.books') AS books,
      length(CAST(payload AS BLOB)) AS bytes FROM weread_accounts JOIN owner USING(account))
    SELECT revision, updated_at, length(s.payload) AS bytes, a.collected,
      (SELECT count(*) FROM study_history JOIN owner USING(account)) AS historyCount,
      (SELECT count(*) FROM study_archives JOIN owner USING(account)) AS archivesCount,
      (SELECT count(*) FROM study_attachments JOIN owner USING(account)) AS attachmentsCount,
      (SELECT total(size) FROM study_attachments JOIN owner USING(account)) AS attachmentsBytes,
      (SELECT count(*) FROM health_days JOIN owner USING(account)) AS healthCount,
      EXISTS(SELECT 1 FROM wr) AS connected, (SELECT books FROM wr) AS shelfCount,
      (SELECT count(*) FROM weread_notes JOIN wr USING(account,conn_id)) AS notesCount,
      (SELECT count(*) FROM weread_note_chunks JOIN wr USING(account,conn_id)) AS chunksCount,
      (SELECT count(*) FROM weread_progress JOIN wr USING(account,conn_id)) AS progressCount,
      (SELECT total(length(payload)) FROM study_history JOIN owner USING(account)) +
      (SELECT total(length(payload)) FROM study_archives JOIN owner USING(account)) +
      (SELECT total(length(CAST(metrics AS BLOB))) FROM health_days JOIN owner USING(account)) +
      coalesce(length(CAST(a.payload AS BLOB)),0) + (SELECT total(bytes) FROM wr) +
      (SELECT total(length(CAST(payload AS BLOB))) FROM weread_notes JOIN wr USING(account,conn_id)) +
      (SELECT total(length(CAST(payload AS BLOB))) FROM weread_note_chunks JOIN wr USING(account,conn_id)) +
      (SELECT total(length(CAST(payload AS BLOB))) FROM weread_progress JOIN wr USING(account,conn_id)) AS other
    FROM owner LEFT JOIN study_records s USING(account) LEFT JOIN anki_stats a USING(account)
  `).bind(user).first();
  const {revision,updated_at,bytes,collected,connected,shelfCount,notesCount,chunksCount,progressCount,other,...counts}=stats;
  return reply({...counts,attachmentsQuota:quota,study:revision==null?null:{revision,updatedAt:updated_at,bytes},
    anki:{available:collected!=null,collected},
    weread:{connected:!!connected,shelfCount:shelfCount??0,notesCount,chunksCount,progressCount},
    totalApproxBytes:(bytes??0)+counts.attachmentsBytes+other});
}

export { backupAnkiSummary, backupExport };
