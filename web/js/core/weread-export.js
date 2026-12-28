/* 微信读书笔记 Markdown 纯生成逻辑（可单元测试）。 */
import { dstr, beijingParts, pad2 } from './util.js';
const START='<!-- STUDY-TRACKER:START -->',END='<!-- STUDY-TRACKER:END -->';
export function sanitizeBookFileName(book){
  const title=String(book?.title||'未命名书籍').replace(/[\\/:*?"<>|\r\n\t]/g,' ').replace(/\s+/g,' ').trim().replace(/^[.\s]+|[.\s]+$/g,'').slice(0,60)||'未命名书籍';
  const id=String(book?.id||'').replace(/[^A-Za-z0-9_-]/g,'').slice(-8)||'book';
  return title+'-'+id+'.md';
}
function yaml(v){return JSON.stringify(String(v==null?'':v));}
function when(ts){if(!ts)return '';const p=beijingParts(Number(ts)*1000);return p.y+'-'+pad2(p.m)+'-'+pad2(p.d)+' '+pad2(p.h)+':'+pad2(p.min);}
function dedupe(list,key){const seen=new Set(),out=[];for(const x of list||[]){const id=String(x?.[key]??'').trim()||('__'+out.length);if(seen.has(id))continue;seen.add(id);out.push(x);}return out;}
export function wereadCoverageNote(book){
  const c=book?.notes?.counts||{};
  if(c.bookmarksTruncated||c.reviewsTruncated||c.reviewsTotalKnown===false)return '当前导出包含已缓存的笔记，部分较早内容可能未包含（单书最多缓存最新 200 条划线/想法、单条最多 4000 字；想法最多请求 20 页）。';
  return '当前导出来自本站已缓存的笔记；未缓存的更早内容可能未包含。';
}
export function buildWereadMarkdown(book,options={}){
  const notes=book?.notes||{};
  const only=options.only||'both',value=Number(options.since)||0;
  const since=value>1e11?Math.floor(value/1000)-1:value;
  const marks=only==='reviews'?[]:dedupe(notes.bookmarks,'id').filter(x=>!since||Number(x.createTime||0)>since);
  const reviews=only==='bookmarks'?[]:dedupe(notes.reviews,'id').filter(x=>!since||Number(x.createTime||0)>since);
  const pct=Number.isFinite(book?.progress?.percent)?book.progress.percent:'';
  const lines=['---',`title: ${yaml(book?.title||'未命名书籍')}`,`author: ${yaml(book?.author||'')}`,'source: 微信读书',`bookId: ${yaml(book?.id||'')}`,`readingProgress: ${pct}`,`updated: ${dstr(Date.now())}`,'tags:','  - 微信读书','  - 阅读笔记','---','',`# ${book?.title||'未命名书籍'}`,'','## 基本信息','',`- 作者：${book?.author||'未知'}`,`- 阅读进度：${pct===''?'未知':pct+'%'}`,`- 最近阅读：${book?.last?when(book.last):'未知'}`,`- 划线数量：${book?.notes?.counts?.bookmarks??marks.length}`,`- 想法数量：${book?.notes?.counts?.reviews??reviews.length}`,'',`> ${wereadCoverageNote(book)}`,''];
  if(notes.cacheWarning)lines.push('> 注意：最近一次缓存保存失败，以下来自本次读取结果。','');
  if(options.fullExport)lines.push('> 本次为完整已缓存笔记导出：已核对快照并合并全部分页。','');
  const chapters=new Map();
  function ensure(ch){const key=ch||'未分章';if(!chapters.has(key))chapters.set(key,{marks:[],reviews:[]});return chapters.get(key);}
  for(const m of marks)ensure(m.chapter).marks.push(m);
  for(const r of reviews)ensure(r.chapter).reviews.push(r);
  for(const [chapter,group] of chapters){
    if(!group.marks.length&&!group.reviews.length)continue;
    lines.push('## '+chapter,'');
    if(group.marks.length){lines.push('### 划线','');for(const m of group.marks){lines.push('> '+String(m.text||'').split(/\r?\n/).join('\n> '),'',`记录时间：${when(m.createTime)||'未知'}`,'');if(m.truncated)lines.push('> 原文过长，本站缓存已截断。','');}}
    if(group.reviews.length){lines.push('### 我的想法','');for(const r of group.reviews){if(r.abstract)lines.push('> '+String(r.abstract).split(/\r?\n/).join('\n> '),'');lines.push(String(r.content||''),'',`记录时间：${when(r.createTime)||'未知'}`,'');if(r.truncated)lines.push('> 内容过长，本站缓存已截断。','');}}
  }
  return {text:lines.join('\n'),filename:sanitizeBookFileName(book),bookmarks:marks.length,reviews:reviews.length,coverage:wereadCoverageNote(book)};
}

export function mergeWereadMarked(old,body){
  if(!old)return START+'\n'+body+'\n'+END+'\n';
  const a=old.indexOf(START),b=old.indexOf(END,a+START.length);
  if(a<0||b<0)return null;
  return old.slice(0,a+START.length)+'\n'+body+'\n'+old.slice(b);
}
export { START, END };

/* 完整已缓存笔记导出：按 snapshot 一致性逐页读取、去重、排序、核对数量。
   fetchPage(offset,limit) 需返回与 /api/weread?notes= 相同结构；可在 Node 注入假实现做精确时序测试。 */
function wrNoteId(x,_kind){
  if(!x||typeof x!=='object')return '';
  const id=x.id??x.reviewId??x.bookmarkId??x.bookmark_id??x.review_id;
  return id===undefined||id===null||String(id)===''?'':String(id);
}
function wrDedupe(list,kind){
  const seen=new Set(),out=[];
  for(const x of list||[]){
    const id=wrNoteId(x,kind);
    if(id){if(seen.has(id))continue;seen.add(id);}
    out.push(x);
  }
  return out;
}
export function wereadGeneratedShrink(old,body){
  const a=old.indexOf(START),b=old.indexOf(END,a+START.length);
  if(a<0||b<0)return {oldCount:0,newCount:0,shrink:false,noMarker:true};
  const prev=old.slice(a+START.length,b);
  const count=t=>(String(t).match(/记录时间：/g)||[]).length;
  const oldCount=count(prev),newCount=count(body);
  return {oldCount,newCount,shrink:newCount<oldCount,noMarker:false};
}
export async function collectWereadNotes(fetchPage,options={}){
  const limit=Math.max(1,Math.min(50,Math.floor(Number(options.limit)||50)));
  const maxPages=Math.max(1,Math.min(400,Math.floor(Number(options.maxPages)||100)));
  const q=String(options.q||''),chapter=String(options.chapter||'');
  const suffix=(q||chapter)?'&q='+encodeURIComponent(q)+'&chapter='+encodeURIComponent(chapter):'';
  const cancel=typeof options.cancel==='function'?options.cancel:()=>false;
  const first=await fetchPage(0,limit,suffix);
  if(!first||!first.notes)throw new Error('笔记接口未返回数据');
  if(first.error)throw new Error(first.error==='auth'?'微信读书授权已失效':String(first.error));
  const snapshot=String(first.notes.snapshot||first.notes.fetchedAt||'');
  if(!snapshot)throw new Error('笔记缓存缺少快照标识，无法确认完整导出');
  const marks=[],reviews=[];
  let pages=0,offset=0,counts=first.notes.counts||null,loaded=first.notes.loaded||null;
  let hasMore=!!first.notes.hasMore,filtered=first.notes.filtered||null;
  while(true){
    if(cancel())throw new Error('用户取消导出');
    const cur=pages===0?first:await fetchPage(offset,limit,suffix);
    if(!cur||!cur.notes)throw new Error('分页读取失败');
    if(cur.error)throw new Error(String(cur.error));
    if(String(cur.notes.snapshot||cur.notes.fetchedAt||'')!==snapshot)throw new Error('笔记已更新（其他设备已刷新），请重新导出以取得一致快照');
    if(cur.notes.cacheWarning)throw new Error('缓存保存失败，无法保证完整导出');
    marks.push(...(Array.isArray(cur.notes.bookmarks)?cur.notes.bookmarks:[]));
    reviews.push(...(Array.isArray(cur.notes.reviews)?cur.notes.reviews:[]));
    pages++;
    hasMore=!!cur.notes.hasMore;
    if(!hasMore)break;
    if(pages>=maxPages)throw new Error('分页数量超过安全上限，已中止完整导出');
    offset+=limit;
  }
  const bookmarks=wrDedupe(marks,'bookmark'),reviewsOut=wrDedupe(reviews,'review');
  const expectedMarks=Number(filtered?.bookmarks??loaded?.bookmarks??bookmarks.length);
  const expectedReviews=Number(filtered?.reviews??loaded?.reviews??reviewsOut.length);
  if(bookmarks.length<expectedMarks||reviewsOut.length<expectedReviews)throw new Error('合并后的笔记数量与缓存统计不一致，已中止导出');
  return {notes:{bookmarks,reviews:reviewsOut,counts,chapters:first.notes.chapters||[],snapshot,fetchedAt:first.notes.fetchedAt||0,cacheWarning:null},snapshot,pages,complete:true,counts:{bookmarks:bookmarks.length,reviews:reviewsOut.length,expectedMarks,expectedReviews}};
}

/* ========== V16-02 批量/增量导出编排（纯函数，可单测与注入精确时序） ========== */
export async function runWereadBatchExport(books, exportOne, options={}){
  const list=(Array.isArray(books)?books:[]).filter(b=>b&&b.id);
  const kind=options.kind==='obs'?'obs':'md';
  const sinceFor=typeof options.since==='function'?options.since:(()=>Number(options.since)||0);
  const cancel=typeof options.shouldCancel==='function'?options.shouldCancel:()=>false;
  const onProgress=typeof options.onProgress==='function'?options.onProgress:()=>{};
  const total=list.length,_done=0;
  const results=[],failed=[],skipped=[];
  let processed=0,cancelled=false;
  for(const book of list){
    if(cancel()){cancelled=true;break;}
    const since=Math.max(0,Number(sinceFor(book))||0);
    try{
      const out=await exportOne(book,{kind,since,cancel});
      if(out&&out.skipped)skipped.push({bookId:String(book.id),title:String(book.title||''),reason:out.reason||'无新增内容'});
      else results.push({bookId:String(book.id),title:String(book.title||''),...(out||{})});
    }catch(e){
      if(e&&e.cancelled){cancelled=true;break;}
      failed.push({bookId:String(book.id),title:String(book.title||''),error:e&&e.message?String(e.message):String(e)});
    }
    processed++;
    onProgress({done:processed,total,percent:total?Math.round(processed*100/total):100,current:book.title||String(book.id),failed:failed.length,succeeded:results.length,skipped:skipped.length});
  }
  return {total,done:processed,processed,succeeded:results.length,failed,skipped,results,cancelled,kind,
    percent:total?Math.round(processed*100/total):100};
}
export function buildWereadBatchReport(result,options={}){
  const r=result||{};
  const at=options.at||Date.now();
  const mode=options.mode==='incremental'?'增量导出（逐书自上次成功导出后新增）':'批量导出（全部已缓存/可读取笔记）';
  const kind=(r.kind||options.kind)==='obs'?'Obsidian 仓库':'Markdown ZIP';
  const lines=['# 微信读书批量导出报告','',`- 生成时间：${when(Math.floor(at/1000))||dstr(at)}`,`- 导出模式：${mode}`,`- 导出格式：${kind}`,`- 书籍总数：${r.total??0}`,`- 成功：${r.succeeded??0}`,`- 跳过：${(r.skipped||[]).length}`,`- 失败：${(r.failed||[]).length}`,`- 是否取消：${r.cancelled?'是（已完成部分保持有效）':'否'}`,''];
  if((r.skipped||[]).length){lines.push('## 跳过的书籍','');for(const s of r.skipped)lines.push(`- ${s.title||s.bookId}：${s.reason||'无新增内容'}`);lines.push('');}
  if((r.failed||[]).length){lines.push('## 失败明细','');for(const f of r.failed)lines.push(`- ${f.title||f.bookId}：${f.error||'未知错误'}`);lines.push('');}
  if((r.results||[]).length){lines.push('## 成功明细','');for(const x of r.results){if(x.filename)lines.push(`- ${x.filename}（划线 ${x.bookmarks??0} 条 / 想法 ${x.reviews??0} 条）`);else lines.push(`- ${x.title||x.bookId}`);}lines.push('');}
  return lines.join('\n');
}

// 只接收文件句柄，便于在无真实仓库的环境验证并发保护。
export async function writeMarkedNote(fh,content,confirmReplace=false,toast=()=>{}){
    const file=await fh.getFile();
    const old=await file.text();
    const shrink=wereadGeneratedShrink(old,content);
    if(old&&shrink.noMarker){toast('目标文件已存在且没有同步标记，为保护手写内容已跳过。请先重命名或删除该文件。','err');return false;}
    if(shrink.shrink&&!confirmReplace){
      toast(`本次导出 ${shrink.newCount} 条记录少于已同步的 ${shrink.oldCount} 条，为避免删除完整笔记已跳过；确认内容完整后可在导出选项中明确覆盖。`,'err');
      return false;
    }
    const merged=mergeWereadMarked(old,content);
    if(merged==null){toast('目标文件已存在且没有同步标记，为保护手写内容已跳过。请先重命名或删除该文件。','err');return false;}
    if(await (await fh.getFile()).text()!==old){toast('笔记已被其他应用修改，请重新导出','err');return false;}
    const w=await fh.createWritable();
    try{await w.write(merged);await w.close();}catch(e){try{await w.abort();}catch{}throw e;}
    return true;
}
