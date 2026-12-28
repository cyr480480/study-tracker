/* 完整 ZIP 备份的纯数据打包与路径校验（不依赖 DOM，可单元测试）。 */
import { allMistakes } from '../mistakes.js';
import { normalizePlan } from '../plan.js';
import { todayStr } from '../util.js';

export const enc=new TextEncoder();
export async function sha256Hex(text){
  const bytes=typeof text==='string'?enc.encode(text):text;
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}
const SECRET_KEY_RE=/api[_-]?key|apikey|token|secret|password|cookie|session|writer|authorization/i;
// focusSessions 是合法学习数据字段（日期内的专注记录），不是会话凭证，不能被敏感字段过滤误删。
function isSecretKey(k){return k==='focusSessions'?false:SECRET_KEY_RE.test(k);}
function sanitizeSecrets(value,depth=0){
  if(depth>20||value==null||typeof value!=='object')return value;
  if(Array.isArray(value))return value.map(v=>sanitizeSecrets(v,depth+1));
  const out={};
  for(const [k,v] of Object.entries(value)){
    if(isSecretKey(k))continue;
    out[k]=sanitizeSecrets(v,depth+1);
  }
  return out;
}
function moduleStatusOf(cloud,name,_fallback){
  if(!cloud||typeof cloud!=='object')return {status:'missing',count:0,error:'cloud_unavailable',source:'cloud'};
  const st=cloud.moduleStatus&&cloud.moduleStatus[name];
  if(st)return {status:st.status||'complete',count:st.count??null,error:st.error||null,source:'cloud'};
  const val=cloud.modules&&cloud.modules[name];
  if(Array.isArray(val))return {status:val.length?'complete':'empty',count:val.length,error:null,source:'cloud'};
  if(val===null||val===undefined)return {status:'empty',count:0,error:null,source:'cloud'};
  return {status:'complete',count:1,error:null,source:'cloud'};
}
export const BACKUP_SLICE_MODULES=['courses','examPlan','focus','algo','mistakes','review','planner','settings'];
function flattenFocus(state){
  const out=[];
  for(const [day,d] of Object.entries(state?.days&&typeof state.days==='object'?state.days:{})){
    for(const s of Array.isArray(d?.focusSessions)?d.focusSessions:[])out.push({...s,day});
  }
  return out;
}
function reviewCardsOf(state){
  const cards=[];
  for(const p of state?.algo?.problems||[])if(p&&p.id&&p.fsrs)cards.push({kind:'problem',id:p.id,fsrs:p.fsrs});
  for(const m of state?.mistakes||[])if(m&&m.id&&m.fsrs)cards.push({kind:'mistake',id:m.id,fsrs:m.fsrs});
  return cards;
}
export const SENSITIVE_SETTING_RE=/api[_-]?key|apikey|token|secret|password|cookie|session|writer|authorization/i;
function sliceValueOf(state,name){
  if(name==='courses')return JSON.parse(JSON.stringify(Array.isArray(state.courses)?state.courses:[]));
  if(name==='examPlan')return JSON.parse(JSON.stringify(Array.isArray(state.examLogs)?state.examLogs:[]));
  if(name==='focus')return JSON.parse(JSON.stringify(flattenFocus(state)));
  if(name==='algo')return JSON.parse(JSON.stringify({problems:Array.isArray(state.algo?.problems)?state.algo.problems:[],history:Array.isArray(state.algo?.history)?state.algo.history:[]}));
  // 与后端 bsSliceExport('mistakes') 对齐：只包含自定义错题，算法题由 algo 模块维护，避免同一题目重复导入。
  if(name==='mistakes')return JSON.parse(JSON.stringify(Array.isArray(state.mistakes)?state.mistakes:[]));
  if(name==='review')return JSON.parse(JSON.stringify({settings:state.settings?.fsrs&&typeof state.settings.fsrs==='object'&&!Array.isArray(state.settings.fsrs)?state.settings.fsrs:null,cards:reviewCardsOf(state)}));
  if(name==='planner')return JSON.parse(JSON.stringify({done:state.studyPlan?.done||{},order:state.studyPlan?.order||{},locks:Array.isArray(state.studyPlan?.locks)?state.studyPlan.locks:[]}));
  if(name==='settings')return JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(state.settings||{}).filter(([k])=>!SENSITIVE_SETTING_RE.test(k)))));
  return null;
}
export function buildBackupModuleMeta(state,cloud,now=Date.now()){
  const ms=cloud?.moduleStatus&&typeof cloud.moduleStatus==='object'?cloud.moduleStatus:{};
  const cloudMod=name=>{
    if(!cloud||typeof cloud!=='object')return null;
    const st=ms[name];
    if(st)return {status:st.status||'complete',count:st.count??null,error:st.error||null,source:'cloud',restorable:true};
    const val=cloud.modules&&cloud.modules[name];
    if(val===null||val===undefined)return {status:'empty',count:0,error:null,source:'cloud',restorable:true};
    if(Array.isArray(val))return {status:val.length?'complete':'empty',count:val.length,error:null,source:'cloud',restorable:true};
    return {status:'complete',count:1,error:null,source:'cloud',restorable:true};
  };
  const localMeta=(_name,count)=>({status:count?'complete':'empty',count,error:null,source:'local+cloud',restorable:true});
  const modules={
    study:{status:'complete',count:1,error:null,source:'local+cloud',restorable:true},
    attachments:moduleStatusOf(cloud,'attachments'),
    archives:moduleStatusOf(cloud,'archives'),
    history:moduleStatusOf(cloud,'history'),
    health:moduleStatusOf(cloud,'health'),
    anki:moduleStatusOf(cloud,'anki'),
    weread:moduleStatusOf(cloud,'weread')
  };
  if(cloud&&ms.study){const st=ms.study;modules.study={status:st.status||'complete',count:st.count??1,error:st.error||null,source:'local+cloud',restorable:true};}
  if(modules.study.status==='failed'||modules.study.status==='missing')modules.study.localStatus='complete';
  for(const name of BACKUP_SLICE_MODULES){
    const cm=cloudMod(name);
    const local=sliceValueOf(state,name);
    const localArr=Array.isArray(local)?local:(name==='algo'?(local.problems.length+local.history.length):name==='review'?local.cards.length:name==='planner'?(Object.keys(local.done).length+Object.keys(local.order).length+local.locks.length):Object.keys(local).length);
    if(cm&&cm.status!=='empty')modules[name]=cm;
    else modules[name]=localMeta(name,localArr);
    if(name==='mistakes')modules[name].source='local+cloud';
  }
  // 兼容旧版模块别名
  modules.reports={status:'complete',count:1,error:null,source:'local',restorable:false};
  if(modules.weread)modules.weread.restorable=true;
  const incomplete=Object.entries(modules).some(([k,m])=>k!=='reports'&&['failed','missing','partial','corrupted','unsupported','unknown'].includes(m.status));
  return {format:'study-tracker-module-status',version:2,generatedAt:now,cloudAvailable:!!cloud,cloudAccount:cloud?.account||null,sourceRevision:cloud?.sourceRevision??null,complete:!incomplete,modules};
}
export function buildBackupFiles(state,cloud,now=Date.now()){
  const files={};
  const put=(path,value)=>files[path]=typeof value==='string'?value:JSON.stringify(value,null,2);
  const s=sanitizeSecrets(state);
  const c=cloud&&typeof cloud==='object'?sanitizeSecrets(cloud):{};
  const mods=c.modules||{};
  const wr=mods.weread||{connected:false};
  const cloudState=mods.study&&typeof mods.study==='object'?mods.study.state:null;
  put('attachments/index.json',(mods.attachments||[]).map(({id,mime,size,sha256,created_at})=>({id,mime,size,sha256,created_at})));
  if(cloud?.baidu)put('baidu/status.json',{connected:!!cloud.baidu.connected,mode:cloud.baidu.mode==='full'?'full':'sandbox'});
  put('modules.json',buildBackupModuleMeta(state,cloud,now));
  put('study/records.json',{exportedAt:new Date(now).toISOString(),local:s});
  put('study/cloud.json',mods.study||null);
  for(const [year,data] of Object.entries(mods.archives||{})){
    if(!/^\d{4}$/.test(year))throw Error('归档年份无效');
    put('study/archives/'+year+'.json',data);
  }
  put('study/history.json',mods.history||[]);
  put('health/health-days.json',mods.health||[]);
  put('anki/stats.json',mods.anki||null);
  put('weread/bookshelf.json',{binding:wr.binding,connected:!!wr.connected,refreshedAt:wr.refreshedAt||0,shelf:wr.shelf||null,coverage:'不包含 API Key；只含已缓存书架快照'});
  put('weread/progress.json',wr.progress||[]);
  for(const note of wr.notes||[]){
    const id=String(note.bookId||'book').replace(/[\\/:*?"<>|]/g,'_').slice(0,180);
    let name='weread/notes/'+id+'.json';
    let serial=1;
    while(Object.hasOwn(files,name))name='weread/notes/'+id+'-'+(serial++)+'.json';
    put(name,{note,chunks:(wr.chunks||[]).filter(x=>x.bookId===note.bookId)});
  }
  // V18.2 P1-03：全部业务子模块显式文件（课程/课时、考研计划、专注、算法、错题、FSRS、学习计划、非敏感设置）。
  put('courses/courses.json',sanitizeSecrets(Array.isArray(s.courses)?s.courses:[]));
  put('exam-plan/exam-logs.json',sanitizeSecrets(Array.isArray(s.examLogs)?s.examLogs:[]));
  put('focus/focus-sessions.json',sanitizeSecrets(flattenFocus(s)));
  put('algo/problems.json',sanitizeSecrets({problems:Array.isArray(s.algo?.problems)?s.algo.problems:[],history:Array.isArray(s.algo?.history)?s.algo.history:[]}));
  // items 保留统一错题中心视图（算法题 + 自定义错题，兼容旧版报告/统计）；恢复时只取 sourceType!=='algo' 的自定义错题，算法题由 algo 模块恢复。
  put('mistakes/mistakes.json',{items:allMistakes(s)});
  const reviewValue=sliceValueOf(s,'review');
  put('review/fsrs.json',{settings:reviewValue.settings,problems:(s.algo?.problems||[]).filter(p=>p&&p.fsrs).map(p=>({id:p.id,title:p.title,fsrs:p.fsrs})),mistakes:(s.mistakes||[]).filter(m=>m&&m.fsrs).map(m=>({id:m.id,title:m.title,fsrs:m.fsrs})),cards:reviewValue.cards});
  const planValue=sliceValueOf(s,'planner');
  put('planner/study-plan.json',{config:normalizePlan(s.settings?.studyPlan),state:sanitizeSecrets(s.studyPlan||{done:{},order:{},locks:[]}),done:planValue.done,order:planValue.order,locks:planValue.locks});
  put('reports/summary.json',{generatedAt:now,today:todayStr(),courses:(s.courses||[]).length,days:Object.keys(s.days||{}).length,problems:(s.algo?.problems||[]).length,mistakes:allMistakes(s).length,modules:BACKUP_SLICE_MODULES.slice()});
  put('settings/settings.json',{settings:sliceValueOf(s,'settings')});
  // 兼容旧版字段：如果云端有数据则以云端状态覆盖文件中的本地模块摘要? 文件保持本机完整数据，模块摘要由 modules.json 描述。
  void cloudState;
  return files;
}
export function validateBackupEntryPath(path){
  return typeof path==='string'&&path.length<240&&!path.startsWith('/')&&!path.includes('\\')&&!path.split('/').includes('..')&&!/^[a-zA-Z]:/.test(path)&&!/[\x00-\x1f]/.test(path);
}
// 在真正解压前读取 ZIP 中央目录，限制条目数、单文件与总解压尺寸、重复路径、加密与极端压缩比。
export function inspectZipCentralDirectory(bytes,options={}){
  const maxEntries=options.maxEntries||1200,maxTotal=options.maxTotal||80_000_000,maxFile=options.maxFile||8_000_000;
  if(!(bytes instanceof Uint8Array)||bytes.length<22)throw new Error('ZIP 文件过小或无效');
  const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  let eocd=-1;
  const min=Math.max(0,bytes.length-65557);
  for(let i=bytes.length-22;i>=min;i--){if(dv.getUint32(i,true)===0x06054b50){eocd=i;break;}}
  if(eocd<0)throw new Error('找不到 ZIP 中央目录');
  const disk=dv.getUint16(eocd+4,true),cdDisk=dv.getUint16(eocd+6,true);
  const count=dv.getUint16(eocd+10,true),cdSize=dv.getUint32(eocd+12,true),cdOffset=dv.getUint32(eocd+16,true);
  if(disk!==0||cdDisk!==0)throw new Error('不支持分卷 ZIP');
  if(count===0xffff||cdSize===0xffffffff||cdOffset===0xffffffff)throw new Error('不支持 ZIP64 备份');
  if(count>maxEntries)throw new Error('ZIP 条目过多');
  if(cdOffset+cdSize>bytes.length)throw new Error('ZIP 中央目录损坏');
  let p=cdOffset,total=0;const seen=new Set();
  for(let i=0;i<count;i++){
    if(p+46>cdOffset+cdSize||dv.getUint32(p,true)!==0x02014b50)throw new Error('ZIP 中央目录损坏');
    const flag=dv.getUint16(p+8,true),method=dv.getUint16(p+10,true);
    const compSize=dv.getUint32(p+20,true),origSize=dv.getUint32(p+24,true);
    const nameLen=dv.getUint16(p+28,true),extraLen=dv.getUint16(p+30,true),commentLen=dv.getUint16(p+32,true);
    const localOffset=dv.getUint32(p+42,true);
    if(flag&1)throw new Error('不支持加密 ZIP');
    if(method!==0&&method!==8)throw new Error('ZIP 使用了不支持的压缩算法');
    if(compSize===0xffffffff||origSize===0xffffffff||localOffset===0xffffffff)throw new Error('不支持 ZIP64 备份');
    const nameBytes=bytes.slice(p+46,p+46+nameLen);
    let name='';try{name=new TextDecoder('utf-8',{fatal:false}).decode(nameBytes);}catch{throw new Error('ZIP 文件名编码损坏');}
    if(!validateBackupEntryPath(name))throw new Error('备份包含非法路径');
    if(seen.has(name))throw new Error('备份包含重复路径：'+name);
    seen.add(name);
    if(origSize>maxFile)throw new Error('ZIP 内单个文件过大：'+name);
    total+=origSize;
    if(total>maxTotal)throw new Error('ZIP 解压后总大小过大');
    if(compSize>0&&origSize/compSize>1000&&origSize>1_000_000)throw new Error('ZIP 压缩比异常：'+name);
    p+=46+nameLen+extraLen+commentLen;
  }
  return {entries:count,totalUncompressed:total,names:[...seen]};
}

/* ========== V14-08 大数据备份：分页、分块与进度/取消控制（纯函数，可单测） ========== */
export function paginateEntries(entries,{cursor=0,limit=100}={}){
  const list=Array.isArray(entries)?entries:[];
  const start=Math.max(0,Math.floor(Number(cursor)||0));
  const size=Math.max(1,Math.min(1000,Math.floor(Number(limit)||100)));
  const items=list.slice(start,start+size);
  const next=cursor+items.length;
  const hasMore=next<list.length;
  return {items,total:list.length,offset:start,limit:size,nextCursor:hasMore?String(next):null,hasMore};
}
export function splitBackupChunks(files,{chunkBytes=4_000_000}={}){
  const max=Math.max(100_000,Math.floor(Number(chunkBytes)||4_000_000));
  const chunks=[];let cur={},bytes=0,index=0;
  const flush=()=>{if(Object.keys(cur).length){chunks.push({index:index,total:0,bytes,entries:cur});index++;cur={};bytes=0;}};
  for(const [path,content] of Object.entries(files||{})){
    const size=typeof content==='string'?new TextEncoder().encode(content).length:(content?.byteLength||0);
    if(bytes&&bytes+size>max)flush();
    cur[path]=content;bytes+=size;
    if(bytes>=max)flush();
  }
  flush();
  for(const ch of chunks)ch.total=chunks.length;
  return chunks;
}
export async function runPagedBackup({total,pages,pageSize=50,onProgress,shouldCancel,work}={}){
  const count=Number.isFinite(Number(total))?Number(total):0;
  const size=Math.max(1,Math.floor(Number(pageSize)||50));
  const maxPages=Math.max(1,Math.ceil(count/size));
  const pageCount=Number.isFinite(Number(pages))?Math.max(1,Math.min(Number(pages),maxPages)):maxPages;
  const done=[];let processed=0;
  for(let p=0;p<pageCount;p++){
    if(typeof shouldCancel==='function'&&shouldCancel()){const e=new Error('已取消备份');e.cancelled=true;e.partial={pagesDone:p,processed};throw e;}
    const from=p*size,to=Math.min(count,from+size);
    if(typeof work==='function')await work({page:p,pageCount,from,to});
    processed+=Math.max(0,to-from);
    const progress={page:p+1,pageCount,total:count,done:processed,percent:count?Math.min(100,Math.round(processed*100/count)):100};
    done.push(progress);
    if(typeof onProgress==='function')onProgress(progress);
    if((p+1)%10===0)await new Promise(r=>setTimeout(r,0));
  }
  return {pages:pageCount,processed,total:count,progress:done,percent:count?Math.min(100,Math.round(processed*100/count)):100};
}
