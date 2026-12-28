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
  page.on('pageerror',e=>errors.push(e.message));
  await mockWeRead(page);
  await page.goto(origin+'/#/courses');
  await page.waitForSelector('#view-courses .chk:checked');
  await page.evaluate(()=>Promise.all([...document.querySelectorAll('#view-courses .chk')].flatMap(el=>el.getAnimations().map(a=>a.finished))));
  const sizes=[320,375,390,430,600,768,820,860,960,1024,1440];
  for(const width of sizes){
    await page.setViewportSize({width,height:844});
    const boxes=await page.evaluate(()=>[':checked',':not(:checked)'].map(s=>{
      const el=document.querySelector('#view-courses .chk'+s);
      const r=el.getBoundingClientRect();
      return [r.width,r.height,getComputedStyle(el).backgroundColor];
    }));
    assert.ok(boxes.every(([w,h])=>w>=17&&h>=17),JSON.stringify(boxes));
    assert.notEqual(boxes[0][2],boxes[1][2]);
  }
  console.log('PASS 11 widths: checkbox geometry and state');
  assert.equal(await page.textContent('#searchShortcut'),'Ctrl+K');
  await page.goto(origin+'/#/today');
  await page.waitForSelector('.today-mini-bar');
  assert.ok(await page.locator('.today-mini-bar i').evaluateAll(xs=>xs.length===7&&xs.every(x=>Math.abs(x.getBoundingClientRect().height-parseFloat(x.style.height))<1)));
  console.log('PASS shortcut and 7 trend bar heights');
  await page.goto(origin+'/#/records');
  await page.waitForSelector('#recSearch');
  const cdp=await page.context().newCDPSession(page);
  await page.focus('#recSearch');
  const original=await page.locator('#recSearch').elementHandle();
  await cdp.send('Input.imeSetComposition',{text:'xiancheng',selectionStart:9,selectionEnd:9});
  await cdp.send('Input.insertText',{text:'线程'});
  assert.ok(await original.evaluate(e=>document.activeElement===e&&e.value==='线程'));
  assert.equal(await page.locator('#recResults .day-item').count(),1);
  await page.keyboard.press('Home');
  await page.keyboard.insertText('整理');
  assert.equal(await original.evaluate(e=>e.selectionStart),2);
  await page.click('#recClear');
  assert.ok(await page.locator('#recResults .day-item').count()>1);
  console.log('PASS IME, cursor, task search and clear');
  await page.goto(origin+'/#/anki');
  await page.waitForSelector('#ankiDecks td');
  for(const width of sizes){
    await page.setViewportSize({width,height:844});
    const issues=await page.evaluate(()=>[...document.querySelectorAll('#ankiDecks,#view-anki .anki-trend,#ankiDecks td,#view-anki .anki-trend small,#view-anki .stat .v')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.outerHTML.slice(0,90)));
    assert.deepEqual(issues,[],width+' '+JSON.stringify(issues));
  }
  assert.equal(await page.locator('.anki-trend i').count(),14);
  assert.match(await page.innerText('.anki-conservation'),/856.*3.*859.*✓/);
  assert.doesNotMatch(await page.innerText('#ankiDecks'),/未归属/);
  await page.setViewportSize({width:390,height:844});
  await page.selectOption('#ankiDate',{index:1});
  await page.waitForSelector('.anki-trend');
  assert.match(await page.innerText('#ankiBody'),/不随日期筛选/);
  await page.click('#ankiDecks button');
  await page.waitForSelector('#ankiDecks tr td button');
  assert.match(await page.innerText('#ankiDecks'),/集合与并发/);
  assert.deepEqual(errors,[]);
  console.log('PASS 11 widths: deck metrics, history, date, drill-down, no page errors');
}finally{await browser.close();server.close();}

