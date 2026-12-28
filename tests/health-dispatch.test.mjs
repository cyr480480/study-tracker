import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import {fixture} from './db.mjs';

test('佳明手动采集仅限原账号，锁定工作流，加密保存并限制重复提交',async t=>{
  const env={...fixture(),GARMIN_CONFIG_KEY:btoa('a'.repeat(32))};
  env.sql.exec("INSERT INTO study_records(account,revision,payload,updated_at) VALUES('u',1,X'00',1)");
  const origin='https://tracker.test',token='github_pat_'+'a'.repeat(70);
  const call=(body,user='u',source=origin)=>worker.fetch(new Request(origin+'/api/health/collect',{
    method:'POST',headers:{Origin:source,'X-Garmin-Request':'1','oai-authenticated-user-id':user},
    body:JSON.stringify(body)
  }),env);
  const start={action:'start',token};
  assert.equal((await call(start,'x')).status,403);
  assert.equal((await call(start,'u','https://other.test')).status,403);
  assert.equal((await call({action:'start'})).status,409);
  let reject=true;
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    assert.equal(init.headers.Authorization,'Bearer '+token);
    if(reject)return new Response('',{status:403});
    if(init.method==='GET'){
      assert.ok(url.endsWith('/runs/123'));
      return Response.json({status:'completed',conclusion:'success'});
    }
    assert.equal(url,'https://api.github.com/repos/OWNER/garmin-health-daily/actions/workflows/garmin.yml/dispatches');
    assert.deepEqual(JSON.parse(init.body),{ref:'main'});
    return Response.json({workflow_run_id:123});
  });
  assert.equal((await call(start)).status,403);
  reject=false;
  assert.equal((await call(start)).status,202);
  const sealed=env.sql.prepare('SELECT sealed FROM health_dispatch').get().sealed;
  assert.ok(sealed&&!sealed.includes(token));
  assert.equal((await call({action:'start'})).status,429);
  assert.deepEqual(await (await call({action:'status'})).json(),{state:'success'});
  env.sql.exec('UPDATE health_dispatch SET started=0');
  assert.equal((await call({action:'start'})).status,202);
  await call({action:'remove'});
  assert.equal((await call({action:'start'})).status,409);
});

