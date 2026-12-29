import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fixture} from './db.mjs';
import {baseState,client} from './v182-helpers.mjs';
import worker from '../dist/server/index.js';

test('不同授权拒绝恢复，同授权并发版本变化整批回滚',()=>import('./helpers/audit.mjs'));
test('125 项冲突均可选择并提交',()=>import('./helpers/conflicts.mjs'));
test('超过 32 MiB 的历史数据分块暂停、续传、校验、提交和任务查询',async()=>{
 const env=fixture(),c=client(env);
 await c.putStudy('s',baseState());
 env.sql.exec('UPDATE study_records SET revision=30');
 const history=Array.from({length:24},(_,i)=>({revision:i+1,updatedAt:1,state:baseState({resources:Array.from({length:150},(_,j)=>({id:'r'+j,title:'sample',note:'x'.repeat(9500)}))})}));
 const hash=d=>createHash('sha256').update(d).digest('hex');
 const body={account:'s',requestId:'large-183',modules:['history'],expectedRevision:30,mode:'merge',data:{history},backupStatus:{history:{status:'complete',count:24,sha256:hash(JSON.stringify(history))}}};
 const bytes=Buffer.from(JSON.stringify(body)),id=hash(bytes);
 assert.ok(bytes.length>32*1024*1024);
 const call=(p,method='GET',body=undefined,user='s')=>worker.fetch(new Request('https://local.test/api/backup/'+p,{method,headers:{'oai-authenticated-user-id':user,'X-Study-Account':user,'Content-Type':'application/json','X-Part-SHA256':body?hash(body):''},body}),env);
 const path='parts?id='+id,finish='restore?upload='+id+'&bytes='+bytes.length;
 for(let n=0;n*524288<bytes.length;n++){
   if(n===2){
     assert.deepEqual((await (await call(path)).json()).parts,[0,1]);
     assert.deepEqual((await (await call(path,'GET',undefined,'other')).json()).parts,[]);
     assert.equal((await call(finish,'POST')).status,413);
   }
   assert.equal((await call(path+'&part='+n,'PUT',bytes.subarray(n*524288,(n+1)*524288))).status,200);
 }
 const res=await call(finish,'POST');
 assert.equal(res.status,200,(await res.clone().text()).slice(0,120));
 assert.equal(env.sql.prepare('SELECT COUNT(*) n FROM study_history').get().n,24);
 assert.equal((await (await call('status?id=large-183')).json()).status,'verified');
 assert.equal((await call('status?id=large-183','GET',undefined,'other')).status,404);
 assert.equal((await call(path,'DELETE')).status,200);
 assert.deepEqual((await (await call(path)).json()).parts,[]);
});
