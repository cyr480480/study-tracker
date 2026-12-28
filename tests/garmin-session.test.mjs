import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import {fixture} from './db.mjs';

test('认证提醒只能由后台写入，失败保留密文，恢复自动清除，用户端不可读密文',async()=>{
  const env={...fixture(),HEALTH_WRITER:'test'};
  env.sql.exec("INSERT INTO study_records(account,revision,payload,updated_at) VALUES('u',1,X'00',1)");
  const call=(user,body)=>worker.fetch(new Request('https://tracker.test/api/health?session=1',{
    method:body?'POST':'GET',headers:{'Content-Type':'application/json',
      ...(user?{'oai-authenticated-user-id':user}:{'X-Health-Key':'test'})},
    body:body?JSON.stringify(body):undefined
  }),env);
  const sealed='a'.repeat(200);
  assert.equal((await call('u',{failure:true})).status,403);
  assert.equal((await call(null,{sealed})).status,200);
  assert.equal((await call(null,{failure:true})).status,200);
  assert.deepEqual(await (await call()).json(),{sealed});
  const page=await call('u');
  assert.ok(Number(page.headers.get('X-Garmin-Auth-Failed'))>0);
  assert.deepEqual(await page.json(),[]);
  assert.equal((await call('other')).headers.get('X-Garmin-Auth-Failed'),null);
  await call(null,{sealed});
  assert.equal((await call('u')).headers.get('X-Garmin-Auth-Failed'),null);
});
