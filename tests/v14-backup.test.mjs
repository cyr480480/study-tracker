import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import * as fflate from 'fflate';
import worker from '../dist/server/index.js';
import {fixture} from './db.mjs';
const root='https://tracker.test';
function validState(extra={}){
  return {schema:2,settings:{dailyGoal:3,targetDate:'',apiKey:'should-not-leak'},courses:[],days:{},resources:[],examLogs:[],tasks:[],mistakes:[],algo:{problems:[],history:[]},...extra};
}
async function putStudy(env,user,state,revision){
  const body=JSON.stringify({revision,state});
  return worker.fetch(new Request(root+'/api/study',{method:'PUT',headers:{'Content-Type':'application/json','X-Study-Account':encodeURIComponent(user),'oai-authenticated-user-id':user},body}),env);
}
const backupCall=(env,user,method='GET',body,headers={})=>worker.fetch(new Request(root+'/api/backup',{method,headers:{'oai-authenticated-user-id':user,'X-Study-Account':encodeURIComponent(user),...(body?{'Content-Type':'application/json'}:{}),...headers},body:body?JSON.stringify(body):undefined}),env);

test('V14 云端业务备份：当前账号数据完整导出且不泄露 API Key/会话，隔离其他账号',async()=>{
  const env=fixture();
  env.HEALTH_WRITER='fixture-health';
  env.ANKI_WRITER_HASH=crypto.createHash('sha256').update('anki-test-key').digest('hex');
  assert.equal((await putStudy(env,'u',validState({settings:{dailyGoal:4,targetDate:'2027-01-10'}}),0)).status,200);
  assert.equal((await putStudy(env,'u',validState({settings:{dailyGoal:5,targetDate:'2027-01-10'},days:{'2026-12-26':{minutes:45,note:'学习',episodes:[],problems:[]}}}),1)).status,200);
  const health=await worker.fetch(new Request(root+'/api/health',{method:'POST',headers:{'Content-Type':'application/json','X-Health-Key':'fixture-health'},body:JSON.stringify([{day:'2026-12-26',collected:1000,steps:8000,sleep:25000,hrv:50}])}),env);
  assert.equal(health.status,200);
  const anki={collected:1000,decks:[{path:['牌组A'],counts:[5,1,2,0,0,0],days:[['2026-12-26',5,100,1,2,3,4]]}]};
  assert.equal((await worker.fetch(new Request(root+'/api/anki',{method:'POST',headers:{'Content-Type':'application/json','X-Anki-Key':'anki-test-key'},body:JSON.stringify(anki)}),env)).status,200);
  env.sql.prepare('INSERT INTO weread_accounts(account,api_key,conn_id,refreshed_at,payload) VALUES(?,?,?,?,?)').run('u','wrk-secret-should-not-leak','conn-u',1,JSON.stringify({books:[{id:'b1',title:'书'}],articles:false,month:null,stats:null}));
  env.sql.prepare('INSERT INTO weread_progress(account,book_id,conn_id,auth,fetched_at,payload) VALUES(?,?,?,?,?,?)').run('u','b1','conn-u','auth',1,JSON.stringify({percent:42}));
  env.sql.prepare('INSERT INTO weread_notes(account,book_id,conn_id,auth,fetched_at,payload) VALUES(?,?,?,?,?,?)').run('u','b1','conn-u','auth',1,JSON.stringify({version:2,snapshot:'s1',counts:{bookmarks:1,reviews:0},chapters:[]}));
  env.sql.prepare('INSERT INTO weread_note_chunks(account,book_id,kind,chunk_no,conn_id,auth,fetched_at,payload) VALUES(?,?,?,?,?,?,?,?)').run('u','b1','bookmark',0,'conn-u','auth',1,JSON.stringify([{id:'m1',text:'划线'}]));
  // 其他账号的数据
  assert.equal((await putStudy(env,'v',validState({resources:[{id:'r1',title:'别人的资源',url:'',cat:'other',note:'v'}]}),0)).status,200);
  assert.equal((await backupCall(env,'')).status,401);
  const res=await backupCall(env,'u');
  assert.equal(res.status,200);
  const raw=await res.text();
  assert.ok(!raw.includes('wrk-secret-should-not-leak'));
  assert.ok(!raw.includes('should-not-leak'));
  assert.ok(!raw.includes('别人的资源'));
  const data=JSON.parse(raw);
  assert.equal(data.version,1);assert.equal(data.account,'u');assert.equal(data.modules.onlyBusinessData,true);
  assert.equal(data.modules.study.revision,2);
  assert.equal(data.modules.study.state.settings.dailyGoal,5);
  assert.equal(data.modules.study.state.settings.apiKey,undefined);
  assert.equal(data.modules.history.length,1);
  assert.equal(data.modules.history[0].revision,1);
  assert.equal(data.modules.health.length,1);assert.equal(data.modules.health[0].metrics.steps,8000);
  assert.equal(data.modules.anki.collected,1000);assert.equal(data.modules.anki.payload.decks[0].path[0],'牌组A');
  assert.equal(data.modules.weread.connected,true);
  assert.equal(data.modules.weread.shelf.books[0].title,'书');
  assert.equal(data.modules.weread.progress[0].value.percent,42);
  assert.equal(data.modules.weread.chunks[0].payload,JSON.stringify([{id:'m1',text:'划线'}]));
  assert.ok(!('api_key' in data.modules.weread));
  const other=await (await backupCall(env,'v')).json();
  assert.equal(other.modules.study.state.resources[0].title,'别人的资源');
  assert.equal(other.modules.health.length,0);
  assert.equal(other.modules.anki,null);
});

test('V14 云端恢复：权限/格式/覆盖确认校验，分模块恢复且不覆盖其他账号',async()=>{
  const env=fixture();
  env.HEALTH_WRITER='h';
  env.ANKI_WRITER_HASH=crypto.createHash('sha256').update('k').digest('hex');
  assert.equal((await putStudy(env,'u',validState({settings:{dailyGoal:2}}),0)).status,200);
  assert.equal((await worker.fetch(new Request(root+'/api/health',{method:'POST',headers:{'Content-Type':'application/json','X-Health-Key':'h'},body:JSON.stringify([{day:'2026-12-26',collected:500,steps:1000}])}),env)).status,200);
  assert.equal((await putStudy(env,'v',validState({settings:{dailyGoal:9}}),0)).status,200);
  const anki={collected:600,decks:[{path:['恢复牌组'],counts:[1,0,0,0,0,0],days:[['2026-12-26',1,120,0,0,0,1]]}]};
  const restoredState=validState({settings:{dailyGoal:7,targetDate:'2027-02-01'},days:{'2026-12-20':{minutes:30,note:'恢复',episodes:[],problems:[]}}});
  const payload={requestId:'t14-overwrite',expectedRevision:1,modules:['study','health','anki'],mode:'overwrite',confirm:true,backupStatus:{study:{status:'complete'},health:{status:'complete'},anki:{status:'complete'}},data:{study:{state:restoredState},health:[{day:'2026-12-25',collected:900+100,metrics:{steps:4321,sleep:28800}},{day:'2026-12-26',collected:2000,metrics:{steps:7777}}],anki:{collected:anki.collected,payload:anki}}};
  assert.equal((await backupCall(env,'u','POST',payload,{Origin:'https://evil.example'})).status,403);
  assert.equal((await worker.fetch(new Request(root+'/api/backup/restore',{method:'GET',headers:{'oai-authenticated-user-id':'u'}}),env)).status,405);
  assert.equal((await backupCall(env,'u','POST',{...payload,account:'v'})).status,403);
  assert.equal((await backupCall(env,'u','POST',{...payload,modules:['unknown']})).status,400);
  assert.equal((await backupCall(env,'u','POST',{...payload,confirm:false})).status,400);
  assert.equal((await backupCall(env,'u','POST',{...payload,data:{...payload.data,study:{state:{schema:2,courses:[{id:'bad',title:'x',url:'javascript:alert(1)'}]}}}})).status,400);
  assert.equal((await backupCall(env,'u','POST',{...payload,data:{...payload.data,health:[{day:'bad'}]}})).status,400);
  const ok=await backupCall(env,'u','POST',payload);
  assert.equal(ok.status,200);
  const report=await ok.json();
  assert.deepEqual(report.restored,['study','health','anki']);
  const exp=await (await backupCall(env,'u')).json();
  assert.equal(exp.modules.study.revision,2);
  assert.equal(exp.modules.study.state.settings.dailyGoal,7);
  assert.equal(exp.modules.history.length,1);
  assert.equal(exp.modules.health.length,2);
  assert.equal(exp.modules.health.find(x=>x.day==='2026-12-26').metrics.steps,7777);
  assert.equal(exp.modules.anki.collected,600);
  // 其他账号不受影响
  const other=await (await backupCall(env,'v')).json();
  assert.equal(other.modules.study.state.settings.dailyGoal,9);
  assert.equal(other.modules.study.revision,1);
  assert.equal(other.modules.health.length,0);
  // 合并恢复：健康保留较新 collected，学习记录追加历史版本
  const merge=await backupCall(env,'u','POST',{requestId:'t14-merge',expectedRevision:2,modules:['study','health'],mode:'merge',conflictChoices:{'settings.dailyGoal':'backup','settings.targetDate':'backup'},data:{study:{state:validState({settings:{dailyGoal:10}})},health:[{day:'2026-12-26',collected:1000,metrics:{steps:1}},{day:'2026-12-24',collected:3000,metrics:{steps:2}}]}});
  assert.equal(merge.status,200);
  const after=await (await backupCall(env,'u')).json();
  assert.equal(after.modules.study.revision,3);
  assert.equal(after.modules.history.length,2);
  assert.equal(after.modules.health.find(x=>x.day==='2026-12-26').metrics.steps,7777);
  assert.equal(after.modules.health.find(x=>x.day==='2026-12-24').metrics.steps,2);
});

test('V14 完整备份纯数据：无密钥、路径安全与 ZIP/SHA 校验',async()=>{
  const {buildBackupFiles,validateBackupEntryPath,sha256Hex}=await import('../web/js/core/backup/full.js');
  const state={schema:2,settings:{dailyGoal:3,apiKey:'wrk-secret',fsrs:{mode:'fsrs'},token:'abc'},courses:[{id:'c1',title:'课程',episodes:[],note:''}],days:{'2026-12-26':{minutes:60,note:'笔记',episodes:[],problems:[]}},algo:{problems:[{id:'p1',title:'题',fsrs:{card:{due:'2026-12-27T00:00:00Z'}}}],history:[]},mistakes:[{id:'m1',title:'自定义错题'}],resources:[],examLogs:[],tasks:[]};
  const cloud={modules:{study:{revision:1,state:{schema:2}},history:[],health:[{day:'2026-12-26',metrics:{steps:1}}],anki:null,weread:{connected:false}}};
  const files=buildBackupFiles(state,cloud,Date.UTC(2026,11,26));
  const all=Object.values(files).join('\n');
  assert.ok(!all.includes('wrk-secret'));assert.ok(!all.includes('"token"'));assert.ok(!all.includes('"apiKey"'));
  assert.ok(files['study/records.json']);assert.ok(files['study/history.json']);assert.ok(files['health/health-days.json']);assert.ok(files['weread/bookshelf.json']);
  assert.ok(files['mistakes/mistakes.json']);assert.ok(files['review/fsrs.json']);assert.ok(files['planner/study-plan.json']);assert.ok(files['reports/summary.json']);assert.ok(files['settings/settings.json']);
  assert.ok(JSON.parse(files['mistakes/mistakes.json']).items.some(x=>x.title==='自定义错题'));
  assert.equal(JSON.parse(files['review/fsrs.json']).problems[0].id,'p1');
  assert.ok(validateBackupEntryPath('study/records.json'));
  for(const bad of ['../x','/abs','a/../../b','C:/x','a\\b','a\x00b'])assert.equal(validateBackupEntryPath(bad),false,bad);
  const enc=new TextEncoder();
  const zipFiles={};
  const checks={files:{}};
  for(const [p,c] of Object.entries(files)){zipFiles[p]=enc.encode(c);checks.files[p]={sha256:await sha256Hex(c),bytes:enc.encode(c).length};}
  zipFiles['checksums.json']=enc.encode(JSON.stringify(checks));
  const zip=fflate.zipSync(zipFiles);
  const un=fflate.unzipSync(zip);
  assert.equal(await sha256Hex(un['study/records.json']),checks.files['study/records.json'].sha256);
  const tampered=un['study/records.json'].slice();tampered[0]^=1;
  assert.notEqual(await sha256Hex(tampered),checks.files['study/records.json'].sha256);
});
