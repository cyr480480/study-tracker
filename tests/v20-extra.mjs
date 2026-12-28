import {chromium} from 'playwright-core';
import {existsSync} from 'node:fs';
import assert from 'node:assert/strict';
import {ACCOUNT,buildSeed,startServer,mockWeRead} from './v19-fixture.mjs';
const {server,origin}=await startServer();
const browser=await chromium.launch({executablePath:['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync)});
try{
 const seed=buildSeed();seed.mistakes[0].history=Array.from({length:5},(_,i)=>({id:'wrong'+i,result:'未通过',date:'2026-01-01'}));
 const res=await fetch(origin+'/api/study',{method:'PUT',headers:{'Content-Type':'application/json','X-Study-Account':ACCOUNT},body:JSON.stringify({revision:1,state:seed})});
 assert.equal(res.status,200);
 const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
 page.setDefaultTimeout(6000);
 await mockWeRead(page);
 await page.addInitScript(()=>{localStorage.setItem('java-learning-tracker/v1/full-zip',String(Date.now()-16*86400000));});
 await page.goto(origin+'/#/today');
 await page.waitForSelector('#view-today.on .stat');
 assert.match(await page.locator('#backupTime').textContent(),/16 天/);
 for(const [key,target] of [['wr','weread'],['set','settings'],['obs','obsidian'],['高数','exam?subject=math'],['408','exam?subject=408'],['anki','anki'],['plan','plan'],['exam','exam'],['ct','mistakes']]){
  await page.keyboard.press('Control+k');await page.fill('#siteQuery',key);await page.keyboard.press('Enter');
  await page.waitForFunction(path=>location.hash==='#/'+path,target);
 }
 console.log('PASS ZIP reminder and keyboard shortcuts');
 await page.selectOption('#msStatus','leech');
 await page.waitForSelector('.ms-card .tag.bad');
 assert.match(await page.locator('#msResults').innerText(),/易错难点/);
 console.log('PASS leech');
 await page.goto(origin+'/#/algo');
 await page.waitForSelector('.algo-overflow');
 const row=page.locator('.algo-row').first();
 assert.ok(!await row.locator('[data-act=algo-del]').isVisible());
 await row.locator('.algo-overflow').click();
 assert.ok(await row.locator('[data-act=algo-del]').isVisible());
 console.log('PASS mobile menu');
 await page.goto(origin+'/#/today');
 await page.fill('#taskTitle','自测任务');await page.press('#taskTitle','Enter');
 const task=page.locator('[data-task]').filter({hasText:'自测任务'}).first();
 await task.locator('[data-task-op=edit]').click();await page.fill('#editTaskTitle','复查任务');await page.click('[data-act=modal-ok]');
 await page.locator('[data-task]').filter({hasText:'复查任务'}).first().locator('[data-task-op=delete]').click();await page.click('[data-act=modal-ok]');
 assert.equal(await page.locator('[data-task]').filter({hasText:'复查任务'}).count(),0);
 console.log('PASS task edit/delete');
}finally{await browser.close();server.close();}
