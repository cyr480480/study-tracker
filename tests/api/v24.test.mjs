import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {fixture} from '../db.mjs';
import {client,baseState} from '../v182-helpers.mjs';

test('健康探针校验身份、数据库可达与故障响应',async()=>{
  const api=client(fixture());
  assert.equal((await api.call('','/api/healthz')).status,401);
  const ok=await api.call('a','/api/healthz');
  assert.equal(ok.status,200);
  assert.deepEqual(await ok.json(),{ok:true,db:true});
  const failed=await client({}).call('a','/api/healthz');
  assert.equal(failed.status,503);
  assert.deepEqual(await failed.json(),{ok:false,db:false});
});

test('账号独立的容量摘要仅含统计量，完整导出保持可用',async()=>{
  const env=fixture(),api=client(env),url='/api/backup?summary=1';
  assert.equal((await api.call('',url)).status,401);
  assert.equal((await api.call('a',url,'GET',undefined,{'X-Study-Account':'b'})).status,403);
  const data=baseState({days:{'2025-01-01':{minutes:45,note:'私密笔记',episodes:[],problems:[]}}});
  await api.putStudy('a',data);
  await api.putStudy('a',data,1);
  env.sql.exec(`
    INSERT INTO study_attachments VALUES('a','one','image/png',65536,'hash',zeroblob(65536),1);
    INSERT INTO study_attachments VALUES('b','two','image/png',16,'hash',zeroblob(16),1);
    INSERT INTO health_days VALUES('a','2025-01-01',1,'{}');
    INSERT INTO anki_stats VALUES('a',2,'{"decks":[]}');
    INSERT INTO anki_dispatch(account,sealed) VALUES('a','private-secret');
  `);
  const summary=await api.call('a',url),text=await summary.text();
  assert.equal(summary.status,200);
  assert.doesNotMatch(text,/private-secret|私密笔记|payload|sealed|api_key/);
  const j=JSON.parse(text);
  assert.deepEqual([j.study.revision,j.historyCount,j.archivesCount,j.attachmentsCount,j.attachmentsBytes,j.healthCount],[2,1,0,1,65536,1]);
  assert.deepEqual(j.anki,{available:true,collected:2});
  assert.ok(j.totalApproxBytes>65536);
  const other=await (await api.call('b',url)).json();
  assert.equal(other.study,null);
  assert.equal(other.totalApproxBytes,16);
  const full=await api.call('a','/api/backup');
  const bytes=await full.arrayBuffer();
  assert.equal(JSON.parse(new TextDecoder().decode(bytes)).complete,true);
  console.log('完整响应与摘要字节数',bytes.byteLength,Buffer.byteLength(text));
  env.sql.exec(`
    INSERT INTO weread_accounts VALUES('a','private-secret',3,'{"books":[{},{}]}','active','tag');
    INSERT INTO weread_progress VALUES('a','book','',1,'{}','active');
    INSERT INTO study_archives VALUES('a','2022',X'01','{}',1);
    INSERT INTO weread_notes VALUES('a','book',1,'{}','','active');
    INSERT INTO weread_note_chunks VALUES('a','book','notes',1,'','active',1,'[]');
    INSERT INTO weread_progress VALUES('a','old','',1,'{}','other');
  `);
  const linked=await (await api.call('a',url)).json();
  assert.equal(linked.archivesCount,1);
  assert.deepEqual(linked.weread,{connected:true,shelfCount:2,notesCount:1,chunksCount:1,progressCount:1});
  assert.doesNotMatch(JSON.stringify(linked),/private-secret/);
});

test('导航遇到 502、503 和断网回退离线外壳，保留 401',async()=>{
  let status=502;
  const context={self:{addEventListener(){}},Response,AbortSignal,
    fetch:async()=>{if(!status)throw Error();return new Response(null,{status});},
    caches:{open:async()=>({match:path=>new Response(path)})}};
  runInNewContext(readFileSync('web/sw.js','utf8'),context);
  for(status of [502,503,0])assert.equal(await (await context.navigate({})).text(),'/app-shell.html');
  status=401;
  assert.equal((await context.navigate({})).status,401);
});

test('非关键文件失败不阻断离线安装，核心清单失败时不激活',async()=>{
  let ready=0;
  const data={buildId:'__BUILD_ID__',files:['/js/main.js','/icon.png'],core:['/js/main.js']};
  const cache={addAll:async files=>assert.deepEqual([...files],['/app-shell.html','/js/main.js']),
    add:async()=>{throw Error('offline');},put:async()=>{}};
  const context={self:{addEventListener(){},skipWaiting(){ready++;}},fetch:async()=>Response.json(data),
    caches:{open:async()=>cache}};
  runInNewContext(readFileSync('web/sw.js','utf8'),context);
  await context.install();
  assert.equal(ready,1);
  cache.addAll=async()=>{throw Error('missing main');};
  await assert.rejects(context.install(),/missing main/);
  assert.equal(ready,1);
});

test('佳明采集校验实际字节数、JSON 和密钥配置',async()=>{
  const api=client({...fixture(),OWNER_ACCOUNT:'a'});
  const call=body=>api.raw('a','/api/health/collect','POST',body,{'X-Garmin-Request':'1',Origin:'https://tracker.test'});
  assert.equal((await call('中'.repeat(342))).status,413);
  assert.equal((await call('{')).status,400);
  const res=await call(JSON.stringify({action:'start',token:'github_pat_'+'a'.repeat(50)}));
  assert.equal(res.status,503);
  assert.deepEqual(await res.json(),{error:'config'});
});
