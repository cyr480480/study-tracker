import test from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {randomBytes} from 'node:crypto';
import {fixture} from './db.mjs';
import {client,baseState} from './v182-helpers.mjs';
import {sealSecret,openSecret,timingSafeEqualStr} from '../server/crypto.js';
import {biliPagesFromData} from '../web/js/core/catalog.js';
import {minutesLeft} from '../web/js/core/duration.js';
import {buildBackupFiles} from '../web/js/core/backup/full.js';
import {validateData} from '../web/js/core/validate.js';
import {buildSearchIndex,combineIndexes,searchIndex} from '../web/js/core/search/index.js';
const user='u',headers={'X-Study-Account':user,'Content-Type':'application/json'};
const path='/api/study/archive';
test('目录接口校验身份、同源和固定编号，多 P 与分节合集保留秒数',async()=>{
  const c=client(fixture()),bvid='BV1234567890';
  for(const id of ['../','http://localhost','av1&x=2','BV12345678900','av-1']){
    assert.equal((await c.call(user,'/api/bili?id='+encodeURIComponent(id))).status,400);
  }
  assert.equal((await c.call('','/api/bili?id=av1')).status,401);
  assert.equal((await c.call(user,'/api/bili?id=av1','GET',undefined,{Origin:'https://invalid.example'})).status,403);
  const pages=[{page:1,part:'A',duration:120},{page:2,part:'B',durationSec:180}];
  const data=biliPagesFromData({bvid,pages});
  assert.equal(data.totalDurationSec,300);
  assert.equal(minutesLeft([...data.pages,{}],2),28);
  const sections=['一','二'].map((title,i)=>({title,episodes:[{title:'例题',bvid:'BV123456789'+i,arc:{duration:10+i}}]}));
  const season=biliPagesFromData({bvid,pages:pages.slice(0,1),ugc_season:{sections}});
  assert.equal(season.kind,'season');
  assert.equal(season.pages[1].title,'二 · 例题');
  assert.equal(season.totalDurationSec,21);
  for(const n of [-1,1.5,86401,'40'])assert.throws(()=>validateData(baseState({courses:[{episodes:[{durationSec:n}]}]})));
});
test('微信读书密钥按账号隔离，旧行读取升级，备份不含密钥',async()=>{
  const env=fixture(),c=client(env),key=env.WEREAD_CONFIG_KEY,plain='wrk-local-test-secret';
  const sealed=await sealSecret(key,user,plain);
  assert.notEqual(await sealSecret(key,user,plain),sealed);
  await assert.rejects(openSecret(key,'another',sealed));
  assert.ok(await timingSafeEqualStr('same','same'));
  assert.ok(!await timingSafeEqualStr('same','different'));
  env.sql.prepare('INSERT INTO weread_accounts(account,api_key,conn_id,refreshed_at,payload) VALUES(?,?,?,?,?)')
    .run(user,plain,'v1',Date.now(),JSON.stringify({books:[]}));
  const backup=await c.exportBackup(user);
  const row=env.sql.prepare('SELECT api_key,auth_tag FROM weread_accounts').get();
  assert.match(row.api_key,/^v1:/);
  assert.ok(row.auth_tag&&!row.api_key.includes('wrk-'));
  assert.equal(await openSecret(key,user,row.api_key),plain);
  assert.ok(!JSON.stringify(backup.body).includes(plain));
});
test('gzip 解压后限长，明文向后兼容，私有首屏与无账号骨架分开',async()=>{
  const c=client(fixture());
  const post=raw=>c.raw(user,'/api/study','POST',gzipSync(raw),{...headers,'Content-Encoding':'gzip'});
  assert.equal((await post(Buffer.alloc(12*1024*1024+1))).status,413);
  assert.equal((await post(JSON.stringify({revision:0,state:baseState()}))).status,200);
  await c.putStudy(user,baseState(),1);
  const shell=await c.call(user,'/app-shell.html');
  assert.doesNotMatch(await shell.text(),/initialStudy|data-account="u"/);
  assert.match(shell.headers.get('Content-Security-Policy'),/frame-ancestors 'none'/);
  const html=await c.call(user,'/');
  assert.match(html.headers.get('Cache-Control'),/no-store/);
  const manifest=await (await c.call(user,'/sw-manifest.json')).json();
  assert.ok(manifest.files.every(p=>!p.startsWith('/api')&&!p.includes('index.html')));
  for(const p of manifest.files.filter(p=>/^\/(js\/main-|styles-)/.test(p)))assert.match((await c.call(user,p)).headers.get('Cache-Control'),/immutable/);
});
test('四年数据冻结、版本竞争、ZIP 文件映射、事务恢复及解冻',async()=>{
  const env=fixture(),c=client(env),state=baseState();
  for(let y=2021;y<=2024;y++)for(let i=1;i<=20;i++){
    const date=y+'-01-'+String(i).padStart(2,'0');
    state.days[date]={minutes:i,note:randomBytes(17000).toString('base64'),episodes:[],problems:[]};
  }
  await c.putStudy(user,state);
  const size=()=>env.sql.prepare('SELECT length(payload) n FROM study_records').get().n;
  const before=size();
  assert.ok(before>1200000);
  const freeze=(year,expectedRevision)=>c.call(user,path,'POST',{year,expectedRevision});
  assert.equal((await freeze('2099',1)).status,400);
  for(let i=1;i<=3;i++){
    const res=await freeze('202'+i,i);
    assert.equal(res.status,200,await res.text());
    assert.equal((await freeze('2024',i)).status,409);
  }
  assert.ok(size()<before*0.4);
  const list=await (await c.raw(user,path,'GET',undefined,headers)).json();
  assert.equal(list.length,3);
  assert.equal(list[0].summary.minutes,210);
  const {body}=await c.exportBackup(user);
  const files=buildBackupFiles(body.modules.study.state,body);
  const data={study:body.modules.study,archives:{}};
  for(const {year} of list)data.archives[year]=JSON.parse(files['study/archives/'+year+'.json']);
  const dest=client(fixture());
  const request={modules:['study','archives'],account:user,requestId:'v21-restore-archive',expectedRevision:0,
    mode:'overwrite',confirm:true,backupStatus:body.moduleStatus,data};
  const preview=await dest.preview(user,request);
  const info=await preview.json();
  assert.equal(preview.status,200,JSON.stringify(info).slice(0,180));
  const result=await dest.restore(user,{...request,previewId:info.previewId});
  assert.equal(result.status,200,(await result.text()).slice(0,200));
  for(const {year} of list){
    const cold=await dest.raw(user,path+'?year='+year,'GET',undefined,headers);
    assert.deepEqual(await cold.json(),data.archives[year]);
    const r=await dest.call(user,path+'?action=unarchive','POST',{year,expectedRevision:Number(year)-2020});
    assert.equal(r.status,200);
  }
  assert.deepEqual((await dest.getStudy(user)).state.days,state.days);
});
test('分区查询仅重建学习资料，千条文档刷新基准',()=>{
  const items=Array.from({length:1000},(_,i)=>({title:'课程 '+i,type:'课程',body:'排序算法'}));
  const hot=buildSearchIndex([{type:'Hot 100',title:'二叉树'}]);
  const times=[];
  for(let i=0;i<7;i++){
    const start=performance.now();
    const index=combineIndexes([buildSearchIndex(items),hot]);
    times.push(performance.now()-start);
    assert.equal(searchIndex(index,'二叉树').total,1);
    assert.equal(searchIndex(index,'排序').total,1000);
  }
  const median=times.sort((a,b)=>a-b)[3];
  console.log('1000 条索引刷新中位数 ms',median);
  assert.ok(median<15);
});
