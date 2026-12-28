import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {startServer,mockWeRead} from './v19-fixture.mjs';

const executablePath=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const browser=await chromium.launch({executablePath});
const {origin,server}=await startServer();
try{
  const page=await browser.newPage({hasTouch:true});
  const errors=[];
  page.setDefaultTimeout(7000);
  page.on('pageerror',e=>errors.push(e.message));
  await mockWeRead(page);
  const capture=name=>page.screenshot({path:'dist/screenshots/review/'+name+'.png'});
  await page.setViewportSize({width:1440,height:900});
  await page.goto(origin+'/#/today');
  await page.waitForSelector('#view-today.on .stat');
  const nav=page.locator('#nav');
  const metrics=await nav.evaluate(n=>[n.scrollHeight,n.clientHeight]);
  console.log('nav',metrics);
  assert.ok(metrics[0]<=metrics[1]+1);
  await page.click('[data-act="side-toggle"]');
  for(const [width,height] of [[1093,614],[960,640],[1280,720]]){
    await page.setViewportSize({width,height});
    for(const name of ['health','annual','settings']){
      const link=nav.locator('[data-nav="'+name+'"]');
      console.log('hover',width,name);
      await link.scrollIntoViewIfNeeded();
      await link.hover();
      await page.waitForSelector('.nav-tooltip:not([hidden])');
      const bottom=await page.locator('.side-bottom').boundingBox();
      const box=await link.boundingBox();
      assert.ok(box.y+box.height<=bottom.y+1);
      if(name==='settings')await capture('nav-'+width);
      await link.click();
      await page.waitForSelector('#view-'+name+'.on');
    }
    console.log('PASS collapsed',width,height);
  }
  await page.click('[data-act="side-toggle"]');
  await page.goto(origin+'/#/courses');
  await page.waitForSelector('#view-courses .ep-hasnote');
  const handle=await page.locator('#sideResizer').boundingBox();
  await page.mouse.move(handle.x+2,handle.y+30);
  await page.mouse.down();await page.mouse.move(handle.x+140,handle.y+30);await page.mouse.up();
  assert.equal((await page.locator('#sidebar').boundingBox()).width,320);
  for(const width of [821,860,960]){
    await page.setViewportSize({width,height:650});
    await page.waitForFunction(()=>document.querySelector('#sidebar').offsetWidth<=innerWidth-620);
    const h=(await page.locator('#cloudPanel').boundingBox()).height;
    const w=(await page.locator('#view-courses .ep-t').first().boundingBox()).width;
    await capture('wide-sidebar-'+width);
    console.log('PASS width, header height, title width',width,h,w);
    assert.ok(h<65&&w>200);
  }
  await page.setViewportSize({width:390,height:844});
  const row=await page.locator('#view-courses .ep-hasnote').first().evaluate(i=>i.closest('.ep').offsetHeight);
  console.log('lesson height',row);assert.ok(row<=72);
  const cdp=await page.context().newCDPSession(page);
  for(const [route,id] of [['courses','courseSearch'],['mistakes','msQuery'],['algo','algoSearch'],['library','libSearch'],['records','recSearch'],['anki','ankiSearch'],['weread','wrSearch'],['today','siteQuery']]){
    await page.goto(origin+'/#/'+route);
    await page.waitForSelector('#view-'+route+'.on');
    if(id==='siteQuery')await page.keyboard.press('Control+k');
    const field=page.locator('#'+id);
    await field.fill('条件');
    await page.keyboard.press('Home');
    const input=await field.elementHandle();
    await cdp.send('Input.imeSetComposition',{text:'sisuo',selectionStart:5,selectionEnd:5});
    assert.ok(await input.evaluate(e=>e===document.activeElement),id);
    await cdp.send('Input.insertText',{text:'死锁'});
    assert.deepEqual(await input.evaluate(e=>[e===document.activeElement,e.value,e.selectionStart]),[true,'死锁条件',2],id);
    await field.fill('');
    if(id==='siteQuery')await page.keyboard.press('Escape');
    console.log('PASS IME',id);
  }
  await page.goto(origin+'/#/weread');
  await page.click('#view-weread .wr-slot');
  await page.waitForSelector('#modal .wr-notes-head [data-act="wr-export-md"]');
  for(const width of [320,390]){
    await page.setViewportSize({width,height:844});
    const ok=await page.locator('.wr-notes-head .hint').evaluate(el=>el.offsetHeight<30&&el.scrollWidth<=el.clientWidth+1&&el.parentElement.scrollWidth<=el.parentElement.clientWidth+1);
    assert.ok(ok,'wr '+width);
    await page.locator('.wr-notes-head').scrollIntoViewIfNeeded();
    await capture('notes-'+width);
    console.log('PASS WeRead',width);
  }
  await page.keyboard.press('Escape');
  async function codeCheck(selector){
    const code=page.locator(selector+' pre code').first();
    await code.waitFor();
    assert.ok(await code.evaluate(c=>[...c.parentNode.querySelectorAll('.md-lang,.md-copy')].every(el=>el.getBoundingClientRect().bottom<=c.getBoundingClientRect().top)));
    await code.scrollIntoViewIfNeeded();
    await capture(selector==='#modal'?'mistake-code':'algo-code');
    console.log('PASS code',selector);
  }
  await page.goto(origin+'/#/algo');
  await page.locator('#view-algo .algo-row .ar-main[data-id="p1"] .ar-title').click();
  console.log('open',await page.locator('.ar-doc').count(),await page.locator('#view-algo pre').count());
  await codeCheck('#view-algo .ar-doc');
  await page.goto(origin+'/#/mistakes');
  await page.click('#view-mistakes [data-ms-open="m0"] h3');
  await page.click('#modal [data-ms-reveal]');
  await codeCheck('#modal');
  const labels=await page.locator('#modal [data-ms-rating] span').allTextContents();
  assert.equal(new Set(labels).size,4);
  await page.keyboard.press('Escape');
  await page.goto(origin+'/#/settings');
  await page.waitForSelector('.theme-row');
  assert.equal(await page.locator('.theme-row').first().evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),1);
  await page.addInitScript(()=>Object.defineProperty(navigator,'platform',{get:()=> 'MacIntel'}));
  await page.reload();
  await page.waitForSelector('#view-settings.on');
  assert.equal(await page.textContent('#searchShortcut'),'⌘K');
  assert.equal(await page.getAttribute('#siteSearch','title'),'全站搜索 ⌘K');
  console.log('PASS simulated Mac shortcut and title');
  assert.deepEqual(errors,[]);
  console.log('PASS rating labels, theme layout, page errors');
}finally{await browser.close();server.close();}
