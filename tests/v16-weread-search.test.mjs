import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import {fixture} from './db.mjs';
import {buildWereadMarkdown,sanitizeBookFileName,mergeWereadMarked} from '../web/js/core/weread-export.js';
import {buildSearchIndex,searchIndex,highlightHtml,snippetAround,tokenize} from '../web/js/core/search/index.js';

test('V16 微信读书导出：Front Matter、章节、去重、截断说明、筛选与文件名安全',()=>{
  const book={id:'book/abc:123',title:'三体: 黑暗/森林*?',author:'刘慈欣',last:1700000500,progress:{percent:85},notes:{
    counts:{bookmarks:205,bookmarksTruncated:true,reviews:30,reviewsTruncated:true},
    bookmarks:[
      {id:'m1',text:'第一条划线',chapter:'第一章',createTime:1700000000},
      {id:'m1',text:'第一条划线重复',chapter:'第一章',createTime:1700000000},
      {id:'',text:'缺 ID 独立划线甲',chapter:'第一章',createTime:1700000010},
      {id:'',text:'缺 ID 独立划线乙',chapter:'第二章',createTime:1700000020}
    ],
    reviews:[
      {id:'r1',content:'我的想法',abstract:'原文',chapter:'第二章',createTime:1700000200},
      {id:'r1',content:'重复想法',abstract:'原文',chapter:'第二章',createTime:1700000200}
    ]
  }};
  const md=buildWereadMarkdown(book).text;
  assert.match(md,/^---\ntitle: "三体: 黑暗\/森林\*\?"/);
  assert.match(md,/source: 微信读书/);assert.match(md,/bookId: "book\/abc:123"/);assert.match(md,/readingProgress: 85/);
  assert.match(md,/当前导出包含已缓存的笔记，部分较早内容可能未包含/);
  assert.match(md,/## 第一章[\s\S]*### 划线[\s\S]*第一条划线/);
  assert.equal((md.match(/第一条划线/g)||[]).length,1);
  assert.match(md,/缺 ID 独立划线甲/);assert.match(md,/缺 ID 独立划线乙/);
  assert.match(md,/## 第二章[\s\S]*### 我的想法[\s\S]*我的想法/);
  assert.equal((md.match(/^我的想法$/gm)||[]).length,1);assert.ok(!md.includes('重复想法'));
  assert.match(md,/记录时间：2023-11-15/);
  const onlyMarks=buildWereadMarkdown(book,{only:'bookmarks'}).text;
  assert.ok(onlyMarks.includes('第一条划线')&&!onlyMarks.includes('我的想法'));
  const onlyReviews=buildWereadMarkdown(book,{only:'reviews'}).text;
  assert.ok(onlyReviews.includes('我的想法')&&!onlyReviews.includes('第一条划线'));
  const filename=sanitizeBookFileName(book);
  assert.ok(!/[\\/:*?"<>|]/.test(filename));assert.ok(filename.length<=90);assert.ok(filename.endsWith('.md'));
  assert.notEqual(sanitizeBookFileName({...book,id:'other123'}),filename);
  const body='<!-- STUDY-TRACKER:START -->\n新生成\n<!-- STUDY-TRACKER:END -->';
  const merged=mergeWereadMarked('<!-- STUDY-TRACKER:START -->\n旧\n<!-- STUDY-TRACKER:END -->\n我手写的笔记',body);
  assert.ok(merged.includes('新生成')&&!merged.includes('旧')&&merged.endsWith('我手写的笔记'));
  assert.equal(mergeWereadMarked('没有标记的手写文件',body),null);
  const fresh=mergeWereadMarked('',body);assert.ok(fresh.startsWith('<!-- STUDY-TRACKER:START -->')&&fresh.endsWith('<!-- STUDY-TRACKER:END -->\n'));
});

test('V16 全站搜索：中文 n-gram、英文大小写、多关键词、分组、高亮转义与片段',()=>{
  const items=[
    {type:'课程',title:'Python+FastAPI+LangGraph多Agent搭建企业级AI应用',body:'LangGraph 课程 导学 中文',route:'courses'},
    {type:'课时',title:'P2 安装环境',body:'Python Agent 环境配置',route:'courses'},
    {type:'题库',title:'两数之和',body:'哈希表 数组 <script>alert(1)</script>',route:'algo'},
    {type:'微信读书',title:'三体 · 划线',body:'弱小和无知不是生存的障碍 第一章',route:'weread'},
    {type:'错题中心',title:'极限计算',body:'洛必达 计算错误 高数',route:'mistakes'}
  ];
  const idx=buildSearchIndex(items);
  const r=searchIndex(idx,'多agent');
  assert.equal(r.total,1);assert.equal(r.groups[0].type,'课程');
  assert.equal(searchIndex(idx,'PYTHON').total,2);
  assert.equal(searchIndex(idx,'不存在的词xyz').total,0);
  const multi=searchIndex(idx,'python 环境');
  assert.equal(multi.total,1);assert.equal(multi.groups[0].items[0].title,'P2 安装环境');
  const cn=searchIndex(idx,'生存的障碍');
  assert.equal(cn.total,1);assert.equal(cn.groups[0].type,'微信读书');
  const limited=searchIndex(idx,'学习',{limit:1});
  assert.equal(limited.total,0);
  const html=highlightHtml('哈希表 <script>alert(1)</script> 数组','哈希表');
  assert.match(html,/^<mark>哈希表<\/mark>/);assert.ok(!html.includes('<script>'));assert.ok(html.includes('&lt;script&gt;'));
  const hl2=highlightHtml('Python+FastAPI+LangGraph多Agent搭建','python');
  assert.match(hl2,/<mark>Python<\/mark>/);
  assert.match(snippetAround('前缀'.repeat(50)+'目标关键词'+'后缀'.repeat(50),'目标关键词',30),/….*目标关键词.*…/);
  assert.ok(tokenize('中文 English123').includes('中文'));assert.ok(tokenize('中文 English123').includes('english123'));
  // 非法 HTML 注入字符不会变成标签
  const evil=buildSearchIndex([{type:'测试',title:'<img onerror=alert(1)>',body:'x',route:''}]);
  const out=highlightHtml(searchIndex(evil,'img').groups[0].items[0].title,'img');
  assert.ok(out.includes('<mark>img</mark>')&&!out.includes('<img'));assert.ok(highlightHtml('<img src=x>','x').includes('&lt;img'));
});

test('V16 笔记缓存读取：元数据与分块交叉刷新时自动重试，不混合旧元数据与新分块',async()=>{
  const env=fixture();
  const realFetch=globalThis.fetch;
  const gateway='https://i.weread.qq.com/api/agent/gateway';
  let text='旧笔记';
  globalThis.fetch=async(url,init)=>{
    assert.equal(String(url),gateway);
    const payload=JSON.parse(init.body);
    if(payload.api_name==='/shelf/sync')return Response.json({bookCount:1,books:[{bookId:'b1',title:'缓存书',readUpdateTime:100,finishReading:0}],albums:[],mp:{}});
    if(payload.api_name==='/readdata/detail')return Response.json({totalReadTime:60,readDays:1,shareInfo:{finishReadingCount:0}});
    if(payload.api_name==='/book/bookmarklist')return Response.json({updated:[{bookmarkId:'m1',bookId:'b1',chapterUid:1,markText:text,createTime:100}],chapters:[{chapterUid:1,title:'第一章'}]});
    if(payload.api_name==='/review/list/mine')return Response.json({reviews:[{review:{reviewId:'r1',content:'想法-'+text,abstract:'原文',chapterName:'第一章',createTime:200,star:1}}],hasMore:0,totalCount:1});
    throw Error('unexpected '+payload.api_name);
  };
  try{
    const call=(path='',body)=>worker.fetch(new Request('https://tracker.test/api/weread'+path,{method:body?'POST':'GET',headers:{'oai-authenticated-user-id':'w',...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}),env);
    await call('',{action:'connect',key:'wrk-cache-consistency'});
    const initial=await (await call('?notes=b1&fresh=1')).json();
    assert.equal(initial.notes.bookmarks[0].text,'旧笔记');
    assert.equal(initial.notes.snapshot.length>0,true);
    const oldSnapshot=initial.notes.snapshot;
    // 模拟另一设备在“读元数据”与“读分块”之间提交新缓存：旧代码会把旧 meta + 新 chunks 混在一起。
    const realDB=env.DB;let armed=true;
    const newMeta={version:2,snapshot:'snap-new-version',counts:{bookmarks:1,bookmarksAtLeast:1,bookmarksFetched:1,bookmarksCached:1,bookmarksTotalKnown:true,bookmarksTruncated:false,reviews:1,reviewsAtLeast:1,reviewsFetched:1,reviewsCached:1,reviewsTotalKnown:true,reviewsTruncated:false,pages:1},chapters:['第一章']};
    const newChunk=JSON.stringify([{id:'m1',text:'新笔记',chapter:'第一章',createTime:100}]);
    const newReviewChunk=JSON.stringify([{id:'r1',content:'想法-新笔记',abstract:'原文',chapter:'第一章',createTime:200}]);
    const newTime=Date.now()+5000;
    env.DB={prepare(query){
      const inner=realDB.prepare(query);
      return {bind(...args){
        const st=inner.bind(...args);
        return {first:()=>st.first(),run:()=>st.run(),all:()=>{
          const result=st.all();
          if(armed&&/FROM weread_note_chunks/.test(query)){
            armed=false;
            env.sql.prepare('UPDATE weread_notes SET fetched_at=?,payload=? WHERE account=? AND book_id=?').run(newTime,JSON.stringify(newMeta),'w','b1');
            env.sql.prepare("UPDATE weread_note_chunks SET fetched_at=?,payload=? WHERE account=? AND book_id=? AND kind='bookmark'").run(newTime,newChunk,'w','b1');
            env.sql.prepare("UPDATE weread_note_chunks SET fetched_at=?,payload=? WHERE account=? AND book_id=? AND kind='review'").run(newTime,newReviewChunk,'w','b1');
          }
          return result;
        }};
      }};
    }};
    const res=await call('?notes=b1');
    assert.equal(res.status,200);
    const body=await res.json();
    assert.equal(body.notes.bookmarks[0].text,'新笔记');
    assert.equal(body.notes.reviews[0].content,'想法-新笔记');
    assert.equal(body.notes.snapshot,'snap-new-version');
    assert.notEqual(body.notes.snapshot,oldSnapshot);
    assert.equal(armed,false);
    // 恢复真实 DB 包装后继续读取第二页，版本保持一致
    env.DB=realDB;
    const page2=await (await call('?notes=b1&offset=20&limit=20')).json();
    assert.equal(page2.notes.snapshot,'snap-new-version');
    assert.equal(page2.notes.hasMore,false);
  }finally{globalThis.fetch=realFetch;}
});
