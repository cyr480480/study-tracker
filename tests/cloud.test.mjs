import { openSecret } from '../server/crypto.js';
import test from 'node:test';
import {gzipSync,gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import { mergeRecords } from '../web/js/features/sync-merge.js';
import { fixture } from './db.mjs';

test('同一题两端离线各刷一次，练习次数和对应心得均保留',()=>{
  const data = (ids, note) => ({algo:{problems:[{id:'p',attempts:1+ids.length,syncAttempts:ids,
    practiceNotes:note?[{round:2,note}]:[]}]}});
  const base=data([]), left=data(['L'],'电脑'), right=data(['R'],'手机');
  const merged=mergeRecords(base,left,right);
  const p=merged.state.algo.problems[0];
  assert.equal(merged.conflicts.length,0);
  assert.equal(p.attempts,3);
  assert.deepEqual(p.practiceNotes,[{round:3,note:'电脑'},{round:2,note:'手机'}]);
  const replay = mergeRecords(base,left,merged.state);
  assert.equal(replay.conflicts.length,0);
  assert.equal(replay.state.algo.problems[0].attempts,3);
});

const root = 'https://tracker.test';
test('佳明摘要仅归属原账号，拒绝无权写入、未知字段、过期覆盖，缺失值不擦除',async()=>{
  const env=fixture();env.HEALTH_WRITER='fixture';
  await client(env,'a',data);
  const call=async(user,key,row)=>worker.fetch(new Request(root+'/api/health',{
    method:row?'POST':'GET',headers:{'Content-Type':'application/json','X-Health-Key':key,'oai-authenticated-user-id':user},
    body:row?JSON.stringify([row]):undefined}),env);
  const row={day:'2026-12-20',collected:100,steps:123,sleep:25000};
  assert.equal((await call('a','',row)).status,403);
  assert.equal((await call('','fixture',{...row,location:'private'})).status,400);
  assert.equal((await call('','fixture',row)).status,200);
  await call('','fixture',{day:row.day,collected:120,steps:234});
  await call('','fixture',row);
  assert.deepEqual(await (await call('a','')).json(),[{...row,collected:120,steps:234}]);
  assert.deepEqual(await (await call('b','')).json(),[]);
  assert.equal((await call('','')).status,403);
  assert.equal((await (await call('','fixture')).json())[0].steps,undefined);
  const collected=Date.parse(row.day+'T10:00:00+08:00');
  const report='睡眠 7.0 小时。\n夜间 HRV 50 毫秒。';
  for(const invalid of ['',null,42,'a'.repeat(2001)]){
    assert.equal((await call('','fixture',{...row,collected,report:invalid})).status,400);
  }
  assert.equal((await call('','fixture',{...row,collected,report})).status,200);
  await call('','fixture',{day:row.day,collected:collected+86400000,steps:300});
  const [saved]=await (await call('a','')).json();
  assert.equal(saved.report,report);
  assert.equal(saved.reportedAt,collected);
  assert.equal(saved.steps,300);
  assert.deepEqual(await (await call('b','')).json(),[]);
  const [meta]=await (await call('','fixture')).json();
  assert.equal(meta.report,undefined);
  assert.match(meta.reportHash,/^[a-f0-9]{64}$/);
});
test('历史补录仅写缺失的日报，保留原始采集时间，排除未来和窗口外数据',async()=>{
  const env=fixture();env.HEALTH_WRITER='fixture';
  await client(env,'a',data);
  const request=(backfill,key='fixture')=>worker.fetch(new Request(root+'/api/health',{
    method:'POST',headers:{'Content-Type':'application/json','X-Health-Key':key},
    body:JSON.stringify({backfill})}),env);
  const insert=env.sql.prepare('INSERT INTO health_days VALUES(?,?,?,?)');
  const day=n=>'2025-01-'+String(n).padStart(2,'0');
  for(const n of [1,2,8,9])insert.run('a',day(n),100+n,JSON.stringify({sleep:3600*n,hrv:n*10,acute:n}));
  const original=JSON.stringify({report:'旧日报',reportedAt:99,hrv:15});
  insert.run('a',day(10),110,original);
  insert.run('b',day(8),101,JSON.stringify({sleep:10}));
  const dates=[1,8,10,11].map(day);
  assert.equal((await request(dates,'')).status,403);
  assert.equal((await request(['2099-01-01'])).status,400);
  assert.deepEqual(await (await request(dates)).json(),{filled:2});
  assert.deepEqual(await (await request(dates)).json(),{filled:0});
  const get=(n,user='a')=>env.sql.prepare('SELECT * FROM health_days WHERE account=? AND day=?').get(user,day(n));
  assert.equal(get(8).collected,108);
  assert.match(JSON.parse(get(8).metrics).report,/睡眠 8.0小时，此前有记录的 1 天平均 2.0小时/);
  assert.doesNotMatch(JSON.parse(get(1).metrics).report,/平均/);
  assert.equal(get(10).metrics,original);
  assert.equal(get(11),undefined);
  assert.equal(JSON.parse(get(8,'b').metrics).report,undefined);
});
test('清理旧记录和历史中的卡片，其他字段、版本及其他账号不变',async()=>{
  const env=fixture(),legacy={...data,ankiCards:[{question:'test'}]};
  for(const table of ['study_records','study_history']){
    // 0009 迁移为 study_records 增加 restore_token 列（默认 NULL），此处显式列名插入以兼容新旧 schema。
    const cols=table==='study_records'?'(account,revision,payload,updated_at)':'(account,revision,payload,updated_at)';
    for(const user of ['a','b'])env.sql.prepare('INSERT INTO '+table+cols+' VALUES(?,?,?,?)').run(user,7,gzipSync(JSON.stringify(legacy)),123);
  }
  assert.equal((await (await client(env,'a')).json()).legacyCards,true);
  for(let n=0;n<2;n++){
    const res=await worker.fetch(new Request(root+'/api/study?removeCards',{method:'POST',headers:{'oai-authenticated-user-id':'a','X-Study-Account':'a','Content-Type':'application/json'},body:'{}'}),env);
    assert.equal(res.status,200);
  }
  for(const table of ['study_records','study_history']){
    for(const row of env.sql.prepare('SELECT * FROM '+table).all()){
      assert.deepEqual(JSON.parse(gunzipSync(row.payload).toString()),row.account==='a'?data:legacy);
      assert.equal(row.revision,7);
      assert.equal(row.updated_at,123);
    }
  }
});
test('安装清单与图标有效，旧卡片不会重新进入学习记录或历史恢复',async()=>{
  const env=fixture();
  const get=path=>worker.fetch(new Request(root+path,{headers:{'oai-authenticated-user-id':'a','X-Study-Account':'a'}}),env);
  const manifest=await (await get('/manifest.webmanifest')).json();
  for(const icon of manifest.icons){
    const raw=await (await get(icon.src)).arrayBuffer();
    assert.equal(new DataView(raw).getUint32(16),parseInt(icon.sizes));
  }
  assert.equal((await client(env,'a',{...data,ankiCards:[{question:'旧数据'}]})).status,200);
  assert.deepEqual((await (await client(env,'a')).json()).state,data);
  await client(env,'a',data,1);
  assert.deepEqual(await (await get('/api/study?history=1')).json(),data);
});
test('两台设备同日专注独立累计且重试不翻倍',()=>{
  const d=id=>({days:{today:{minutes:25,focusSessions:[{id,minutes:25}]}}});
  const both=mergeRecords({days:{}},d('pc'),d('phone')).state;
  assert.equal(both.days.today.minutes,50);
  assert.equal(mergeRecords({days:{}},d('pc'),both).state.days.today.minutes,50);
});
test('云端历史只返回本人最近 30 个旧版本，过期写入不产生备份',async()=>{
  const env=fixture();
  const history=(user,rev='')=>worker.fetch(new Request(root+'/api/study?history='+rev,
    {headers:{'X-Study-Account':user,'oai-authenticated-user-id':user}}),env);
  for(let i=0;i<33;i++)assert.equal((await client(env,'a',{...data,updatedAt:i},i)).status,200);
  assert.equal((await client(env,'a',data,20)).status,409);
  const rows=await (await history('a')).json();
  assert.equal(rows.length,30);
  assert.equal(rows[0].revision,32);
  assert.equal((await (await history('a',32)).json()).updatedAt,31);
  assert.equal((await history('a',2)).status,404);
  assert.equal((await history('b',32)).status,404);
});
const data = {schema:2, settings:{dailyGoal:3}, courses:[], resources:[], algo:{problems:[]},
  days:{'2026-12-20':{note:'多端验证', minutes:15, problems:[], episodes:[]}}};
function client(env, user, state, revision=0, custom={}) {
  const headers = {'Content-Type':'application/json','X-Study-Account':user, ...custom};
  if (user) headers['oai-authenticated-user-id']=user;
  return worker.fetch(new Request(root+'/api/study?since='+revision,{
    method:state?'PUT':'GET',headers,body:state?JSON.stringify({revision,state}):undefined
  }),env);
}
test('登录身份、用户隔离、同源写入和数据校验',async()=>{
  const env=fixture();
  assert.equal((await client(env,'')).status,401);
  assert.equal((await client(env,'a',data,0,{Origin:'https://other.test'})).status,403);
  assert.equal((await client(env,'a',data,0,{'X-Study-Account':'b'})).status,403);
  assert.equal((await client(env,'a',{schema:2})).status,400);
  assert.equal((await client(env,'a',data)).status,200);
  assert.deepEqual((await (await client(env,'a')).json()).state,data);
  assert.deepEqual(await (await client(env,'b')).json(),{revision:0,state:null});
  assert.equal((await (await client(env,'a',null,1)).json()).state,undefined);
});
test('首次打开只提供当前账号的快照，笔记不会被解析为 HTML',async()=>{
  const env=fixture(), draft=structuredClone(data);
  draft.days['2026-12-20'].note='</script><img src=x> $&';
  assert.equal((await client(env,'a',draft)).status,200);
  async function initial(user) {
    const res=await worker.fetch(new Request(root+'/',{headers:{'oai-authenticated-user-id':user}}),env);
    assert.equal(res.headers.get('Cache-Control'),'private, no-store');
    const html=await res.text();
    return JSON.parse(html.match(/id="initialStudy">([^<]+)</)[1]);
  }
  assert.deepEqual((await initial('a')).state,draft);
  assert.deepEqual(await initial('b'),{revision:0,state:null});
});
test('两端首次创建及后续并发写入均只接受一个相同基线的写入',async()=>{
  const env=fixture();
  for (const revision of [0,1,2]) {
    const pair=await Promise.all([client(env,'a',data,revision),client(env,'a',data,revision)]);
    assert.deepEqual(pair.map(x=>x.status).sort(),[200,409]);
  }
  assert.equal((await (await client(env,'a')).json()).revision,3);
});
test('独立课时、同天笔记和时长可以合并，删除不会被旧设备复活',()=>{
  const base={days:{},courses:[{id:'c',episodes:[{id:'a',done:false},{id:'b',done:false}]},{id:'to-delete'}]};
  const a=structuredClone(base),b=structuredClone(base);
  a.days.today={minutes:10,note:'',episodes:[{ep:'a'}],problems:['p']};
  b.days.today={minutes:0,note:'笔记',episodes:[{ep:'b'}],problems:['p','q']};
  a.courses[0].episodes[0].done=true;
  b.courses[0].episodes[1].done=true;
  a.courses.pop();
  const both=mergeRecords(base,a,b);
  assert.equal(both.conflicts.length,0);
  assert.equal(both.state.courses.length,1);
  assert.ok(both.state.courses[0].episodes.every(e=>e.done));
  assert.deepEqual(both.state.days.today,{minutes:10,note:'笔记',episodes:[{ep:'a'},{ep:'b'}],problems:['p','q']});
});
test('同一笔记冲突需要选择，删除与修改并发需保留双方版本',()=>{
  const base={note:'旧',courses:[{id:'c',title:'旧课'}]};
  const a={note:'电脑',courses:[]};
  const b={note:'手机',courses:[{id:'c',title:'新课'}]};
  const local=mergeRecords(base,a,b),remote=mergeRecords(base,a,b,'remote');
  assert.equal(local.conflicts.length,2);
  assert.deepEqual(local.state,a);
  assert.deepEqual(remote.state,b);
});

test('Anki 汇总的写入校验、用户隔离及过期快照保护',async()=>{
  const env=fixture();
  await client(env,'a',data);
  env.ANKI_WRITER_HASH=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('test'))).toString('hex');
  const call=(key,user,obj)=>worker.fetch(new Request(root+'/api/anki',{method:obj?'POST':'GET',
    headers:{'Content-Type':'application/json','X-Anki-Key':key,'oai-authenticated-user-id':user},
    body:obj?JSON.stringify(obj):undefined}),env);
  const snap={collected:42,decks:[{path:['示例'],counts:[5,1,3,0,0,0],days:[['2026-01-01',1,4800,0,0,1,0]]}]};
  assert.equal((await call('','a',snap)).status,403);
  assert.equal((await call('test','',{...snap,notes:[]})).status,400);
  assert.equal((await call('test','',snap)).status,200);
  assert.equal((await call('test','',{...snap,collected:11})).status,409);
  assert.equal(await (await call('','b')).json(),null);
  assert.deepEqual(await (await call('','a')).json(),snap);
  assert.deepEqual(Object.keys(await (await call('test','')).json()),['digest']);
});

test('微信读书：密钥只存云端、按账号缓存书架并在刷新时保留进度',async()=>{
  const env=fixture();
  const realFetch=globalThis.fetch;
  const gateway='https://i.weread.qq.com/api/agent/gateway';
  let mode='ok', calls=[];
  globalThis.fetch=async(url,init)=>{
    assert.equal(String(url),gateway);
    const payload=JSON.parse(init.body); calls.push(payload.api_name);
    assert.equal(init.headers.Authorization,'Bearer wrk-good-key-1');
    if(mode==='offline')throw new TypeError('network');
    if(mode==='expired')return Response.json({errcode:-2010});
    if(payload.api_name==='/shelf/sync')return Response.json({bookCount:2,books:[
      {bookId:'b1',title:'书一',author:'作者',readUpdateTime:100,finishReading:0,cover:'http://img.example/a.jpg',readerLink:'https://weread.qq.com/web/reader/abc'},
      {bookId:'b2',title:'已读完',author:'乙',readUpdateTime:300,finishReading:1,deepLink:'https://evil.example/x'}
    ],albums:[{albumInfo:{name:'有声书',authorName:'丙',cover:'https://img.example/b.jpg'},albumInfoExtra:{lectureReadUpdateTime:200}}],mp:{}});
    if(payload.api_name==='/readdata/detail'){
      const stats={
        weekly:{totalReadTime:600,readDays:2,shareInfo:{finishReadingCount:0}},
        monthly:{totalReadTime:7200,readDays:5,shareInfo:{finishReadingCount:2}},
        annually:{totalReadTime:90000,readDays:60,shareInfo:{finishReadingCount:7}},
        overall:{totalReadTime:400000,readDays:200,shareInfo:{finishReadingCount:12}}
      };
      return Response.json(stats[payload.mode]||{});
    }
    if(payload.api_name==='/book/bookmarklist'){
      assert.equal(payload.bookId,'b1');
      return Response.json({updated:[
        {bookmarkId:'m1',bookId:'b1',chapterUid:10,markText:'第一条划线',createTime:1700000000},
        {bookmarkId:'m2',bookId:'b1',chapterUid:11,markText:'第二条划线',createTime:1700000100}
      ],chapters:[{chapterUid:10,title:'第一章'},{chapterUid:11,title:'第二章'}]});
    }
    if(payload.api_name==='/review/list/mine'){
      assert.equal(payload.bookid,'b1');
      return Response.json({reviews:[{review:{reviewId:'r1',content:'我的想法',abstract:'对应原文',chapterName:'第一章',createTime:1700000200,star:-1}}],hasMore:0,totalCount:1});
    }
    if(payload.api_name==='/book/readinfo')return Response.json({readingProgress:42,readingTime:600,readDetail:{totalReadDay:3}});
    throw Error('unexpected '+payload.api_name);
  };
  try{
    const call=(user,path='',body,headers={})=>worker.fetch(new Request(root+'/api/weread'+path,{
      method:body?'POST':'GET',
      headers:{'oai-authenticated-user-id':user,...(body?{'Content-Type':'application/json'}:{}),...headers},
      body:body?JSON.stringify(body):undefined}),env);
    assert.equal((await worker.fetch(new Request(root+'/api/weread'),env)).status,401);
    assert.deepEqual(await (await call('a')).json(),{connected:false});
    assert.equal((await call('a','',{action:'connect',key:'wrk-good-key-1'},{Origin:'https://evil.example'})).status,403);
    assert.equal((await call('a','',{action:'connect',key:'wrk-good-key-1'},{'Content-Type':'text/plain'})).status,415);
    assert.equal((await call('a','',{action:'connect',key:'nope'})).status,400);
    mode='expired';
    assert.equal((await call('a','',{action:'connect',key:'wrk-good-key-1'})).status,400);
    assert.equal(env.sql.prepare('SELECT count(*) n FROM weread_accounts').get().n,0);
    mode='ok'; calls=[];
    const res=await call('a','',{action:'connect',key:'wrk-good-key-1'});
    assert.equal(res.status,200);
    const body=await res.json();
    assert.equal(body.connected,true);
    assert.equal(body.keyHint,'wrk-…ey-1');
    assert.equal(JSON.stringify(body).includes('wrk-good-key-1'),false);
    assert.deepEqual(body.books.map(b=>b.title),['已读完','有声书','书一']);
    assert.equal(body.books[0].link,'');
    assert.equal(body.books[2].cover,'https://img.example/a.jpg');
    assert.equal(body.books[2].link,'https://weread.qq.com/web/reader/abc');
    assert.deepEqual(body.month,{seconds:7200,days:5,finished:2});
    assert.deepEqual(body.stats,{
      week:{seconds:600,days:2,finished:0},
      month:{seconds:7200,days:5,finished:2},
      year:{seconds:90000,days:60,finished:7},
      all:{seconds:400000,days:200,finished:12}
    });
    assert.equal(calls.filter(n=>n==='/shelf/sync').length,1);
    calls=[];
    const cached=await (await call('a')).json();
    assert.equal(cached.connected,true);
    assert.deepEqual(calls,[]);
    assert.deepEqual(await (await call('b')).json(),{connected:false});
    const progress=await (await call('a','?progress=b1')).json();
    assert.deepEqual(progress.progress,{percent:42,seconds:600,days:3});
    assert.deepEqual(calls,['/book/readinfo']);
    calls=[];
    assert.deepEqual(await (await call('a','?progress=b1')).json(),{progress:{percent:42,seconds:600,days:3}});
    assert.deepEqual(calls,[]);
    await call('a','?progress=b1&fresh=1');
    assert.deepEqual(calls,['/book/readinfo']);
    assert.equal((await call('a','?progress=zzz')).status,404);
    // 划线 / 想法：首次读取、缓存、强制刷新、离线回退与账号隔离
    calls=[];
    const notes=await (await call('a','?notes=b1')).json();
    assert.deepEqual(notes.notes.bookmarks.map(m=>[m.text,m.chapter]),[['第二条划线','第二章'],['第一条划线','第一章']]);
    assert.deepEqual(notes.notes.reviews.map(r=>[r.content,r.abstract,r.chapter]),[['我的想法','对应原文','第一章']]);
    assert.ok(notes.notes.fetchedAt>0);
    assert.deepEqual(calls.slice().sort(),['/book/bookmarklist','/review/list/mine']);
    calls=[];
    const notesCached=await (await call('a','?notes=b1')).json();
    assert.deepEqual(calls,[]);
    assert.equal(notesCached.notes.bookmarks.length,2);
    await call('a','?notes=b1&fresh=1');
    assert.deepEqual(calls.slice().sort(),['/book/bookmarklist','/review/list/mine']);
    assert.equal((await call('a','?notes=nope')).status,404);
    assert.equal((await call('a','?notes=')).status,400);
    assert.equal(env.sql.prepare('SELECT count(*) n FROM weread_notes').get().n,1);
    mode='offline';
    const notesStale=await (await call('a','?notes=b1&fresh=1')).json();
    assert.equal(notesStale.notes.stale,true);
    assert.equal(notesStale.notes.bookmarks.length,2);
    mode='ok';
    calls=[];
    const refreshed=await (await call('a','',{action:'refresh'})).json();
    assert.equal(refreshed.books.find(b=>b.id==='b1').progress.percent,42);
    mode='offline';
    const stale=await (await call('a','',{action:'refresh'})).json();
    assert.equal(stale.stale,true);
    assert.equal(stale.books.length,3);
    assert.match(stale.error,/暂时无法连接/);
    mode='expired';
    const expired=await (await call('a','',{action:'refresh'})).json();
    assert.equal(expired.authExpired,true);
    assert.equal(expired.stale,true);
    assert.equal(expired.books.length,3);
    mode='ok';
    assert.deepEqual(await (await call('a','',{action:'disconnect'})).json(),{connected:false});
    assert.deepEqual(await (await call('a')).json(),{connected:false});
    assert.equal(env.sql.prepare('SELECT count(*) n FROM weread_accounts').get().n,0);
    assert.equal(env.sql.prepare('SELECT count(*) n FROM weread_notes').get().n,0);
    assert.equal((await call('a','?progress=b1')).status,409);
    assert.equal((await call('a','?notes=b1')).status,409);
  }finally{globalThis.fetch=realFetch;}
});

test('微信读书：10 本书并发读取进度全部保留，刷新书架不丢失',async()=>{
  const env=fixture();
  const realFetch=globalThis.fetch;
  const gateway='https://i.weread.qq.com/api/agent/gateway';
  const books=Array.from({length:10},(_,i)=>({bookId:'b'+i,title:'书'+i,author:'作者',readUpdateTime:1000-i,finishReading:0}));
  let readCount=0,release;
  const gate=new Promise(resolve=>{release=resolve;});
  globalThis.fetch=async(url,init)=>{
    assert.equal(String(url),gateway);
    const payload=JSON.parse(init.body);
    if(payload.api_name==='/shelf/sync')return Response.json({bookCount:10,books,albums:[],mp:{}});
    if(payload.api_name==='/readdata/detail')return Response.json({totalReadTime:600,readDays:2,shareInfo:{finishReadingCount:0}});
    if(payload.api_name==='/book/readinfo'){
      const n=Number(payload.bookId.slice(1));
      readCount++;
      if(readCount===10)release();
      await gate;
      return Response.json({readingProgress:(n+1)*10,readingTime:600+n,readDetail:{totalReadDay:n+1}});
    }
    throw Error('unexpected '+payload.api_name);
  };
  try{
    const call=(user,path='',body)=>worker.fetch(new Request(root+'/api/weread'+path,{
      method:body?'POST':'GET',
      headers:{'oai-authenticated-user-id':user,...(body?{'Content-Type':'application/json'}:{})},
      body:body?JSON.stringify(body):undefined}),env);
    const connected=await (await call('c','',{action:'connect',key:'wrk-concurrent-key-1'})).json();
    assert.equal(connected.books.length,10);
    const results=await Promise.all(Array.from({length:10},(_,i)=>call('c','?progress=b'+i+'&fresh=1')));
    for(const res of results)assert.equal(res.status,200);
    const progresses=await Promise.all(results.map(res=>res.json()));
    assert.deepEqual(progresses.map(r=>r.progress.percent),[10,20,30,40,50,60,70,80,90,100]);
    assert.equal(env.sql.prepare('SELECT count(*) n FROM weread_progress').get().n,10);
    const snapshot=await (await call('c')).json();
    for(let i=0;i<10;i++){
      const book=snapshot.books.find(b=>b.id==='b'+i);
      assert.equal(book.progress.percent,(i+1)*10,book.title);
      assert.equal(book.progress.seconds,600+i);
      assert.equal(book.progress.days,i+1);
    }
    const refreshed=await (await call('c','',{action:'refresh'})).json();
    assert.equal(refreshed.books.filter(b=>b.progress&&b.progress.percent).length,10);
    assert.equal(env.sql.prepare('SELECT count(*) n FROM weread_progress').get().n,10);
  }finally{globalThis.fetch=realFetch;}
});

test('微信读书：更换授权清空旧缓存、旧连接异步结果不回写、失败重连保留原连接',async()=>{
  const env=fixture();
  const realFetch=globalThis.fetch;
  const gateway='https://i.weread.qq.com/api/agent/gateway';
  const keyA='wrk-auth-account-aaaa-1111',keyB='wrk-auth-account-bbbb-2222';
  let keyOf=init=>init.headers.Authorization.replace('Bearer ','');
  let hold=null;
  globalThis.fetch=async(url,init)=>{
    assert.equal(String(url),gateway);
    const payload=JSON.parse(init.body),key=keyOf(init);
    if(key==='wrk-auth-expired-0000')return Response.json({errcode:-2010});
    if(payload.api_name==='/shelf/sync')return Response.json({bookCount:2,books:[
      {bookId:'b1',title:'共同书',readUpdateTime:200,finishReading:0},
      {bookId:'b2',title:'第二本',readUpdateTime:100,finishReading:0}
    ],albums:[],mp:{}});
    if(payload.api_name==='/readdata/detail')return Response.json({totalReadTime:1000,readDays:2,shareInfo:{finishReadingCount:0}});
    if(payload.api_name==='/book/readinfo'){
      if(hold&&hold.bookId===payload.bookId&&hold.key===key){
        hold.started.resolve();
        await hold.gate;
      }
      return Response.json({readingProgress:key===keyA?11:22,readingTime:100,readDetail:{totalReadDay:1}});
    }
    if(payload.api_name==='/book/bookmarklist')return Response.json({updated:[{
      bookmarkId:'m-'+key.slice(-4),bookId:payload.bookId,chapterUid:1,markText:'笔记-'+key.slice(-4),createTime:100
    }],chapters:[{chapterUid:1,title:'第一章'}]});
    if(payload.api_name==='/review/list/mine')return Response.json({reviews:[],hasMore:0});
    throw Error('unexpected '+payload.api_name);
  };
  try{
    const call=(user,path='',body)=>worker.fetch(new Request(root+'/api/weread'+path,{
      method:body?'POST':'GET',
      headers:{'oai-authenticated-user-id':user,...(body?{'Content-Type':'application/json'}:{})},
      body:body?JSON.stringify(body):undefined}),env);
    await call('d','',{action:'connect',key:keyA});
    assert.equal((await (await call('d','?progress=b1&fresh=1')).json()).progress.percent,11);
    const notesA=await (await call('d','?notes=b1')).json();
    assert.equal(notesA.notes.bookmarks[0].text,'笔记-1111');
    assert.equal(env.sql.prepare('SELECT count(*) n FROM weread_progress WHERE account=?').get('d').n,1);

    // 旧连接发起一个慢进度请求，卡在网关；期间切换到新授权。
    let startedResolve,gateResolve;
    const started=new Promise(r=>{startedResolve=r;});
    const gate=new Promise(r=>{gateResolve=r;});
    hold={key:keyA,bookId:'b2',started:{resolve:startedResolve},gate};
    const pending=call('d','?progress=b2&fresh=1');
    await started;
    const switched=await (await call('d','',{action:'connect',key:keyB})).json();
    assert.equal(switched.connected,true);
    assert.equal(env.sql.prepare('SELECT count(*) n FROM weread_notes WHERE account=?').get('d').n,0);
    assert.equal(env.sql.prepare('SELECT count(*) n FROM weread_progress WHERE account=?').get('d').n,0);
    const snapshotB=await (await call('d')).json();
    assert.equal(snapshotB.books.some(b=>b.progress),false);
    assert.equal((await (await call('d','?progress=b1')).json()).progress.percent,22);
    const notesB=await (await call('d','?notes=b1')).json();
    assert.equal(notesB.notes.bookmarks[0].text,'笔记-2222');

    // 放行旧请求：连接已更换，不能把 A 的进度写回 b2。
    hold=null;gateResolve();
    const stale=await pending;
    assert.equal(stale.status,409);
    assert.equal((await stale.json()).error,'connection_changed');
    const after=await (await call('d')).json();
    assert.equal(after.books.find(b=>b.id==='b1').progress.percent,22);
    assert.equal(after.books.find(b=>b.id==='b2').progress,undefined);
    assert.equal(env.sql.prepare('SELECT count(*) n FROM weread_progress WHERE account=? AND book_id=?').get('d','b2').n,0);

    // 失败的新授权不能覆盖原来的有效连接与缓存。
    const failed=await call('d','',{action:'connect',key:'wrk-auth-expired-0000'});
    assert.equal(failed.status,400);
    assert.equal(await openSecret(Buffer.alloc(32,7).toString('base64'),'d',env.sql.prepare('SELECT api_key FROM weread_accounts WHERE account=?').get('d').api_key),keyB);
    assert.equal((await (await call('d','?progress=b1')).json()).progress.percent,22);
    assert.equal((await (await call('d','?notes=b1')).json()).notes.bookmarks[0].text,'笔记-2222');

    // 断开连接后，进行中的旧请求同样不能把缓存写回。
    let started2,gate2;
    const startedP=new Promise(r=>{started2=r;});
    const gateP=new Promise(r=>{gate2=r;});
    hold={key:keyB,bookId:'b1',started:{resolve:started2},gate:gateP};
    const pending2=call('d','?progress=b1&fresh=1');
    await startedP;
    assert.deepEqual(await (await call('d','',{action:'disconnect'})).json(),{connected:false});
    hold=null;gate2();
    assert.equal((await pending2).status,409);
    assert.equal(env.sql.prepare('SELECT count(*) n FROM weread_accounts WHERE account=?').get('d').n,0);
    assert.equal(env.sql.prepare('SELECT count(*) n FROM weread_progress WHERE account=?').get('d').n,0);
    assert.equal(env.sql.prepare('SELECT count(*) n FROM weread_notes WHERE account=?').get('d').n,0);
  }finally{globalThis.fetch=realFetch;}
});

test('微信读书：笔记分页加载、先排序再截断、长文本与上限标记',async()=>{
  const env=fixture();
  const realFetch=globalThis.fetch;
  const gateway='https://i.weread.qq.com/api/agent/gateway';
  const calls=[];
  const longText='长'.repeat(4500);
  const bookmarks=Array.from({length:205},(_,i)=>({
    bookmarkId:'m'+i,bookId:'b1',chapterUid:i%2?10:11,
    markText:i===204?longText:'第'+(i+1)+'条划线',createTime:1000+i
  }));
  const reviewPages=Array.from({length:4},(_,page)=>Array.from({length:60},(_,i)=>({
    review:{
      reviewId:'r'+(page*60+i),content:'想法'+(page*60+i+1),abstract:'原文'+(page*60+i+1),
      chapterUid:10,createTime:5000+page*60+i,star:1
    }
  })));
  globalThis.fetch=async(url,init)=>{
    assert.equal(String(url),gateway);
    const payload=JSON.parse(init.body);calls.push(payload.api_name);
    if(payload.api_name==='/shelf/sync')return Response.json({bookCount:1,books:[
      {bookId:'b1',title:'笔记很多的书',author:'作者',readUpdateTime:100,finishReading:0}
    ],albums:[],mp:{}});
    if(payload.api_name==='/readdata/detail')return Response.json({totalReadTime:600,readDays:1,shareInfo:{finishReadingCount:0}});
    if(payload.api_name==='/book/bookmarklist')return Response.json({
      updated:bookmarks,chapters:[{chapterUid:10,title:'第一章'},{chapterUid:11,title:'第二章'}]
    });
    if(payload.api_name==='/review/list/mine'){
      const page=payload.synckey?Number(payload.synckey):0;
      const hasMore=page<reviewPages.length-1?1:0;
      return Response.json({reviews:reviewPages[page],hasMore,synckey:page+1,totalCount:240});
    }
    throw Error('unexpected '+payload.api_name);
  };
  try{
    const call=(user,path='',body)=>worker.fetch(new Request(root+'/api/weread'+path,{
      method:body?'POST':'GET',
      headers:{'oai-authenticated-user-id':user,...(body?{'Content-Type':'application/json'}:{})},
      body:body?JSON.stringify(body):undefined}),env);
    await call('e','',{action:'connect',key:'wrk-notes-page-key-1'});
    calls.length=0;
    const first=await (await call('e','?notes=b1')).json();
    // 划线：保留最新 200 条并在接口层按时间倒序，首页 20 条；想法：超过 3 页仍继续拉取至上限 200。
    assert.equal(first.notes.bookmarks.length,20);
    assert.equal(first.notes.bookmarks[0].id,'m204');
    assert.equal(first.notes.bookmarks[0].text.length,4000);
    assert.equal(first.notes.bookmarks[0].truncated,true);
    assert.equal(first.notes.bookmarks[0].chapter,'第二章');
    assert.equal(first.notes.bookmarks[19].id,'m185');
    assert.equal(first.notes.counts.bookmarks,205);
    assert.equal(first.notes.counts.bookmarksTruncated,true);
    assert.equal(first.notes.reviews.length,20);
    // 想法按旧到新分 4 页返回共 240 条：必须先拉完、按时间倒序再截断，最新一条是 r239。
    assert.equal(first.notes.reviews[0].id,'r239');
    assert.equal(first.notes.reviews[19].id,'r220');
    assert.equal(first.notes.counts.reviews,240);
    assert.equal(first.notes.counts.reviewsAtLeast,240);
    assert.equal(first.notes.counts.reviewsTotalKnown,true);
    assert.equal(first.notes.counts.reviewsTruncated,true);
    assert.equal(first.notes.hasMore,true);
    assert.deepEqual(first.notes.loaded,{bookmarks:200,reviews:200});
    assert.deepEqual(first.notes.chapters,['第二章','第一章']);
    assert.equal(calls.filter(n=>n==='/review/list/mine').length,4);
    assert.equal(calls.filter(n=>n==='/book/bookmarklist').length,1);
    calls.length=0;
    const second=await (await call('e','?notes=b1&offset=20&limit=20')).json();
    assert.equal(second.notes.bookmarks[0].id,'m184');
    assert.equal(second.notes.offset,20);
    assert.equal(second.notes.reviews[0].id,'r219');
    assert.equal(calls.length,0);
    const last=await (await call('e','?notes=b1&offset=200&limit=20')).json();
    assert.equal(last.notes.bookmarks.length,0);
    assert.equal(last.notes.reviews.length,0);
    assert.equal(last.notes.hasMore,false);
    assert.equal(env.sql.prepare('SELECT count(*) n FROM weread_notes').get().n,1);
    assert.ok(env.sql.prepare('SELECT count(*) n FROM weread_note_chunks').get().n>=2);
    // 搜索/章节筛选在完整缓存（200 条/类）上执行，而不是只过滤已加载的前 20 条。
    calls.length=0;
    const qMark=await (await call('e','?notes=b1&q='+encodeURIComponent('第6条'))).json();
    assert.deepEqual(qMark.notes.bookmarks.map(m=>m.id),['m5']);
    assert.deepEqual(qMark.notes.filtered,{bookmarks:1,reviews:0,q:'第6条',chapter:''});
    assert.equal(qMark.notes.reviews.length,0);
    const qReview=await (await call('e','?notes=b1&q='+encodeURIComponent('想法240'))).json();
    assert.deepEqual(qReview.notes.reviews.map(r=>r.id),['r239']);
    assert.equal(qReview.notes.filtered.reviews,1);
    assert.equal(qReview.notes.bookmarks.length,0);
    const ch=await (await call('e','?notes=b1&chapter='+encodeURIComponent('第二章'))).json();
    assert.equal(ch.notes.bookmarks.length,20);
    assert.ok(ch.notes.bookmarks.every(m=>m.chapter==='第二章'));
    assert.equal(ch.notes.filtered.bookmarks,100);
    assert.equal(ch.notes.filtered.reviews,0);
    assert.equal(ch.notes.reviews.length,0);
    assert.equal(calls.length,0);
  }finally{globalThis.fetch=realFetch;}
});

test('微信读书：同授权断开重连后，旧连接的进度、笔记与书架刷新均不能回写',async()=>{
  const env=fixture();
  const realFetch=globalThis.fetch;
  const gateway='https://i.weread.qq.com/api/agent/gateway';
  const key='wrk-same-key-reconnect-1234';
  const state={progress:12,mark:'旧笔记',shelf:'旧书架',shelfTime:100,statsTime:1};
  let hold=null;
  async function waitHold(kind,captured){
    if(hold&&hold.kind===kind&&!hold.used){
      hold.used=true;
      const snapshot={...captured};
      hold.resolveStarted(snapshot);
      await hold.gate;
      return snapshot;
    }
    return {...captured};
  }
  globalThis.fetch=async(url,init)=>{
    assert.equal(String(url),gateway);
    const payload=JSON.parse(init.body);
    if(payload.api_name==='/shelf/sync'){
      const snap=await waitHold('shelf',{title:state.shelf,time:state.shelfTime});
      return Response.json({bookCount:1,books:[
        {bookId:'b1',title:snap.title,author:'作者',readUpdateTime:snap.time,finishReading:0}
      ],albums:[],mp:{}});
    }
    if(payload.api_name==='/readdata/detail')
      return Response.json({totalReadTime:state.statsTime,readDays:1,shareInfo:{finishReadingCount:0}});
    if(payload.api_name==='/book/readinfo'){
      const snap=await waitHold('progress',{percent:state.progress});
      return Response.json({readingProgress:snap.percent,readingTime:100,readDetail:{totalReadDay:1}});
    }
    if(payload.api_name==='/book/bookmarklist'){
      const snap=await waitHold('notes',{text:state.mark});
      return Response.json({updated:[{
        bookmarkId:'m1',bookId:'b1',chapterUid:1,markText:snap.text,createTime:100
      }],chapters:[{chapterUid:1,title:'第一章'}]});
    }
    if(payload.api_name==='/review/list/mine')return Response.json({reviews:[],hasMore:0,totalCount:0});
    throw Error('unexpected '+payload.api_name);
  };
  const call=(path='',body)=>worker.fetch(new Request(root+'/api/weread'+path,{
    method:body?'POST':'GET',
    headers:{'oai-authenticated-user-id':'r',...(body?{'Content-Type':'application/json'}:{})},
    body:body?JSON.stringify(body):undefined}),env);
  function startHold(kind){
    let resolveStarted,resolveGate;
    const started=new Promise(r=>{resolveStarted=r;});
    const gate=new Promise(r=>{resolveGate=r;});
    hold={kind,used:false,resolveStarted,gate};
    return {started,release(){hold=null;resolveGate();}};
  }
  try{
    // 1) 进度：旧连接慢请求返回 12%，新连接已写入 89%
    assert.equal((await call('',{action:'connect',key})).status,200);
    const hp=startHold('progress');
    const oldProgress=call('?progress=b1&fresh=1');
    assert.equal((await hp.started).percent,12);
    assert.equal((await call('',{action:'disconnect'})).status,200);
    assert.equal((await call('',{action:'connect',key})).status,200);
    state.progress=89;
    assert.equal((await (await call('?progress=b1&fresh=1')).json()).progress.percent,89);
    hp.release();
    const staleProgress=await oldProgress;
    assert.equal(staleProgress.status,409);
    assert.equal((await staleProgress.json()).error,'connection_changed');
    assert.equal(JSON.parse(env.sql.prepare('SELECT payload FROM weread_progress WHERE account=?').get('r').payload).percent,89);

    // 2) 笔记：旧连接慢请求返回旧笔记，新连接缓存新笔记
    state.mark='旧笔记';
    const hn=startHold('notes');
    const oldNotes=call('?notes=b1&fresh=1');
    assert.equal((await hn.started).text,'旧笔记');
    await call('',{action:'disconnect'});
    await call('',{action:'connect',key});
    state.mark='新笔记';
    assert.equal((await (await call('?notes=b1&fresh=1')).json()).notes.bookmarks[0].text,'新笔记');
    hn.release();
    const staleNotes=await oldNotes;
    assert.equal(staleNotes.status,409);
    assert.equal((await staleNotes.json()).error,'connection_changed');
    assert.equal((await (await call('?notes=b1')).json()).notes.bookmarks[0].text,'新笔记');
    const chunks=env.sql.prepare('SELECT payload FROM weread_note_chunks WHERE account=?').all('r').map(x=>x.payload).join('');
    assert.ok(chunks.includes('新笔记')&&!chunks.includes('旧笔记'));

    // 3) 书架刷新：旧连接慢刷新返回旧书架，新连接已切到新书架
    state.shelf='旧书架';state.shelfTime=100;state.statsTime=1;
    const hs=startHold('shelf');
    const oldRefresh=call('',{action:'refresh'});
    assert.equal((await hs.started).title,'旧书架');
    await call('',{action:'disconnect'});
    state.shelf='新书架';state.shelfTime=200;state.statsTime=2;
    await call('',{action:'connect',key});
    hs.release();
    const staleRefresh=await oldRefresh;
    assert.equal(staleRefresh.status,409);
    const snap=await (await call('')).json();
    assert.equal(snap.books[0].title,'新书架');
    assert.equal(snap.books[0].last,200);
    assert.equal(snap.stats.month.seconds,2);
  }finally{globalThis.fetch=realFetch;}
});

test('微信读书：想法总数无法确定时返回至少数量，不把缓存上限当作真实总数',async()=>{
  const env=fixture();
  const realFetch=globalThis.fetch;
  const gateway='https://i.weread.qq.com/api/agent/gateway';
  const reviewPages=Array.from({length:20},(_,page)=>Array.from({length:60},(_,i)=>({
    review:{reviewId:'page'+page+'-'+i,content:'想法'+page+'-'+i,abstract:'',createTime:page*100+i,star:1}
  })));
  globalThis.fetch=async(url,init)=>{
    assert.equal(String(url),gateway);
    const payload=JSON.parse(init.body);
    if(payload.api_name==='/shelf/sync')return Response.json({bookCount:1,books:[
      {bookId:'b1',title:'想法很多的书',readUpdateTime:100,finishReading:0}
    ],albums:[],mp:{}});
    if(payload.api_name==='/readdata/detail')return Response.json({totalReadTime:60,readDays:1,shareInfo:{finishReadingCount:0}});
    if(payload.api_name==='/book/bookmarklist')return Response.json({updated:[],chapters:[]});
    if(payload.api_name==='/review/list/mine'){
      const page=payload.synckey?Number(payload.synckey):0;
      // 20 页后仍有下一页，但接口不返回 totalCount：真实总数未知。
      return Response.json({reviews:reviewPages[page]||[],hasMore:1,synckey:page+1});
    }
    throw Error('unexpected '+payload.api_name);
  };
  try{
    const call=(path='',body)=>worker.fetch(new Request(root+'/api/weread'+path,{
      method:body?'POST':'GET',
      headers:{'oai-authenticated-user-id':'u',...(body?{'Content-Type':'application/json'}:{})},
      body:body?JSON.stringify(body):undefined}),env);
    await call('',{action:'connect',key:'wrk-unknown-total-key'});
    const res=await (await call('?notes=b1')).json();
    assert.equal(res.notes.reviews.length,20);
    assert.equal(res.notes.reviews[0].id,'page19-59');
    assert.equal(res.notes.counts.reviews,null);
    assert.equal(res.notes.counts.reviewsAtLeast,1200);
    assert.equal(res.notes.counts.reviewsTotalKnown,false);
    assert.equal(res.notes.counts.reviewsTruncated,true);
    assert.deepEqual(res.notes.loaded,{bookmarks:0,reviews:200});
  }finally{globalThis.fetch=realFetch;}
});

test('微信读书：超大中文/Emoji 笔记按 UTF-8 字节分块缓存，不触发 D1 单行上限',async()=>{
  const env=fixture();
  const realFetch=globalThis.fetch;
  const gateway='https://i.weread.qq.com/api/agent/gateway';
  const markText='汉'.repeat(3990)+'😀😀😀😀😀';
  const reviewText='😀'.repeat(1990)+'想'.repeat(20);
  const bookmarks=Array.from({length:200},(_,i)=>({
    bookmarkId:'bm'+i,bookId:'b1',chapterUid:i%2?10:11,markText,createTime:1000+i
  }));
  const reviews=Array.from({length:200},(_,i)=>({review:{
    reviewId:'rv'+i,content:reviewText,abstract:'摘要😀'+i,chapterUid:10,createTime:2000+i,star:1
  }}));
  const calls=[];
  globalThis.fetch=async(url,init)=>{
    assert.equal(String(url),gateway);
    const payload=JSON.parse(init.body);calls.push(payload.api_name);
    if(payload.api_name==='/shelf/sync')return Response.json({bookCount:1,books:[
      {bookId:'b1',title:'长笔记的书',readUpdateTime:100,finishReading:0}
    ],albums:[],mp:{}});
    if(payload.api_name==='/readdata/detail')return Response.json({totalReadTime:60,readDays:1,shareInfo:{finishReadingCount:0}});
    if(payload.api_name==='/book/bookmarklist')return Response.json({
      updated:bookmarks,chapters:[{chapterUid:10,title:'第一章'},{chapterUid:11,title:'第二章'}]
    });
    if(payload.api_name==='/review/list/mine')return Response.json({reviews,hasMore:0,totalCount:200});
    throw Error('unexpected '+payload.api_name);
  };
  try{
    // 夹具本身会拒绝超过 2,000,000 字节的单值/单行写入。
    assert.throws(()=>env.DB.prepare('INSERT INTO weread_notes(account,book_id,auth,conn_id,fetched_at,payload) VALUES(?,?,?,?,?,?)')
      .bind('x','b','a','c',1,'汉'.repeat(700000)).run(),err=>err.code==='D1_ROW_TOO_LARGE');
    const call=(path='',body)=>worker.fetch(new Request(root+'/api/weread'+path,{
      method:body?'POST':'GET',
      headers:{'oai-authenticated-user-id':'big',...(body?{'Content-Type':'application/json'}:{})},
      body:body?JSON.stringify(body):undefined}),env);
    await call('',{action:'connect',key:'wrk-huge-notes-key'});
    calls.length=0;
    const first=await (await call('?notes=b1')).json();
    assert.equal(first.notes.bookmarks.length,20);
    assert.equal(first.notes.reviews.length,20);
    assert.equal(first.notes.bookmarks[0].id,'bm199');
    assert.equal(first.notes.bookmarks[0].text,markText);
    assert.equal(first.notes.reviews[0].id,'rv199');
    assert.equal(first.notes.reviews[0].content,reviewText);
    assert.equal(first.notes.reviews[0].abstract,'摘要😀199');
    assert.deepEqual(first.notes.counts,{
      bookmarks:200,bookmarksAtLeast:200,bookmarksFetched:200,bookmarksCached:200,bookmarksTotalKnown:true,bookmarksTruncated:false,
      reviews:200,reviewsAtLeast:200,reviewsFetched:200,reviewsCached:200,reviewsTotalKnown:true,reviewsTruncated:false,pages:1
    });
    assert.equal(calls.filter(n=>n==='/book/bookmarklist').length,1);
    assert.equal(calls.filter(n=>n==='/review/list/mine').length,1);
    const chunks=env.sql.prepare('SELECT kind,payload FROM weread_note_chunks WHERE account=?').all('big');
    assert.ok(chunks.length>=2);
    const totalBytes=chunks.reduce((n,c)=>n+Buffer.byteLength(c.payload,'utf8'),0);
    assert.ok(totalBytes>2_000_000);
    for(const c of chunks)assert.ok(Buffer.byteLength(c.payload,'utf8')<2_000_000);
    const meta=env.sql.prepare('SELECT payload FROM weread_notes WHERE account=?').get('big').payload;
    assert.ok(Buffer.byteLength(meta,'utf8')<2000);
    assert.ok(!meta.includes('汉')&&!meta.includes('😀'));
    calls.length=0;
    const page=await (await call('?notes=b1&offset=180&limit=20')).json();
    assert.equal(page.notes.bookmarks.length,20);
    assert.equal(page.notes.reviews.length,20);
    assert.equal(page.notes.hasMore,false);
    assert.equal(page.notes.bookmarks[19].text,markText);
    assert.equal(calls.length,0);
  }finally{globalThis.fetch=realFetch;}
});

test('微信读书：同一连接内迟到的旧进度请求不能覆盖新进度',async()=>{
  const env=fixture();
  const realFetch=globalThis.fetch;
  const gateway='https://i.weread.qq.com/api/agent/gateway';
  const progress={b1:12,b2:50};
  let hold=null;
  globalThis.fetch=async(url,init)=>{
    assert.equal(String(url),gateway);
    const payload=JSON.parse(init.body);
    if(payload.api_name==='/shelf/sync')return Response.json({bookCount:2,books:[
      {bookId:'b1',title:'进度书一',readUpdateTime:200,finishReading:0},
      {bookId:'b2',title:'进度书二',readUpdateTime:100,finishReading:0}
    ],albums:[],mp:{}});
    if(payload.api_name==='/readdata/detail')return Response.json({totalReadTime:600,readDays:1,shareInfo:{finishReadingCount:0}});
    if(payload.api_name==='/book/readinfo'){
      const snap={percent:progress[payload.bookId]};
      if(hold&&hold.bookId===payload.bookId&&!hold.used){
        hold.used=true;
        hold.startedResolve();
        await hold.gate;
      }
      return Response.json({readingProgress:snap.percent,readingTime:100,readDetail:{totalReadDay:1}});
    }
    throw Error('unexpected '+payload.api_name);
  };
  try{
    const call=(path='',body)=>worker.fetch(new Request(root+'/api/weread'+path,{
      method:body?'POST':'GET',
      headers:{'oai-authenticated-user-id':'p',...(body?{'Content-Type':'application/json'}:{})},
      body:body?JSON.stringify(body):undefined}),env);
    await call('',{action:'connect',key:'wrk-progress-race-key'});
    let startedResolve,gateResolve;
    const started=new Promise(r=>{startedResolve=r;});
    const gate=new Promise(r=>{gateResolve=r;});
    hold={bookId:'b1',used:false,startedResolve,gate};
    const oldRequest=call('?progress=b1&fresh=1');
    await started;
    // 同一连接内：另一本书独立计数，不受 b1 的旧请求影响。
    assert.equal((await (await call('?progress=b2&fresh=1')).json()).progress.percent,50);
    progress.b1=89;
    const fresh=await (await call('?progress=b1&fresh=1')).json();
    assert.equal(fresh.progress.percent,89);
    hold=null;gateResolve();
    const stale=await oldRequest;
    assert.equal(stale.status,409);
    assert.equal((await stale.json()).error,'request_superseded');
    const row=env.sql.prepare('SELECT conn_id,payload FROM weread_progress WHERE account=? AND book_id=?').get('p','b1');
    assert.equal(JSON.parse(row.payload).percent,89);
    assert.equal(JSON.parse(env.sql.prepare('SELECT payload FROM weread_progress WHERE account=? AND book_id=?').get('p','b2').payload).percent,50);
  }finally{globalThis.fetch=realFetch;}
});

test('微信读书：同一连接内迟到的旧笔记请求不能删除或覆盖新笔记',async()=>{
  const env=fixture();
  const realFetch=globalThis.fetch;
  const gateway='https://i.weread.qq.com/api/agent/gateway';
  let text='旧笔记';
  let hold=null;
  globalThis.fetch=async(url,init)=>{
    assert.equal(String(url),gateway);
    const payload=JSON.parse(init.body);
    if(payload.api_name==='/shelf/sync')return Response.json({bookCount:1,books:[
      {bookId:'b1',title:'笔记书',readUpdateTime:200,finishReading:0}
    ],albums:[],mp:{}});
    if(payload.api_name==='/readdata/detail')return Response.json({totalReadTime:600,readDays:1,shareInfo:{finishReadingCount:0}});
    if(payload.api_name==='/book/bookmarklist'){
      const snap=text;
      if(hold&&!hold.used){
        hold.used=true;
        hold.startedResolve();
        await hold.gate;
      }
      return Response.json({updated:[{
        bookmarkId:'m1',bookId:'b1',chapterUid:1,markText:snap,createTime:100
      }],chapters:[{chapterUid:1,title:'第一章'}]});
    }
    if(payload.api_name==='/review/list/mine')return Response.json({reviews:[],hasMore:0,totalCount:0});
    throw Error('unexpected '+payload.api_name);
  };
  try{
    const call=(path='',body)=>worker.fetch(new Request(root+'/api/weread'+path,{
      method:body?'POST':'GET',
      headers:{'oai-authenticated-user-id':'n',...(body?{'Content-Type':'application/json'}:{})},
      body:body?JSON.stringify(body):undefined}),env);
    await call('',{action:'connect',key:'wrk-notes-race-key'});
    let startedResolve,gateResolve;
    const started=new Promise(r=>{startedResolve=r;});
    const gate=new Promise(r=>{gateResolve=r;});
    hold={used:false,startedResolve,gate};
    const oldRequest=call('?notes=b1&fresh=1');
    await started;
    text='新笔记';
    const fresh=await (await call('?notes=b1&fresh=1')).json();
    assert.equal(fresh.notes.bookmarks[0].text,'新笔记');
    hold=null;gateResolve();
    const stale=await oldRequest;
    assert.equal(stale.status,409);
    assert.equal((await stale.json()).error,'request_superseded');
    const chunks=env.sql.prepare('SELECT payload FROM weread_note_chunks WHERE account=? AND book_id=?').all('n','b1').map(r=>r.payload).join('');
    assert.ok(chunks.includes('新笔记')&&!chunks.includes('旧笔记'));
    assert.equal((await (await call('?notes=b1')).json()).notes.bookmarks[0].text,'新笔记');
  }finally{globalThis.fetch=realFetch;}
});

test('微信读书：同一连接内迟到的旧书架刷新不能覆盖新书架与统计',async()=>{
  const env=fixture();
  const realFetch=globalThis.fetch;
  const gateway='https://i.weread.qq.com/api/agent/gateway';
  const state={title:'旧书架',time:100,statsTime:1};
  let hold=null;
  globalThis.fetch=async(url,init)=>{
    assert.equal(String(url),gateway);
    const payload=JSON.parse(init.body);
    if(payload.api_name==='/shelf/sync'){
      const snap={...state};
      if(hold&&!hold.used){
        hold.used=true;
        hold.startedResolve();
        await hold.gate;
      }
      return Response.json({bookCount:1,books:[
        {bookId:'b1',title:snap.title,author:'作者',readUpdateTime:snap.time,finishReading:0}
      ],albums:[],mp:{}});
    }
    if(payload.api_name==='/readdata/detail')return Response.json({totalReadTime:state.statsTime,readDays:1,shareInfo:{finishReadingCount:0}});
    throw Error('unexpected '+payload.api_name);
  };
  try{
    const call=(path='',body)=>worker.fetch(new Request(root+'/api/weread'+path,{
      method:body?'POST':'GET',
      headers:{'oai-authenticated-user-id':'s',...(body?{'Content-Type':'application/json'}:{})},
      body:body?JSON.stringify(body):undefined}),env);
    await call('',{action:'connect',key:'wrk-shelf-race-key'});
    let startedResolve,gateResolve;
    const started=new Promise(r=>{startedResolve=r;});
    const gate=new Promise(r=>{gateResolve=r;});
    hold={used:false,startedResolve,gate};
    const oldRequest=call('',{action:'refresh'});
    await started;
    state.title='新书架';state.time=200;state.statsTime=2;
    const fresh=await (await call('',{action:'refresh'})).json();
    assert.equal(fresh.books[0].title,'新书架');
    assert.equal(fresh.books[0].last,200);
    assert.equal(fresh.month.seconds,2);
    hold=null;gateResolve();
    const stale=await oldRequest;
    assert.equal(stale.status,409);
    assert.equal((await stale.json()).error,'request_superseded');
    const row=env.sql.prepare('SELECT payload FROM weread_accounts WHERE account=?').get('s');
    const saved=JSON.parse(row.payload);
    assert.equal(saved.books[0].title,'新书架');
    assert.equal(saved.books[0].last,200);
    assert.equal(saved.stats.month.seconds,2);
  }finally{globalThis.fetch=realFetch;}
});

test('微信读书：跨页重复与页内重复按 ID 去重，统计真实/获取/缓存数量',async()=>{
  const env=fixture();
  const realFetch=globalThis.fetch;
  const gateway='https://i.weread.qq.com/api/agent/gateway';
  const page0=[...Array.from({length:60},(_,i)=>({
    review:{reviewId:'r'+i,content:'想法'+(i+1),abstract:'原文'+(i+1),chapterName:'第一章',createTime:100+i,star:1}
  })),{review:{reviewId:'r30',content:'想法31',abstract:'原文31',chapterName:'第一章',createTime:130,star:1}}];
  const page1=Array.from({length:60},(_,i)=>{
    const n=59+i;
    return {review:{reviewId:'r'+n,content:'想法'+(n+1),abstract:'原文'+(n+1),chapterName:'第一章',createTime:100+n,star:1}};
  });
  globalThis.fetch=async(url,init)=>{
    assert.equal(String(url),gateway);
    const payload=JSON.parse(init.body);
    if(payload.api_name==='/shelf/sync')return Response.json({bookCount:1,books:[
      {bookId:'b1',title:'去重书',readUpdateTime:100,finishReading:0}
    ],albums:[],mp:{}});
    if(payload.api_name==='/readdata/detail')return Response.json({totalReadTime:60,readDays:1,shareInfo:{finishReadingCount:0}});
    if(payload.api_name==='/book/bookmarklist')return Response.json({updated:[
      {bookmarkId:'m1',bookId:'b1',chapterUid:1,markText:'划线一',createTime:10},
      {bookmarkId:'m2',bookId:'b1',chapterUid:1,markText:'划线二',createTime:20}
    ],chapters:[{chapterUid:1,title:'第一章'}]});
    if(payload.api_name==='/review/list/mine'){
      const page=payload.synckey?Number(payload.synckey):0;
      return Response.json({
        reviews:page===0?page0:page1,
        hasMore:page===0?1:0,
        synckey:1,
        totalCount:120
      });
    }
    throw Error('unexpected '+payload.api_name);
  };
  try{
    const call=(path='',body)=>worker.fetch(new Request(root+'/api/weread'+path,{
      method:body?'POST':'GET',
      headers:{'oai-authenticated-user-id':'d1',...(body?{'Content-Type':'application/json'}:{})},
      body:body?JSON.stringify(body):undefined}),env);
    await call('',{action:'connect',key:'wrk-dedup-pages-key'});
    const first=await (await call('?notes=b1')).json();
    assert.deepEqual(first.notes.counts,{
      bookmarks:2,bookmarksAtLeast:2,bookmarksFetched:2,bookmarksCached:2,bookmarksTotalKnown:true,bookmarksTruncated:false,
      reviews:119,reviewsAtLeast:119,reviewsFetched:121,reviewsCached:119,reviewsTotalKnown:true,reviewsTruncated:false,pages:2
    });
    assert.deepEqual(first.notes.loaded,{bookmarks:2,reviews:119});
    const collected=[];
    for(const offset of [0,50,100]){
      const page=await (await call('?notes=b1&offset='+offset+'&limit=50')).json();
      collected.push(...page.notes.reviews);
    }
    assert.equal(collected.length,119);
    assert.equal(new Set(collected.map(r=>r.id)).size,119);
    assert.equal(collected.filter(r=>r.id==='r59').length,1);
    assert.equal(collected.filter(r=>r.id==='r30').length,1);
    assert.equal(collected[0].id,'r118');
  }finally{globalThis.fetch=realFetch;}
});

test('微信读书：页内重复按 ID 保留，缺少有效 ID 的独立笔记不被误删',async()=>{
  const env=fixture();
  const realFetch=globalThis.fetch;
  const gateway='https://i.weread.qq.com/api/agent/gateway';
  globalThis.fetch=async(url,init)=>{
    assert.equal(String(url),gateway);
    const payload=JSON.parse(init.body);
    if(payload.api_name==='/shelf/sync')return Response.json({bookCount:1,books:[
      {bookId:'b1',title:'缺少ID的书',readUpdateTime:100,finishReading:0}
    ],albums:[],mp:{}});
    if(payload.api_name==='/readdata/detail')return Response.json({totalReadTime:60,readDays:1,shareInfo:{finishReadingCount:0}});
    if(payload.api_name==='/book/bookmarklist')return Response.json({updated:[
      {bookmarkId:'m1',bookId:'b1',chapterUid:1,markText:'重复旧内容',createTime:10},
      {bookmarkId:'m1',bookId:'b1',chapterUid:1,markText:'重复新内容',createTime:30},
      {bookmarkId:'m2',bookId:'b1',chapterUid:1,markText:'正常划线',createTime:20},
      {bookId:'b1',chapterUid:1,markText:'缺ID甲',createTime:40},
      {bookId:'b1',chapterUid:1,markText:'缺ID乙',createTime:50},
      {bookmarkId:'   ',bookId:'b1',chapterUid:1,markText:'空白ID丙',createTime:60},
      {bookmarkId:null,bookId:'b1',chapterUid:1,markText:'空值ID丁',createTime:70}
    ],chapters:[{chapterUid:1,title:'第一章'}]});
    if(payload.api_name==='/review/list/mine')return Response.json({reviews:[],hasMore:0,totalCount:0});
    throw Error('unexpected '+payload.api_name);
  };
  try{
    const call=(path='',body)=>worker.fetch(new Request(root+'/api/weread'+path,{
      method:body?'POST':'GET',
      headers:{'oai-authenticated-user-id':'d2',...(body?{'Content-Type':'application/json'}:{})},
      body:body?JSON.stringify(body):undefined}),env);
    await call('',{action:'connect',key:'wrk-dedup-missing-key'});
    const res=await (await call('?notes=b1')).json();
    assert.equal(res.notes.bookmarks.length,6);
    assert.deepEqual(res.notes.bookmarks.map(m=>m.text),['空值ID丁','空白ID丙','缺ID乙','缺ID甲','重复新内容','正常划线']);
    assert.equal(res.notes.counts.bookmarks,6);
    assert.equal(res.notes.counts.bookmarksFetched,7);
    assert.equal(res.notes.counts.bookmarksCached,6);
    assert.equal(res.notes.counts.reviews,0);
    assert.equal(res.notes.counts.reviewsFetched,0);
    assert.equal(res.notes.counts.reviewsCached,0);
    assert.deepEqual(res.notes.loaded,{bookmarks:6,reviews:0});
  }finally{globalThis.fetch=realFetch;}
});

test('微信读书：缓存写入失败仍返回本次笔记并提示，旧缓存保留且版本校验不被绕过',async()=>{
  const env=fixture();
  const realFetch=globalThis.fetch;
  const gateway='https://i.weread.qq.com/api/agent/gateway';
  let text='旧缓存';
  let hold=null;
  globalThis.fetch=async(url,init)=>{
    assert.equal(String(url),gateway);
    const payload=JSON.parse(init.body);
    if(payload.api_name==='/shelf/sync')return Response.json({bookCount:1,books:[
      {bookId:'b1',title:'缓存失败的书',readUpdateTime:100,finishReading:0}
    ],albums:[],mp:{}});
    if(payload.api_name==='/readdata/detail')return Response.json({totalReadTime:60,readDays:1,shareInfo:{finishReadingCount:0}});
    if(payload.api_name==='/book/bookmarklist'){
      const snap=text;
      if(hold&&!hold.used){
        hold.used=true;
        hold.startedResolve();
        await hold.gate;
      }
      return Response.json({updated:[{
        bookmarkId:'m1',bookId:'b1',chapterUid:1,markText:snap,createTime:100
      }],chapters:[{chapterUid:1,title:'第一章'}]});
    }
    if(payload.api_name==='/review/list/mine')return Response.json({reviews:[],hasMore:0,totalCount:0});
    throw Error('unexpected '+payload.api_name);
  };
  try{
    const call=(path='',body)=>worker.fetch(new Request(root+'/api/weread'+path,{
      method:body?'POST':'GET',
      headers:{'oai-authenticated-user-id':'f',...(body?{'Content-Type':'application/json'}:{})},
      body:body?JSON.stringify(body):undefined}),env);
    const key='wrk-cache-fail-key';
    await call('',{action:'connect',key});
    assert.equal((await (await call('?notes=b1&fresh=1')).json()).notes.bookmarks[0].text,'旧缓存');
    const realDB=env.DB;
    let fail=false;
    env.DB={prepare:q=>realDB.prepare(q),batch:items=>{
      if(fail){const error=new Error('simulated D1 batch failure');error.code='D1_WRITE_FAILED';throw error;}
      return realDB.batch(items);
    }};
    const startHold=()=>{
      let startedResolve,gateResolve;
      const started=new Promise(r=>{startedResolve=r;});
      const gate=new Promise(r=>{gateResolve=r;});
      hold={used:false,startedResolve,gate};
      return {started,release(){hold=null;gateResolve();}};
    };
    // 官方接口成功、缓存事务失败：返回本次结果并提示，原缓存不受影响。
    text='新结果';
    fail=true;
    const degradedRes=await call('?notes=b1&fresh=1');
    assert.equal(degradedRes.status,200);
    const degraded=await degradedRes.json();
    assert.equal(degraded.notes.bookmarks[0].text,'新结果');
    assert.match(degraded.notes.cacheWarning,/缓存保存失败/);
    assert.equal(degraded.notes.hasMore,false);
    assert.equal(degraded.notes.stale,undefined);
    const chunksBefore=env.sql.prepare('SELECT payload FROM weread_note_chunks WHERE account=? AND book_id=?').all('f','b1').map(r=>r.payload).join('');
    assert.ok(chunksBefore.includes('旧缓存')&&!chunksBefore.includes('新结果'));
    fail=false;
    assert.equal((await (await call('?notes=b1')).json()).notes.bookmarks[0].text,'旧缓存');

    // 缓存失败时仍校验请求版本：迟到的旧请求被取代时拒绝，而不是降级返回。
    text='迟到旧结果';
    const h1=startHold();
    const oldRequest=call('?notes=b1&fresh=1');
    await h1.started;
    text='已写入新结果';
    assert.equal((await (await call('?notes=b1&fresh=1')).json()).notes.bookmarks[0].text,'已写入新结果');
    fail=true;
    h1.release();
    const superseded=await oldRequest;
    assert.equal(superseded.status,409);
    assert.equal((await superseded.json()).error,'request_superseded');
    fail=false;
    const chunksAfter=env.sql.prepare('SELECT payload FROM weread_note_chunks WHERE account=? AND book_id=?').all('f','b1').map(r=>r.payload).join('');
    assert.ok(chunksAfter.includes('已写入新结果')&&!chunksAfter.includes('迟到旧结果'));

    // 缓存失败时仍校验连接版本：断开重连后旧请求必须拒绝。
    text='连接变化后的旧结果';
    const h2=startHold();
    const oldConnRequest=call('?notes=b1&fresh=1');
    await h2.started;
    await call('',{action:'disconnect'});
    await call('',{action:'connect',key});
    fail=true;
    h2.release();
    const changed=await oldConnRequest;
    assert.equal(changed.status,409);
    assert.equal((await changed.json()).error,'connection_changed');
    fail=false;
    assert.equal(env.sql.prepare('SELECT count(*) n FROM weread_note_chunks WHERE account=?').get('f').n,0);
  }finally{globalThis.fetch=realFetch;}
});

test('微信读书：笔记快照标识在同一缓存分页中稳定，跨设备刷新后变化',async()=>{
  const env=fixture();
  const realFetch=globalThis.fetch;
  const gateway='https://i.weread.qq.com/api/agent/gateway';
  let reviews=Array.from({length:25},(_,i)=>({
    review:{reviewId:'r'+i,content:'想法'+(i+1),abstract:'原文'+(i+1),chapterName:'第一章',createTime:100+i,star:1}
  }));
  globalThis.fetch=async(url,init)=>{
    assert.equal(String(url),gateway);
    const payload=JSON.parse(init.body);
    if(payload.api_name==='/shelf/sync')return Response.json({bookCount:1,books:[
      {bookId:'b1',title:'快照书',readUpdateTime:100,finishReading:0}
    ],albums:[],mp:{}});
    if(payload.api_name==='/readdata/detail')return Response.json({totalReadTime:60,readDays:1,shareInfo:{finishReadingCount:0}});
    if(payload.api_name==='/book/bookmarklist')return Response.json({updated:[],chapters:[]});
    if(payload.api_name==='/review/list/mine')return Response.json({reviews,hasMore:0,totalCount:reviews.length});
    throw Error('unexpected '+payload.api_name);
  };
  try{
    const call=(path='',body)=>worker.fetch(new Request(root+'/api/weread'+path,{
      method:body?'POST':'GET',
      headers:{'oai-authenticated-user-id':'snap',...(body?{'Content-Type':'application/json'}:{})},
      body:body?JSON.stringify(body):undefined}),env);
    await call('',{action:'connect',key:'wrk-snapshot-key-1'});
    const first=await (await call('?notes=b1')).json();
    assert.ok(typeof first.notes.snapshot==='string'&&first.notes.snapshot.length>0);
    assert.equal(first.notes.reviews.length,20);
    assert.equal(first.notes.reviews[0].id,'r24');
    const second=await (await call('?notes=b1&offset=20&limit=20')).json();
    assert.equal(second.notes.snapshot,first.notes.snapshot);
    assert.deepEqual(second.notes.reviews.map(r=>r.id),['r4','r3','r2','r1','r0']);
    reviews=[{review:{reviewId:'r25',content:'新增想法',abstract:'新原文',chapterName:'第一章',createTime:200,star:1}},...reviews];
    const refreshed=await (await call('?notes=b1&fresh=1')).json();
    assert.notEqual(refreshed.notes.snapshot,first.notes.snapshot);
    assert.deepEqual(refreshed.notes.reviews.map(r=>r.id).slice(0,2),['r25','r24']);
    assert.equal(refreshed.notes.counts.reviews,26);
    const refreshedSecond=await (await call('?notes=b1&offset=20&limit=20')).json();
    assert.equal(refreshedSecond.notes.snapshot,refreshed.notes.snapshot);
    assert.equal(refreshedSecond.notes.reviews.length,6);
    const combined=[...refreshed.notes.reviews,...refreshedSecond.notes.reviews];
    assert.equal(combined.length,26);
    assert.equal(new Set(combined.map(r=>r.id)).size,26);
  }finally{globalThis.fetch=realFetch;}
});
