import {chromium} from 'playwright-core';
import {unzipSync,strFromU8} from 'fflate';
import {existsSync,readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {ACCOUNT,startServer} from './v19-fixture.mjs';
import {client,baseState} from './v182-helpers.mjs';
const executablePath=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const browser=await chromium.launch({executablePath});
const {server,origin,env}=await startServer({empty:true});
const c=client(env);
try{
  const state=baseState({days:{'2024-05-06':{minutes:93,note:'归档保真',episodes:[],problems:[]}},courses:[{id:'c',title:'视频课程',color:'#4670aa',episodes:[{id:'ep',title:'第 1 讲',durationSec:1800,done:false}]}],
    settings:{dailyGoal:3,fsrs:{mode:'fsrs'}},mistakes:[{id:'m',title:'离线练习',subject:'math',statement:'$x^2$',answer:'平方',createdAt:Date.now(),history:[]}]});
  await c.putStudy(ACCOUNT,state,1);
  const ctx=await browser.newContext(),page=await ctx.newPage();
  page.setDefaultTimeout(9000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.exposeFunction('violation',s=>errors.push(s));
  await page.addInitScript(()=>document.addEventListener('securitypolicyviolation',e=>window.violation(e.violatedDirective+' '+e.blockedURI)));
  await page.goto(origin+'/#/courses');
  await page.waitForSelector('.course-speed');
  await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
  await page.addScriptTag({url:origin+'/vendor/sql-wasm.js'});
  assert.equal(await page.evaluate(async()=>{
    const SQL=await globalThis.initSqlJs({locateFile:()=>'/vendor/sql-wasm.wasm'});
    const db=new SQL.Database();
    try{return db.exec('SELECT 21')[0].values[0][0];}finally{db.close();}
  }),21);
  await page.route('https://cdn.weread.qq.com/test-cover.png',route=>route.fulfill({path:'web/icon-192.png',contentType:'image/png'}));
  await page.route('**/api/weread',route=>route.fulfill({json:{connected:true,refreshedAt:Date.now(),books:[
    {id:'book',title:'封面测试',cover:'https://cdn.weread.qq.com/test-cover.png'}]}}));
  const indexed=await page.evaluate(async()=>{
    const mod=await import('/js/core/search/index.js');
    const original=window.Worker;
    let used=false;
    try{
      window.Worker=class extends original{
        constructor(...args){super(...args);this.onmessageerror=()=>{};this.addEventListener('message',()=>{used=true;});}
      };
      const docs=Array.from({length:1001},(_,i)=>({title:'词条'+i,type:'课程',select:()=>i}));
      const idx=await mod.buildAsync(docs);
      return [used,idx.docs.length,idx.docs[999].select()];
    }finally{window.Worker=original;}
  });
  assert.deepEqual(indexed,[true,1001,999]);
  const views=await page.locator('.view').evaluateAll(nodes=>nodes.map(n=>n.id.slice(5)));
  assert.equal(views.length,15);
  for(const view of views){
    await page.evaluate(v=>{location.hash='#/'+v;},view);
    await page.waitForSelector('#view-'+view+'.on');
    if(view==='weread')await page.waitForFunction(()=>document.querySelector('#view-weread img')?.naturalWidth===192);
  }
  for(const theme of ['light','dark']){
    await page.evaluate(t=>{document.documentElement.dataset.theme=t;},theme);
    for(const width of [320,360,375,390,412,430,480,540,600,640,720,768,820,900,1024,1080,1280,1366,1440,1600,1920]){
      await page.setViewportSize({width,height:880});
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
      if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1))console.log(await page.evaluate(()=>[...document.querySelectorAll('body *')].filter(x=>x.getBoundingClientRect().right>innerWidth+1).slice(0,12).map(x=>[x.tagName,x.className,x.id,x.getBoundingClientRect().right])));
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),theme+' '+width);
    }
  }
  const go=async v=>{
    await page.evaluate(name=>{location.hash='#/'+name;},v);
    await page.waitForSelector('#view-'+v+'.on');
  };
  const archive=page.locator('[data-freeze="2024"]');
  await page.waitForFunction(()=>document.querySelector('#cloudPanel')?.dataset.status==='ok');
  const response=page.waitForResponse(r=>r.url().endsWith('/api/study/archive')&&r.request().method()==='POST');
  await archive.click();
  assert.equal((await response).status(),200);
  await page.waitForSelector('[data-freeze="2024"]:has-text("解冻")');
  const download=page.waitForEvent('download');
  await page.click('#fullBackupBtn');
  const zip=await (await download).path();
  const files=unzipSync(readFileSync(zip));
  assert.equal(JSON.parse(strFromU8(files['study/archives/2024.json'])).days['2024-05-06'].minutes,93);
  await page.click('#modal.on button[data-act="close-modal"]');
  await page.click('#backupRestoreBtn');
  await page.setInputFiles('#fullRestoreFile',zip);
  await page.waitForSelector('[data-restore-module="archives"]');
  await page.waitForSelector('#modal :text("往年归档 · 2024 年 1 天")');
  await page.keyboard.press('Escape');
  await go('annual');
  await page.selectOption('#annYear','2024');
  await page.waitForSelector('#view-annual :text("累计 93 分钟")');
  await go('analytics');
  await page.selectOption('#anKind','custom');
  await page.fill('#anStart','2024-01-01');
  await page.fill('#anEnd','2024-12-31');
  await page.waitForSelector('#view-analytics .stat.gold .v:has-text("93")');
  await go('records');
  await page.waitForSelector('#view-records :text("归档保真")');
  await go('courses');
  await page.locator('.course-speed').first().selectOption('2');
  assert.ok((await page.locator('#view-courses').innerText()).includes('15 分'));
  const paths=await page.evaluate(async()=>{const cache=await caches.open((await caches.keys()).find(k=>k.startsWith('study-shell-')));return (await cache.keys()).map(r=>new URL(r.url).pathname);});
  assert.ok(paths.includes('/app-shell.html')&&!paths.some(p=>p.startsWith('/api/')||p==='/'||p==='/index.html'));
  await ctx.setOffline(true);
  await page.reload();
  await page.waitForSelector('text=离线模式 · 修改保存在本机');
  await page.check('[data-act="toggle-ep"][data-id="ep"]');
  await page.evaluate(()=>{location.hash='#/today';});
  await page.click('[data-focus=start]');
  if(await page.locator('[data-focus=pip]').count()){
    await page.click('[data-focus=pip]');
    await page.waitForFunction(()=>window.documentPictureInPicture.window?.document.querySelector('#pause'));
    await page.evaluate(()=>window.documentPictureInPicture.window.close());
  }
  await page.evaluate(()=>{location.hash='#/mistakes';});
  await page.locator('#view-mistakes [data-ms-review]').first().click();
  await page.click('#modal.on [data-ms-reveal]');
  await page.click('#modal.on [data-ms-rating="good"]');
  await page.keyboard.press('Escape');
  await ctx.setOffline(false);
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  for(let i=0;i<50;i++){
    if((await c.getStudy(ACCOUNT)).state.courses[0].episodes[0].done)break;
    await page.waitForTimeout(200);
  }
  const current=(await c.getStudy(ACCOUNT)).state;
  assert.ok(current.courses[0].episodes[0].done);
  assert.ok(current.mistakes[0].fsrs?.card);
  for(const gzip of [true,false]){
    const isolated=await startServer({empty:true});
    const clientPage=await browser.newPage();
    try{
      if(!gzip)await clientPage.addInitScript(()=>{globalThis.CompressionStream=undefined;});
      const large=structuredClone(state);
      large.courses[0].note='压缩上传'.repeat(1500);
      await client(isolated.env).putStudy(ACCOUNT,large,1);
      await clientPage.goto(isolated.origin+'/#/courses');
      await clientPage.waitForFunction(()=>document.querySelector('#cloudPanel')?.dataset.status==='ok');
      const saved=clientPage.waitForResponse(r=>r.url().endsWith('/api/study')&&r.request().method()==='POST');
      await clientPage.check('[data-act="toggle-ep"][data-id="ep"]');
      const result=await saved;
      assert.equal(result.status(),200);
      assert.equal(result.request().headers()['content-encoding'],gzip?'gzip':undefined);
      assert.ok((await client(isolated.env).getStudy(ACCOUNT)).state.courses[0].episodes[0].done);
    }finally{await clientPage.close();isolated.server.close();}
  }
  const big=baseState({days:{'2023-01-01':{minutes:6,note:'长'.repeat(2700000)}},mistakes:[{id:'test-large',title:'存储测试'}]});
  const ctx2=await browser.newContext();
  const second=await ctx2.newPage();
  const other=await startServer({empty:true});
  try{
    await client(other.env).putStudy(ACCOUNT,big,1);
    await second.goto(other.origin+'/#/settings');
    await second.waitForFunction(()=>localStorage.getItem('java-learning-tracker/v1')?.startsWith('idb:'));
    await second.waitForFunction(()=>document.querySelector('#cloudPanel')?.dataset.status==='ok');
    await second.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
    await ctx2.setOffline(true);
    await second.reload();
    await second.evaluate(()=>{location.hash='#/mistakes';});
    await second.waitForSelector('#view-mistakes :text("存储测试")',{timeout:10000});
  }finally{await ctx2.close();other.server.close();}
  assert.deepEqual(errors,[]);
  console.log('V21 CSP、双主题断点、离线重载、勾课、专注、FSRS、恢复同步通过');
}finally{await browser.close();server.close();}
