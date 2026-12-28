import { sealSecret, openSecret } from './server/crypto.js';
function config(env){
  const secret=env.WEREAD_CONFIG_KEY||env.GARMIN_CONFIG_KEY;
  if(!secret)throw Error('Missing WEREAD_CONFIG_KEY');
  return secret;
}
export async function wrAccount(env,user){
  const db=env.DB;
  const row=await db.prepare('SELECT api_key,auth_tag,conn_id,refreshed_at,payload FROM weread_accounts WHERE account=?').bind(user).first();
  if(!row)return null;
  if(row.api_key.startsWith('v1:')){
    row.api_key=await openSecret(config(env),user,row.api_key);
    if(row.auth_tag!==await wrAuthTag(row.api_key))throw Error('Invalid connection');
  }else{
    if(!row.api_key.startsWith('wrk-'))throw Error('Invalid legacy key');
    row.auth_tag=await wrAuthTag(row.api_key);
    const sealed=await sealSecret(config(env),user,row.api_key);
    const result=await db.prepare('UPDATE weread_accounts SET api_key=?,auth_tag=? WHERE account=? AND conn_id=? AND api_key=?')
      .bind(sealed,row.auth_tag,user,row.conn_id,row.api_key).run();
    if(!result.meta.changes)return wrAccount(env,user);
  }
  return row;
}
import { reply } from './server/http.js';
// 微信读书：账号保存一次只读 API Key，由 Worker 直接拉取书架、阅读统计、单书进度与笔记并缓存，页面不再依赖本机脚本。
const WR_GATEWAY='https://i.weread.qq.com/api/agent/gateway';
const WR_VERSION='1.0.7';
const WR_TTL=10*60*1000;
const WR_NOTES_TTL=6*3600*1000;
const WR_KEY=/^wrk-[A-Za-z0-9_-]{4,200}$/;
const WR_STATS={week:'weekly',month:'monthly',year:'annually',all:'overall'};
// 笔记读取上限：先按时间排序再截断，避免返回顺序靠后的新内容被丢掉；超限时明确标记。
const WR_MARK_CAP=200;
const WR_REVIEW_PAGES=20;
const WR_TEXT_LIMIT=4000;
const WR_PAGE_DEFAULT=20;
const WR_PAGE_MAX=50;
// 笔记缓存按实际 UTF-8 字节分块写入 D1，每块远小于单行 2,000,000 字节上限。
const WR_CHUNK_BYTES=256*1024;

class WeReadError extends Error {
  constructor(message,code){super(message);this.code=code||'failed';}
}

const wrEncoder=new TextEncoder();
function wrText(value){return typeof value==='string'?value:'';}
function wrNum(value){return Number.isFinite(value)&&value>=0?value:null;}
function wrUtf8Len(text){return wrEncoder.encode(String(text)).length;}
function wrLink(value){
  try{
    const u=new URL(value);
    if(u.protocol==='https:'&&(u.hostname==='weread.qq.com'||u.hostname.endsWith('.weread.qq.com')))return u.href;
  }catch{}
  return '';
}
function wrCover(value){
  const text=wrText(value).replace(/^http:/i,'https:');
  return text.length<=1000?text:'';
}
function wrHint(key){return 'wrk-…'+key.slice(-4);}
function wrClip(value,max){
  const text=wrText(value).trim();
  if(text.length<=max)return {text,truncated:false};
  let cut=max;
  const code=text.charCodeAt(cut-1);
  // 不把 emoji 等代理对从中间截断。
  if(code>=0xD800&&code<=0xDBFF)cut--;
  return {text:text.slice(0,cut),truncated:true};
}
function wrNewConnId(){
  try{if(globalThis.crypto?.randomUUID)return crypto.randomUUID();}catch{}
  return 'conn-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,12);
}
// 按实际 UTF-8 字节数把笔记条目切成多个 JSON 数组块，不依赖字符数估算。
function wrChunkItems(items){
  const chunks=[];
  let current=[],bytes=2; // "[]"
  for(const item of items){
    const encoded=JSON.stringify(item);
    const size=wrUtf8Len(encoded)+(current.length?1:0);
    if(current.length&&bytes+size>WR_CHUNK_BYTES){
      chunks.push(JSON.stringify(current));
      current=[];bytes=2;
    }
    current.push(item);bytes+=size;
  }
  if(current.length)chunks.push(JSON.stringify(current));
  return chunks;
}
// 只保存授权指纹，用来区分不同 API Key 的缓存，不把密钥再散落到缓存表里。
async function wrAuthTag(key){
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key));
  return Array.from(new Uint8Array(hash)).slice(0,16).map(b=>b.toString(16).padStart(2,'0')).join('');
}

function wrNoteId(value){
  if(value==null)return '';
  const text=String(value).trim().slice(0,80);
  return text==='undefined'||text==='null'?'':text;
}

// 只有带有效 ID 的记录才按 ID 去重；缺少 ID 的独立笔记全部保留，避免误删。
function wrDedupById(entries){
  const keyed=new Map(),missing=[];
  for(const entry of entries){
    if(!entry.id){missing.push(entry);continue;}
    const prev=keyed.get(entry.id);
    if(!prev||(entry.createTime||0)>(prev.createTime||0))keyed.set(entry.id,entry);
  }
  return [...keyed.values(),...missing];
}

// 写入条件同时校验连接版本与请求顺序，旧请求的删除/写入都不会生效。
const WR_CONN_GUARD='EXISTS (SELECT 1 FROM weread_accounts WHERE account=? AND auth_tag=? AND conn_id=?)';
const WR_REQ_GUARD='EXISTS (SELECT 1 FROM weread_request_versions WHERE account=? AND conn_id=? AND kind=? AND book_id=? AND seq=?)';

async function wrBeginRequest(db,user,key,connId,kind,bookId){
  const row=await db.prepare(`INSERT INTO weread_request_versions(account,conn_id,kind,book_id,seq)
    SELECT ?,?,?,?,1 WHERE EXISTS (SELECT 1 FROM weread_accounts WHERE account=? AND auth_tag=? AND conn_id=?)
    ON CONFLICT(account,conn_id,kind,book_id) DO UPDATE SET seq=seq+1 RETURNING seq`)
    .bind(user,connId,kind,bookId,user,key,connId).first();
  return row?Number(row.seq):null;
}

async function wrRequestState(db,user,key,connId,kind,bookId,seq){
  const account=await db.prepare('SELECT 1 AS ok FROM weread_accounts WHERE account=? AND auth_tag=? AND conn_id=?')
    .bind(user,key,connId).first();
  if(!account)return 'connection_changed';
  const version=await db.prepare('SELECT seq FROM weread_request_versions WHERE account=? AND conn_id=? AND kind=? AND book_id=?')
    .bind(user,connId,kind,bookId).first();
  if(!version||Number(version.seq)!==seq)return 'request_superseded';
  return '';
}

function wrStaleReply(state){
  if(state==='connection_changed')
    return reply({connected:false,error:'connection_changed',message:'微信读书连接已更新，请刷新页面后重试。'},409);
  return reply({error:'request_superseded',message:'已有更新的请求正在处理，本次结果未写入缓存。'},409);
}

async function wrCall(key,name,params){
  let res,body;
  try{
    res=await fetch(WR_GATEWAY,{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(9000),
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},
      body:JSON.stringify({api_name:name,skill_version:WR_VERSION,...params})
    });
    body=await res.json();
  }catch{
    throw new WeReadError('暂时无法连接微信读书，请稍后重试。','network');
  }
  if([401,403].includes(res.status)||Number(body?.errcode)=== -2010)
    throw new WeReadError('微信读书授权已失效，请到微信读书官方授权页重新获取 API Key。','auth');
  if(!res.ok||!body||Number(body.errcode??0)!==0)
    throw new WeReadError('微信读书请求未成功，请稍后重试。','failed');
  return body.data??body;
}

async function wrShelf(key){
  const data=await wrCall(key,'/shelf/sync');
  if(!data||(!Array.isArray(data.books)&&!Array.isArray(data.albums)&&!data.mp&&data.bookCount!==0))
    throw new WeReadError('无法识别微信读书返回的书架数据，请稍后重试。','data');
  const books=[];
  for(const b of (data.books||[]).slice(0,3000)){
    if(!b||typeof b!=='object')continue;
    const title=wrText(b.title).slice(0,300);
    if(!title)continue;
    books.push({
      id:String(b.bookId??'').slice(0,200),title,author:wrText(b.author).slice(0,200),
      last:wrNum(b.readUpdateTime),finished:Number(b.finishReading)===1,
      cover:wrCover(b.cover),link:wrLink(b.readerLink)||wrLink(b.deepLink)
    });
  }
  for(const item of (data.albums||[]).slice(0,1000)){
    const a=item?.albumInfo||{};
    const title=wrText(a.name).slice(0,300);
    if(!title)continue;
    books.push({
      audio:true,title,author:wrText(a.authorName).slice(0,200),
      last:wrNum(item?.albumInfoExtra?.lectureReadUpdateTime),cover:wrCover(a.cover)
    });
  }
  books.sort((a,b)=>(b.last||0)-(a.last||0));
  return {books,articles:!!(data.mp&&Object.keys(data.mp).length)};
}

async function wrStat(key,mode){
  const data=await wrCall(key,'/readdata/detail',{mode,baseTime:0});
  return {
    seconds:wrNum(data?.totalReadTime),
    days:wrNum(data?.readDays),
    finished:wrNum(data?.shareInfo?.finishReadingCount)
  };
}

// 周/月/年/总四个自然周期的阅读统计；除本月外单个周期失败不阻塞连接，授权失效仍整体报错。
async function wrStats(key){
  const settled=await Promise.allSettled(Object.entries(WR_STATS).map(async([name,mode])=>[name,await wrStat(key,mode)]));
  const stats={};let authError=null;
  for(const item of settled){
    if(item.status==='fulfilled')stats[item.value[0]]=item.value[1];
    else if(item.reason instanceof WeReadError&&item.reason.code==='auth')authError=item.reason;
  }
  if(authError)throw authError;
  if(!stats.month)throw new WeReadError('微信读书请求未成功，请稍后重试。','failed');
  return {week:stats.week||null,month:stats.month,year:stats.year||null,all:stats.all||null};
}

async function wrProgress(key,bookId){
  const info=await wrCall(key,'/book/readinfo',{bookId});
  return {
    percent:wrNum(info?.readingProgress),
    seconds:wrNum(info?.readingTime??info?.readDetail?.totalReadingTime),
    days:wrNum(info?.readDetail?.totalReadDay)
  };
}

async function wrLoad(key){
  const [shelf,stats]=await Promise.all([wrShelf(key),wrStats(key)]);
  return {books:shelf.books,articles:shelf.articles,month:stats.month,stats};
}

function wrParse(text){
  try{
    const data=JSON.parse(text);
    if(!data||!Array.isArray(data.books))return null;
    return {
      books:data.books,articles:!!data.articles,month:data.month||null,
      stats:data.stats&&typeof data.stats==='object'?data.stats:null
    };
  }catch{return null;}
}

// 刷新书架时保留旧 payload 里可能存在的单书进度；真正的最新进度从独立进度表覆盖，避免相互覆盖。
function wrMerge(old,fresh){
  const prev=new Map((old?.books||[]).filter(b=>b&&b.id).map(b=>[b.id,b]));
  const books=fresh.books.map(b=>{
    const cached=b.id?prev.get(b.id)?.progress:null;
    return cached&&!b.progress?{...b,progress:cached}:b;
  });
  return {books,articles:fresh.articles,month:fresh.month||null,stats:fresh.stats||old?.stats||null};
}

async function wrProgressMap(db,account,auth,connId){
  const rows=await db.prepare('SELECT book_id,payload FROM weread_progress WHERE account=? AND auth=? AND conn_id=?').bind(account,auth,connId).all();
  const map=new Map();
  for(const row of rows.results||[]){
    try{
      const value=JSON.parse(row.payload);
      if(value&&typeof value==='object')map.set(row.book_id,value);
    }catch{}
  }
  return map;
}

function wrView(payload,refreshedAt,key,extra={}){
  return {
    connected:true,refreshedAt,keyHint:wrHint(key),
    books:payload.books,articles:!!payload.articles,month:payload.month||null,stats:payload.stats||null,
    stale:!!extra.stale,authExpired:!!extra.authExpired,error:extra.error||''
  };
}

function wrViewWithProgress(payload,progressMap,refreshedAt,key,extra={}){
  const view=wrView(payload,refreshedAt,key,extra);
  view.books=payload.books.map(b=>{
    const progress=b.id?progressMap.get(b.id):null;
    return progress?{...b,progress}:b;
  });
  return view;
}

// ---- 划线 / 想法 ----
async function wrMineReviews(key,bookId){
  const reviews=[];
  let synckey=0,pages=0,complete=false,totalCount=null;
  for(let page=0;page<WR_REVIEW_PAGES;page++){
    const params={bookid:bookId,count:50};
    if(synckey)params.synckey=synckey;
    const data=await wrCall(key,'/review/list/mine',params);
    pages++;
    const reported=Number(data?.totalCount);
    if(Number.isFinite(reported)&&reported>=0)totalCount=reported;
    const list=Array.isArray(data?.reviews)?data.reviews:[];
    for(const item of list){
      const review=item?.review||item;
      if(review&&typeof review==='object')reviews.push(review);
    }
    const hasMore=Number(data?.hasMore)===1;
    if(!hasMore){complete=true;break;}
    const next=Number(data?.synckey);
    if(!Number.isFinite(next)||next===synckey)break;
    synckey=next;
  }
  return {reviews,pages,complete,totalCount};
}

async function wrNotes(key,bookId){
  const [marks,upstream]=await Promise.all([
    wrCall(key,'/book/bookmarklist',{bookId}),
    wrMineReviews(key,bookId)
  ]);
  if(!marks||(!Array.isArray(marks.updated)&&!Array.isArray(marks.chapters)))
    throw new WeReadError('无法识别微信读书返回的笔记数据，请稍后重试。','data');
  const chapters=new Map();
  for(const c of Array.isArray(marks.chapters)?marks.chapters:[]){
    if(c&&c.chapterUid!=null&&wrText(c.title))chapters.set(String(c.chapterUid),wrClip(c.title,120).text);
  }
  const chapterTitle=uid=>uid==null?'':chapters.get(String(uid))||'';
  const created=value=>{const n=wrNum(Number(value));return n?n:null;};
  const fetchedBookmarks=[];
  for(const item of (Array.isArray(marks.updated)?marks.updated:[])){
    if(!item||typeof item!=='object')continue;
    const clip=wrClip(item.markText,WR_TEXT_LIMIT);
    if(!clip.text)continue;
    const entry={
      id:wrNoteId(item.bookmarkId),text:clip.text,
      chapter:chapterTitle(item.chapterUid),createTime:created(item.createTime)
    };
    if(clip.truncated)entry.truncated=true;
    fetchedBookmarks.push(entry);
  }
  const newest=(a,b)=>(b.createTime||0)-(a.createTime||0);
  const rawBookmarks=fetchedBookmarks.length;
  const allBookmarks=wrDedupById(fetchedBookmarks);
  // 先去重，再按时间排序并截断，保证保留的是最新的划线/想法，而不是接口返回顺序里的前 N 条。
  allBookmarks.sort(newest);
  const bookmarks=allBookmarks.slice(0,WR_MARK_CAP);
  const fetchedReviews=[];
  for(const r of upstream.reviews){
    const content=wrClip(r.content,WR_TEXT_LIMIT);
    const abstract=wrClip(r.abstract,WR_TEXT_LIMIT);
    if(!content.text&&!abstract.text)continue;
    const entry={
      id:wrNoteId(r.reviewId),content:content.text,abstract:abstract.text,
      chapter:wrClip(r.chapterName,120).text||chapterTitle(r.chapterUid),
      createTime:created(r.createTime),star:wrNum(Number(r.star))
    };
    if(content.truncated||abstract.truncated)entry.truncated=true;
    fetchedReviews.push(entry);
  }
  const rawReviews=fetchedReviews.length;
  const allReviews=wrDedupById(fetchedReviews);
  allReviews.sort(newest);
  const reviews=allReviews.slice(0,WR_MARK_CAP);
  let reviewTotal=null,reviewsKnown=false;
  // 已完整拉取所有页时，以去重后的实际条数为准，不被接口重复计数带偏。
  if(upstream.complete){
    reviewTotal=allReviews.length;reviewsKnown=true;
  }else if(upstream.totalCount!=null&&upstream.totalCount>=allReviews.length){
    reviewTotal=upstream.totalCount;reviewsKnown=true;
  }
  const counts={
    bookmarks:allBookmarks.length,
    bookmarksAtLeast:allBookmarks.length,
    bookmarksFetched:rawBookmarks,
    bookmarksCached:bookmarks.length,
    bookmarksTotalKnown:true,
    bookmarksTruncated:allBookmarks.length>WR_MARK_CAP,
    reviews:reviewsKnown?reviewTotal:null,
    reviewsAtLeast:reviewsKnown?reviewTotal:allReviews.length,
    reviewsFetched:rawReviews,
    reviewsCached:reviews.length,
    reviewsTotalKnown:reviewsKnown,
    reviewsTruncated:allReviews.length>WR_MARK_CAP||!upstream.complete||(reviewsKnown&&reviewTotal>WR_MARK_CAP),
    pages:upstream.pages
  };
  const chapterNames=[],seen=new Set();
  for(const item of [...bookmarks,...reviews]){
    if(item.chapter&&!seen.has(item.chapter)){seen.add(item.chapter);chapterNames.push(item.chapter);}
  }
  return {bookmarks,reviews,counts,chapters:chapterNames};
}

function wrNotesCounts(raw,fallbackBookmarks=0,fallbackReviews=0){
  const c=raw&&typeof raw==='object'?raw:{};
  const bookmarksKnown=c.bookmarksTotalKnown!==false;
  const bookmarks=wrNum(c.bookmarks)??fallbackBookmarks;
  const bookmarksAtLeast=wrNum(c.bookmarksAtLeast)??bookmarks;
  const reviewsKnown=c.reviewsTotalKnown!==false&&wrNum(c.reviews)!=null;
  const reviewsAtLeast=wrNum(c.reviewsAtLeast)??(reviewsKnown?wrNum(c.reviews):null)??fallbackReviews;
  return {
    bookmarks,bookmarksAtLeast,bookmarksTotalKnown:bookmarksKnown,
    bookmarksFetched:wrNum(c.bookmarksFetched)??bookmarks,
    bookmarksCached:wrNum(c.bookmarksCached)??fallbackBookmarks,
    bookmarksTruncated:!!c.bookmarksTruncated,
    reviews:reviewsKnown?wrNum(c.reviews):null,
    reviewsAtLeast,reviewsTotalKnown:reviewsKnown,
    reviewsFetched:wrNum(c.reviewsFetched)??reviewsAtLeast,
    reviewsCached:wrNum(c.reviewsCached)??fallbackReviews,
    reviewsTruncated:!!c.reviewsTruncated,
    pages:wrNum(c.pages)??0
  };
}

function wrChaptersFrom(bookmarks,reviews){
  const out=[],seen=new Set();
  for(const item of [...bookmarks,...reviews]){
    if(item&&item.chapter&&!seen.has(item.chapter)){seen.add(item.chapter);out.push(item.chapter);}
  }
  return out;
}

// 压缩后的笔记分块写入：元数据行只保留版本/计数/章节，正文按 UTF-8 字节块存在独立表。
// 整批语句都带连接版本与请求顺序校验，被取代的旧请求不会删除任何新分块或元数据。
async function wrWriteNotes(db,user,bookId,auth,connId,key,seq,snapshot,now,notes){
  const chunks=[];
  wrChunkItems(notes.bookmarks).forEach((payload,i)=>{chunks.push({kind:'bookmark',no:i,payload});});
  wrChunkItems(notes.reviews).forEach((payload,i)=>{chunks.push({kind:'review',no:i,payload});});
  const meta={version:2,snapshot,counts:notes.counts,chapters:notes.chapters||[]};
  const guard=`${WR_CONN_GUARD} AND ${WR_REQ_GUARD}`;
  const connParams=[user,key,connId];
  const reqParams=[user,connId,'notes',bookId,seq];
  const statements=[
    db.prepare(`DELETE FROM weread_note_chunks WHERE account=? AND book_id=? AND ${guard}`)
      .bind(user,bookId,...connParams,...reqParams),
    db.prepare(`DELETE FROM weread_notes WHERE account=? AND book_id=? AND ${guard}`)
      .bind(user,bookId,...connParams,...reqParams)
  ];
  for(const chunk of chunks){
    statements.push(db.prepare(`INSERT INTO weread_note_chunks(account,book_id,kind,chunk_no,auth,conn_id,fetched_at,payload)
      SELECT ?,?,?,?,?,?,?,? WHERE ${guard}`)
      .bind(user,bookId,chunk.kind,chunk.no,auth,connId,now,chunk.payload,...connParams,...reqParams));
  }
  statements.push(db.prepare(`INSERT INTO weread_notes(account,book_id,auth,conn_id,fetched_at,payload)
    SELECT ?,?,?,?,?,? WHERE ${guard}
    ON CONFLICT(account,book_id) DO UPDATE SET auth=excluded.auth,conn_id=excluded.conn_id,fetched_at=excluded.fetched_at,payload=excluded.payload`)
    .bind(user,bookId,auth,connId,now,JSON.stringify(meta),...connParams,...reqParams));
  const results=await db.batch(statements);
  return !!results[results.length-1]?.meta?.changes;
}

async function wrReadNotesCache(db,user,bookId,auth,connId){
  // 元数据与分块分两次查询，其他设备刷新可能夹在中间。读后复核元数据与每块 fetched_at，
  // 发现版本变化则重试；最多 4 次仍不稳定时返回空，由上层按缓存未命中重新读取，绝不混合两个快照。
  for(let attempt=0;attempt<4;attempt++){
    const metaRow=await db.prepare('SELECT auth,conn_id,fetched_at,payload FROM weread_notes WHERE account=? AND book_id=?').bind(user,bookId).first();
    if(!metaRow||metaRow.auth!==auth||metaRow.conn_id!==connId)return null;
    let meta;
    try{meta=JSON.parse(metaRow.payload);}catch{return null;}
    if(!meta||meta.version!==2||!meta.counts)return null;
    const rows=await db.prepare(`SELECT kind,chunk_no,fetched_at,payload FROM weread_note_chunks
      WHERE account=? AND book_id=? AND auth=? AND conn_id=? ORDER BY kind, chunk_no`)
      .bind(user,bookId,auth,connId).all();
    const again=await db.prepare('SELECT auth,conn_id,fetched_at,payload FROM weread_notes WHERE account=? AND book_id=?').bind(user,bookId).first();
    if(!again||again.auth!==auth||again.conn_id!==connId)return null;
    if(again.fetched_at!==metaRow.fetched_at||again.payload!==metaRow.payload)continue;
    if((rows.results||[]).some(row=>row.fetched_at!==metaRow.fetched_at))continue;
    const bookmarks=[],reviews=[];
    try{
      for(const row of rows.results||[]){
        const list=JSON.parse(row.payload);
        if(!Array.isArray(list))return null;
        if(row.kind==='bookmark')bookmarks.push(...list);
        else if(row.kind==='review')reviews.push(...list);
      }
    }catch{return null;}
    return {
      bookmarks,reviews,counts:meta.counts,
      chapters:Array.isArray(meta.chapters)?meta.chapters:wrChaptersFrom(bookmarks,reviews),
      fetchedAt:metaRow.fetched_at,
      snapshot:typeof meta.snapshot==='string'&&meta.snapshot?meta.snapshot:String(metaRow.fetched_at||0)
    };
  }
  return null;
}

// 在完整缓存上做搜索/章节筛选与分页，不再只过滤当前已加载的 20 条。
function wrNotesView(cache,offset,limit,params,extra={}){
  const q=String(params?.get('q')||'').trim().toLowerCase();
  const chapter=String(params?.get('chapter')||'').trim();
  const allBookmarks=Array.isArray(cache.bookmarks)?cache.bookmarks:[];
  const allReviews=Array.isArray(cache.reviews)?cache.reviews:[];
  const matchBookmarks=allBookmarks.filter(m=>{
    if(chapter&&m.chapter!==chapter)return false;
    if(!q)return true;
    return ((m.text||'')+' '+(m.chapter||'')).toLowerCase().includes(q);
  });
  const matchReviews=allReviews.filter(r=>{
    if(chapter&&r.chapter!==chapter)return false;
    if(!q)return true;
    return ((r.content||'')+' '+(r.abstract||'')+' '+(r.chapter||'')).toLowerCase().includes(q);
  });
  // 缓存保存失败时尽可能展示本次已获取的全部筛选结果，并禁用后续分页避免混入旧缓存。
  const degrade=!!extra.cacheWarning;
  const pageBookmarks=degrade?matchBookmarks:matchBookmarks.slice(offset,offset+limit);
  const pageReviews=degrade?matchReviews:matchReviews.slice(offset,offset+limit);
  const notes={
    bookmarks:pageBookmarks,
    reviews:pageReviews,
    counts:wrNotesCounts(cache.counts,allBookmarks.length,allReviews.length),
    chapters:Array.isArray(cache.chapters)&&cache.chapters.length?cache.chapters:wrChaptersFrom(allBookmarks,allReviews),
    filtered:{bookmarks:matchBookmarks.length,reviews:matchReviews.length,q,chapter},
    offset:degrade?0:offset,
    limit:degrade?Math.max(pageBookmarks.length,pageReviews.length,limit):limit,
    hasMore:degrade?false:matchBookmarks.length>offset+limit||matchReviews.length>offset+limit,
    loaded:{bookmarks:allBookmarks.length,reviews:allReviews.length},
    fetchedAt:extra.fetchedAt||0,
    snapshot:extra.snapshot||String(extra.fetchedAt||0)
  };
  if(extra.stale)notes.stale=true;
  if(extra.error)notes.error=extra.error;
  if(extra.cacheWarning)notes.cacheWarning=extra.cacheWarning;
  return {notes};
}

async function wrGetSnapshot(env,user,force){
  const db=env.DB;
  const row=await wrAccount(env,user);
  if(!row)return reply({connected:false});
  let payload=wrParse(row.payload);
  if(!payload)return reply({connected:false,error:'snapshot'});
  const auth=await wrAuthTag(row.api_key);
  let refreshedAt=row.refreshed_at,stale=false,error='',authExpired=false;
  if(force||Date.now()-refreshedAt>WR_TTL){
    try{
      // 发起时即确定本次书架刷新的顺序；写入时再原子校验，迟到旧请求不能覆盖新书架。
      const seq=await wrBeginRequest(db,user,auth,row.conn_id,'shelf','');
      if(seq==null)return wrStaleReply('connection_changed');
      const fresh=wrMerge(payload,await wrLoad(row.api_key));
      const nextAt=Date.now();
      const updated=await db.prepare(`UPDATE weread_accounts SET refreshed_at=?,payload=?
        WHERE account=? AND auth_tag=? AND conn_id=? AND EXISTS (
          SELECT 1 FROM weread_request_versions WHERE account=? AND conn_id=? AND kind='shelf' AND book_id='' AND seq=?
        )`)
        .bind(nextAt,JSON.stringify(fresh),user,auth,row.conn_id,user,row.conn_id,seq).run();
      if(!updated.meta.changes){
        const why=await wrRequestState(db,user,auth,row.conn_id,'shelf','',seq);
        return wrStaleReply(why);
      }
      payload=fresh;refreshedAt=nextAt;error='';
    }catch(e){
      if(!(e instanceof WeReadError))throw e;
      stale=true;error=e.message;authExpired=e.code==='auth';
    }
  }
  const progress=await wrProgressMap(db,user,auth,row.conn_id);
  return reply(wrViewWithProgress(payload,progress,refreshedAt,row.api_key,{stale,authExpired,error}));
}

async function wrGetProgress(env,user,id,fresh){
  const db=env.DB;
  if(typeof id!=='string'||!id||id.length>200)return reply({error:'book'},400);
  const row=await wrAccount(env,user);
  if(!row)return reply({connected:false,error:'not_connected'},409);
  const payload=wrParse(row.payload);
  if(!payload?.books.some(b=>b.id===id))return reply({error:'book'},404);
  const auth=await wrAuthTag(row.api_key);
  if(!fresh){
    const cached=await db.prepare('SELECT payload FROM weread_progress WHERE account=? AND book_id=? AND auth=? AND conn_id=?')
      .bind(user,id,auth,row.conn_id).first();
    if(cached){
      try{return reply({progress:JSON.parse(cached.payload)});}catch{}
    }
  }
  try{
    // 发起时确定本次进度请求的顺序；同一连接内后发起的请求会取代先发起但迟到的请求。
    const seq=await wrBeginRequest(db,user,auth,row.conn_id,'progress',id);
    if(seq==null)return wrStaleReply('connection_changed');
    const progress=await wrProgress(row.api_key,id);
    const now=Date.now();
    // 仅当账号仍绑定同一 API Key、同一连接版本且当前请求仍是最新请求时写入。
    const written=await db.prepare(`INSERT INTO weread_progress(account,book_id,conn_id,auth,fetched_at,payload)
      SELECT ?,?,?,?,?,? WHERE ${WR_CONN_GUARD} AND ${WR_REQ_GUARD}
      ON CONFLICT(account,book_id) DO UPDATE SET conn_id=excluded.conn_id,auth=excluded.auth,fetched_at=excluded.fetched_at,payload=excluded.payload`)
      .bind(user,id,row.conn_id,auth,now,JSON.stringify(progress),
        user,auth,row.conn_id,user,row.conn_id,'progress',id,seq).run();
    if(!written.meta.changes){
      const why=await wrRequestState(db,user,auth,row.conn_id,'progress',id,seq);
      return wrStaleReply(why);
    }
    return reply({progress});
  }catch(e){
    if(!(e instanceof WeReadError))throw e;
    if(e.code==='auth')return reply({error:'auth',authExpired:true,message:e.message},401);
    return reply({error:e.code,message:e.message},502);
  }
}

async function wrGetNotes(env,user,id,fresh,params){
  const db=env.DB;
  if(typeof id!=='string'||!id||id.length>200)return reply({error:'book'},400);
  const offset=Math.max(0,Math.min(10000,Math.floor(Number(params.get('offset'))||0)));
  const limit=Math.max(1,Math.min(WR_PAGE_MAX,Math.floor(Number(params.get('limit'))||WR_PAGE_DEFAULT)));
  const row=await wrAccount(env,user);
  if(!row)return reply({connected:false,error:'not_connected'},409);
  const payload=wrParse(row.payload);
  if(!payload?.books.some(b=>b.id===id))return reply({error:'book'},404);
  const auth=await wrAuthTag(row.api_key);
  const cached=await wrReadNotesCache(db,user,id,auth,row.conn_id);
  const now=Date.now();
  if(cached&&!fresh&&now-cached.fetchedAt<WR_NOTES_TTL){
    return reply(wrNotesView(cached,offset,limit,params,{fetchedAt:cached.fetchedAt,snapshot:cached.snapshot}));
  }
  let seq,notes;
  try{
    // 发起时确定本次笔记请求的顺序；强制刷新与首次读取都受同一连接内的请求版本保护。
    seq=await wrBeginRequest(db,user,auth,row.conn_id,'notes',id);
    if(seq==null)return wrStaleReply('connection_changed');
    notes=await wrNotes(row.api_key,id);
  }catch(e){
    if(!(e instanceof WeReadError))throw e;
    if(e.code==='auth')return reply({error:'auth',authExpired:true,message:e.message},401);
    if(cached){
      return reply(wrNotesView(cached,offset,limit,params,{fetchedAt:cached.fetchedAt,snapshot:cached.snapshot,stale:true,error:e.message}));
    }
    return reply({error:e.code,message:e.message},502);
  }
  const savedAt=Date.now();
  const snapshot=wrNewConnId();
  let saved=false;
  try{
    saved=await wrWriteNotes(db,user,id,auth,row.conn_id,auth,seq,snapshot,savedAt,notes);
  }catch{
    // 官方数据已成功获取但缓存事务失败：确认连接与请求版本仍然有效后，本次结果直接返回且不改动旧缓存。
    const why=await wrRequestState(db,user,auth,row.conn_id,'notes',id,seq);
    if(why)return wrStaleReply(why);
    return reply(wrNotesView({...notes,fetchedAt:savedAt},offset,limit,params,{
      fetchedAt:savedAt,snapshot,
      cacheWarning:'本次已成功读取最新笔记，但缓存保存失败，当前显示本次结果；原有缓存保持不变。'
    }));
  }
  if(!saved){
    const why=await wrRequestState(db,user,auth,row.conn_id,'notes',id,seq);
    return wrStaleReply(why);
  }
  return reply(wrNotesView({...notes,fetchedAt:savedAt},offset,limit,params,{fetchedAt:savedAt,snapshot}));
}

export async function weread(request,env,user,url){
  const db=env.DB;
  if(!user)return reply({error:'signin'},401);
  const method=request.method;
  if(method==='GET'){
    if(url.searchParams.has('progress'))
      return wrGetProgress(env,user,url.searchParams.get('progress'),url.searchParams.get('fresh')==='1');
    if(url.searchParams.has('notes'))
      return wrGetNotes(env,user,url.searchParams.get('notes'),url.searchParams.get('fresh')==='1',url.searchParams);
    return wrGetSnapshot(env,user,url.searchParams.get('force')==='1');
  }
  if(method!=='POST')return reply({error:'method'},405);
  const origin=request.headers.get('Origin');
  if((origin&&origin!==url.origin)||request.headers.get('Sec-Fetch-Site')==='cross-site')
    return reply({error:'origin'},403);
  if(request.headers.get('Content-Type')?.split(';')[0]!=='application/json')return reply({error:'type'},415);
  let body;
  try{
    const raw=await request.text();
    if(raw.length>4096)return reply({error:'size'},413);
    body=JSON.parse(raw);
  }catch{return reply({error:'format'},400);}
  const action=body?.action;
  if(action==='disconnect'){
    // 同一事务里清掉密钥、书架缓存、进度、笔记分块与笔记元数据，避免异步请求残留。
    await db.batch([
      db.prepare('DELETE FROM weread_note_chunks WHERE account=?').bind(user),
      db.prepare('DELETE FROM weread_notes WHERE account=?').bind(user),
      db.prepare('DELETE FROM weread_progress WHERE account=?').bind(user),
      db.prepare('DELETE FROM weread_request_versions WHERE account=?').bind(user),
      db.prepare('DELETE FROM weread_accounts WHERE account=?').bind(user)
    ]);
    return reply({connected:false});
  }
  if(action==='refresh')return wrGetSnapshot(env,user,true);
  if(action==='connect'){
    const key=typeof body.key==='string'?body.key.trim():'';
    if(!WR_KEY.test(key))
      return reply({error:'invalid_key',message:'请粘贴微信读书官方授权页获取的 API Key（以 wrk- 开头）。'},400);
    let fresh;
    try{fresh=await wrLoad(key);}
    catch(e){
      if(e instanceof WeReadError)return reply({error:e.code,message:e.message},e.code==='auth'?400:502);
      throw e;
    }
    // 每次成功建立连接生成独立版本；旧连接仍在途的异步请求写入时会被版本校验拒绝。
    const connId=wrNewConnId();
    const now=Date.now();
    await db.batch([
      db.prepare('DELETE FROM weread_note_chunks WHERE account=?').bind(user),
      db.prepare('DELETE FROM weread_notes WHERE account=?').bind(user),
      db.prepare('DELETE FROM weread_progress WHERE account=?').bind(user),
      db.prepare('DELETE FROM weread_request_versions WHERE account=?').bind(user),
      db.prepare(`INSERT INTO weread_accounts(account,api_key,auth_tag,conn_id,refreshed_at,payload) VALUES(?,?,?,?,?,?)
        ON CONFLICT(account) DO UPDATE SET api_key=excluded.api_key,auth_tag=excluded.auth_tag,conn_id=excluded.conn_id,refreshed_at=excluded.refreshed_at,payload=excluded.payload`)
        .bind(user,await sealSecret(config(env),user,key),await wrAuthTag(key),connId,now,JSON.stringify(fresh))
    ]);
    return reply(wrViewWithProgress(fresh,new Map(),now,key));
  }
  return reply({error:'action'},400);
}
