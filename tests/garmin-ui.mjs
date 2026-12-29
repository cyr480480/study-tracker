// 仅在本机运行：用 Playwright 驱动本机 Chrome/Edge，两个浏览器上下文共用测试账号和内存数据库。
import {chromium} from 'playwright-core';
import {createServer} from 'node:http';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import worker from '../dist/server/index.js';
import {fixture} from './db.mjs';

const env=fixture(), errors=[];
const server=createServer(async(req,res)=>{
  const body=[];
  for await (const part of req) body.push(part);
  const request=new Request(origin+req.url,{method:req.method,headers:{
    ...req.headers,'oai-authenticated-user-id':'test-account'
  },body:body.length?Buffer.concat(body):undefined});
  const out=await worker.fetch(request,env);
  res.writeHead(out.status,Object.fromEntries(out.headers));
  res.end(Buffer.from(await out.arrayBuffer()));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const chrome=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(fs.existsSync);
assert.ok(chrome,'未找到本机 Chrome 或 Edge');
const browser=await chromium.launch({executablePath:chrome,headless:true});

async function device(mobile,restricted=false){
  const context=await browser.newContext({
    viewport:mobile?{width:390,height:844}:{width:1280,height:900},
    isMobile:mobile,hasTouch:mobile,deviceScaleFactor:1,acceptDownloads:true
  });
  if(restricted)await context.addInitScript(()=>{
    const deny=()=>{throw new DOMException('denied','SecurityError')};
    Object.defineProperty(window,'indexedDB',{get:deny});
    Object.defineProperty(navigator,'locks',{get:deny});
  });
  const page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.stack||String(error)));
  page.on('console',message=>{
    if(message.type()!=='error')return;
    const text=message.text();
    if(!/favicon|ERR_NAME_NOT_RESOLVED|ERR_INTERNET|Failed to load resource/.test(text))errors.push(text);
  });
  const evaluate=async expression=>{
    try { return await page.evaluate(expression); }
    catch(error){ throw new Error('evaluate failed: '+expression+' → '+error.message); }
  };
  async function until(expr){
    for(let i=0;i<80;i++){
      if(await evaluate(expr))return;
      await wait(100);
    }
    throw Error(expr+' failed: '+await evaluate("document.getElementById('cloudLabel')?.textContent")+' '+errors.join(','));
  }
  await page.goto(origin+'/#/today');
  const synced=()=>until("document.querySelector('#cloudPanel')?.dataset.status==='ok'");
  await synced();
  return {
    page,context,evaluate,until,synced,
    click:id=>evaluate("document.getElementById('"+id+"').click()"),
    offline:async offline=>{await context.setOffline(offline);},
    save:(field,value,action)=>evaluate("(()=>{const input=document.getElementById('"+field+"');input.value="+JSON.stringify(value)+";input.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('[data-act="+action+"]').click()})()")
  };
}

try {
  const pc=await device(false,true);
  assert.match(await pc.evaluate("document.querySelector('#cloudLabel').textContent"),/等待首次保存/);
  await pc.save('logNote','电脑笔记','save-note');
  await pc.synced();
  const phone=await device(true);
  assert.equal(await phone.evaluate("document.querySelector('#logNote').value"),'电脑笔记');
  assert.ok(await phone.evaluate('document.documentElement.scrollWidth<=innerWidth'));
  env.GARMIN_CONFIG_KEY=btoa('a'.repeat(32));
  env.sql.prepare('INSERT INTO garmin_session(account,failure) VALUES(?,?)').run('test-account',Date.now());
  globalThis.fetch=async(_url,init)=>{
    if(init.method==='POST')return Response.json({workflow_run_id:123});
    const date=new Date(Date.now()+28800000).toISOString().slice(0,10);
    env.sql.exec('UPDATE garmin_session SET failure=0');
    env.sql.prepare('INSERT INTO health_days VALUES(?,?,?,?)').run('test-account',date,Date.now(),JSON.stringify({steps:23}));
    return Response.json({status:'completed',conclusion:'success'});
  };
  for(const device of [pc,phone]){
    const {page}=device;
    page.setDefaultTimeout(18000);
    await page.goto(origin+'/#/health');
    await page.click('#healthRefresh:enabled');
    await page.getByText('佳明登录失败，自动续期未成功',{exact:true}).waitFor();
    await page.locator('#healthCollect').click();
    await page.locator('#garminConfig input').waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.querySelector('dialog').scrollWidth<=document.querySelector('dialog').clientWidth));
    if(device===pc)await page.locator('[value=cancel]').click();
    else{
      await page.locator('#garminConfig input').fill('github_pat_'+'a'.repeat(70));
      await page.locator('dialog [value=save]').click();
      await page.getByText('已更新今日数据。',{exact:true}).waitFor();
      assert.equal(await page.getByText('佳明登录失败，自动续期未成功').count(),0);
    }
  }
  assert.deepEqual(errors,[]);
  console.log('Garmin UI passed');
}finally{await browser.close();server.close();}
