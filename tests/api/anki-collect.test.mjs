import test from 'node:test';
import assert from 'node:assert/strict';
import {client,root} from '../v182-helpers.mjs';
import {fixture} from '../db.mjs';

test('AnkiWeb 手动同步鉴权、加密、限流、状态、备份隔离和撤销',async t=>{
  const env=fixture(),c=client(env);
  const headers={Origin:root,'X-Anki-Request':'1'};
  const post=(body,user='user',extra={})=>c.call(user,'/api/anki/collect','POST',body,{...headers,...extra});
  const token='github_pat_'+'a'.repeat(50),start={action:'start'},status={action:'status'};
  const row=()=>env.sql.prepare('SELECT * FROM anki_dispatch').get();
  const check=async (req,code,value)=>{
    const res=await req;
    assert.equal(res.status,code);
    if(value)assert.deepEqual(await res.json(),value);
  };
  await check(post(start,''),401);
  await check(post(start,'user',{Origin:'https://other.test'}),403);
  await check(post(start,'user',{'X-Anki-Request':''}),403);
  await check(post(start,'user',{'Sec-Fetch-Site':'cross-site'}),403);
  env.OWNER_ACCOUNT='owner';
  await check(post(start),403,{error:'account'});
  env.OWNER_ACCOUNT='user';
  await check(post({...start,token:'bad'}),400);
  await check(post({...status,token}),400);
  await check(post({action:'remove',token}),400);
  await check(post('x'.repeat(1025)),413);
  await check(post(start),409,{error:'setup'});
  delete env.GARMIN_CONFIG_KEY;
  await check(post({...start,token}),503,{error:'config'});
  env.GARMIN_CONFIG_KEY=Buffer.alloc(32,1).toString('base64');
  let code=403,result={workflow_run_id:42};
  t.mock.method(globalThis,'fetch',async (url,opts)=>{
    assert.equal(opts.headers.Authorization,'Bearer '+token);
    assert.equal(opts.redirect,'error');
    assert.equal(url,'https://api.github.com/repos/OWNER/anki-cloud-sync/actions/'+(opts.method==='POST'?'workflows/anki.yml/dispatches':'runs/42'));
    if(opts.method==='POST')assert.deepEqual(JSON.parse(opts.body),{ref:'main'});
    return code===204?new Response(null,{status:204}):Response.json(result,{status:code});
  });
  await check(post({...start,token}),403,{error:'token'});
  assert.equal(row().started,0);
  code=200;
  await check(post({...start,token}),202,{state:'pending'});
  const {sealed}=row();
  assert.match(sealed,/^v1:/);
  assert.ok(!sealed.includes('github_pat_'));
  await check(post(start),429,{error:'busy'});
  for(const [conclusion,state] of [[null,'pending'],['success','success'],['cancelled','failed']]){
    result={status:conclusion?'completed':'queued',conclusion};
    await check(post(status),200,{state});
  }
  const backup=JSON.stringify((await c.exportBackup('user')).body);
  for(const secret of ['anki_dispatch',sealed,token])assert.ok(!backup.includes(secret));
  env.sql.exec('UPDATE anki_dispatch SET started=1');
  await check(post(status),200,{state:'unknown'});
  code=204;
  await check(post(start),202,{state:'unknown'});
  await check(post({action:'remove'}),200,{removed:true});
  assert.equal(row().sealed,'');
  assert.equal(row().run_id,'');
  await check(post(start),409);
  await check(post({...start,token}),429,{error:'busy'});
});

