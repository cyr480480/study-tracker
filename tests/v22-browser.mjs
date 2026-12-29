import {chromium} from 'playwright-core';
import {unzipSync} from 'fflate';
import {existsSync,readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {ACCOUNT,startServer,mockWeRead} from './v19-fixture.mjs';
import {client,baseState} from './v182-helpers.mjs';
const executablePath=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const browser=await chromium.launch({executablePath});
const {server,origin,env}=await startServer({empty:true});
const c=client(env);
const page=await browser.newPage(),errors=[];
page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
page.setDefaultTimeout(8000);
const go=async name=>{
  await page.evaluate(v=>{location.hash='#/'+v;},name);
  await page.waitForSelector('#view-'+name+'.on');
};
const read=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('java-learning-tracker/v1')));
const ok='#modal.on [data-act="modal-ok"]';
try{
  const root='/apps/Test',video=n=>({fsId:'987654321098765432'+n,path:root+'/第'+n+'讲.mp4',name:'第'+n+'讲.mp4',size:123,durationSec:90});
  let files=[video(10),video(2)],bytes;
  const state=baseState({courses:[{id:'c',title:'高数',examSubject:'math',color:'#4670aa',episodes:[{id:'ep',title:'极限',note:'1:02:05',url:'https://www.bilibili.com/video/BV1234567890?p=2'}]}],settings:{dailyGoal:3,fsrs:{mode:'fsrs'}}});
  await c.putStudy(ACCOUNT,state,1);
  let linked=false,requested=0;
  await page.route('**/api/baidu/**',async route=>{
    const req=route.request(),path=new URL(req.url()).pathname.slice(11);
    const send=json=>route.fulfill({json});
    if(path==='status')return send({connected:linked,root,mode:'sandbox',configured:true,managed:false});
    if(path==='auth-url'){
      requested++;
      assert.equal(req.method(),'POST');
      assert.deepEqual(req.postDataJSON(),{clientId:'test',clientSecret:'test-secret',appName:'Test'});
      await new Promise(resolve=>setTimeout(resolve,180));
      return send({state:'test',url:'https://openapi.baidu.com/oauth/2.0/authorize'});
    }
    if(path==='list'||path==='metas')return send(files);
    if(path==='backup/init')return send({uploadId:'1'});
    if(path==='backup/part'){bytes=req.postDataBuffer();return import('node:crypto').then(({createHash})=>send({md5:createHash('md5').update(bytes).digest('hex')}));}
    if(path==='backup/commit')return send({fsId:'42'});
    if(path==='backup/list')return send([{name:'study-backup-20261227-120000.zip.enc',size:bytes.length,fsId:'42',encrypted:true}]);
    if(path==='download')return route.fulfill({body:bytes});
    return route.abort();
  });
  await page.setViewportSize({width:320,height:740});
  await page.goto(origin+'/#/settings');
  await page.click('[data-bd="history"]');
  await page.waitForSelector('#diskClient');
  assert.ok((await page.innerText('.diskForm')).includes(origin+'/api/baidu/callback'));
  for(const [id,value] of [['diskClient','test'],['diskSecret','test-secret'],['diskApp','/apps/Test']]){
    await page.click('[data-bd="web"]');
    assert.equal(await page.evaluate(()=>document.activeElement.id),id);
    assert.ok(await page.innerText('#diskError'));
    await page.fill('#'+id,value);
  }
  await page.click('[data-bd="oob"]');
  assert.match(await page.innerText('#diskError'),/不要输入路径/);
  assert.equal(requested,0);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.querySelector('.diskForm').scrollWidth<=document.querySelector('.diskForm').clientWidth+1));
  await page.fill('#diskApp','Test');
  await page.evaluate(()=>{const b=document.querySelector('[data-bd="oob"]');b.click();b.click();});
  await page.waitForSelector('#diskCode');
  assert.equal(requested,1);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#diskCode').count(),0);
  console.log('网盘未绑定引导、回调地址、空值、路径、重复提交和关闭清理通过');
  linked=true;
  await page.setViewportSize({width:1280,height:720});
  await page.goto(origin+'/#/courses');
  await page.click('.ep-t[data-id="ep"]');
  assert.match(await page.getAttribute('.ts-link','href'),/t=3725/);
  await page.click('.is-next [data-ep-timer="ep"]');await page.waitForSelector('#focusBar');
  assert.match(page.url(),/#\/courses/);
  await page.evaluate(()=>{const k='java-learning-tracker/v1/focus',t=JSON.parse(localStorage.getItem(k));t.start-=125000;localStorage.setItem(k,JSON.stringify(t));});
  await page.click('#focusBar button:last-child');await page.fill('#reflection','已复盘');await page.click(ok);
  const d=Object.values((await read()).days).find(day=>day.focusSessions?.length);
  assert.equal(d.minutes,2);assert.equal(d.focusSessions[0].subject,'math');assert.equal(d.focusSessions[0].label,'极限');
  await go('analytics');await page.waitForSelector('#view-analytics [aria-label="高数 2 · 100%"]');
  await go('plan');await page.click('#planLayout');await page.waitForSelector('#planLayout:text("列表")');
  await go('courses');await page.click('[data-disk="course"]:not([data-cid])');
  await page.waitForSelector('[data-pick]');await page.click('#diskImport');
  await page.waitForSelector('[data-disk="sync"]');
  const imported=(await read()).courses.at(-1);
  assert.equal(imported.episodes[0].title,'第2讲');
  await page.check('[data-act="toggle-ep"][data-id="'+imported.episodes[0].id+'"]');
  const previous=(await read()).courses.at(-1).episodes[0];
  files.push(video(11),video(12));await page.click('[data-disk="sync"]');
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('java-learning-tracker/v1')).courses.at(-1).episodes.length===4);
  assert.deepEqual((await read()).courses.at(-1).episodes[0],previous);
  console.log('课程计时、科目统计、时间轴、目录导入与增量通过');
  await go('mistakes');await page.click('#msAdd');await page.fill('#mfTitle','回忆题');
  await page.fill('#mfStatement','填空 {{c1::$x^2$::提示}} ==回忆== ');
  const upload=page.waitForResponse(r=>r.url().endsWith('/api/attachments')&&r.request().method()==='POST');
  await page.evaluate(async()=>{
    const data=new DataTransfer();data.items.add(new File([await (await fetch('/icon-192.png')).blob()],'clip.png',{type:'image/png'}));
    document.querySelector('#mfStatement').dispatchEvent(new ClipboardEvent('paste',{bubbles:true,clipboardData:data}));
  });
  assert.equal((await upload).status(),200);await page.click(ok);
  await page.waitForFunction(()=>document.querySelector('#cloudPanel')?.dataset.status==='ok');
  await page.reload();await page.click('#msQueue');
  await page.waitForSelector('#modal img[data-attachment][src]');await page.click('#modal img[data-attachment]');
  await page.click('dialog.image-viewer img');
  await page.waitForSelector('#modal .cloze[aria-expanded=false]');
  await page.keyboard.press('c');await page.waitForSelector('#modal .cloze[aria-expanded=true]');
  await page.keyboard.press('Space');await page.waitForSelector('#modal [data-ms-rating]');
  assert.equal(await page.locator('#modal .cloze[aria-expanded=false]').count(),0);
  await page.keyboard.press('Escape');
  console.log('粘贴、刷新、队列、灯箱和挖空快捷键通过');
  await go('settings');
  const download=page.waitForEvent('download');await page.click('#fullBackupBtn');
  const zip=await (await download).path(),entries=unzipSync(readFileSync(zip));
  const file=Object.keys(entries).find(k=>k.startsWith('attachments/att_'));
  assert.ok(file);await page.click('#modal.on button[data-act="close-modal"]');
  await page.click('[data-bd="upload"]');await page.fill('#diskPass','本地口令');await page.click('[data-bd="start"]');
  await page.waitForSelector('#diskProgress',{state:'hidden'});assert.equal(bytes.slice(0,5).toString(),'STBK1');
  await page.click('[data-bd="history"]');await page.click('[data-bd="pull"]');await page.fill('#diskUnlock','本地口令');await page.click('[data-bd="decrypt"]');
  await page.waitForSelector('[data-restore-module="attachments"]');
  const clean=await startServer({empty:true}),p=await browser.newPage();
  try{
    p.setDefaultTimeout(10000);
    await p.goto(clean.origin+'/#/settings');await p.click('#backupRestoreBtn');await p.setInputFiles('#fullRestoreFile',zip);
    await p.waitForSelector('[data-restore-module="attachments"]');
    await p.evaluate(()=>{for(const el of document.querySelectorAll('[data-restore-module]'))if(el.checked!==(el.dataset.restoreModule==='attachments'))el.click();});
    await p.waitForSelector('#restoreConfirm:enabled');
    if(await p.isVisible('#restoreAllowAdditions'))await p.check('#restoreAllowAdditions');
    await p.click('#restoreConfirm');
    await p.waitForFunction(()=>document.body.textContent.includes('恢复完成'));
    const restored=clean.env.sql.prepare('SELECT bytes FROM study_attachments').get();
    assert.deepEqual(Buffer.from(restored.bytes),Buffer.from(entries[file]));
  }finally{await p.close();clean.server.close();}
  await page.keyboard.press('Escape');
  await mockWeRead(page);await go('weread');
  for(let i=0;i<2;i++){
    await page.locator('#view-weread .wr-slot').first().click();
    const button=page.locator('.wr-mark [data-wr-card]').first();
    await button.waitFor();assert.equal(await button.textContent(),i?'已在复习库':'加入复习');
    await button.click();await page.waitForSelector('#modal.on .ms-detail');
    await page.keyboard.press('Escape');
  }
  assert.equal((await read()).mistakes.filter(x=>x.externalRef?.type==='weread').length,1);
  console.log('微信读书重复加入复习去重通过');
  assert.deepEqual(errors,[]);console.log('网盘模拟上传、加密拉回、预览与跨环境附件恢复通过');
}catch(e){console.error(await page.evaluate(()=>document.body.textContent.slice(-440)));throw e;}
finally{await browser.close();server.close();}
