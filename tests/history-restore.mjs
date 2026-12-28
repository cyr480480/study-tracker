import {countMistakes} from './read-browser-state.mjs';
import assert from 'node:assert/strict';
import {env,server,origin,realFetch,browser,makePage,errors,seedState} from './v184-browser-fixture.mjs';
import {setTimeout as wait} from 'node:timers/promises';
import * as fflate from 'fflate';
import path from 'node:path';
import fs from 'node:fs';
try{ const {page}=await makePage()
page.setDefaultTimeout(12000)
page.on('response',async r=>{if(r.url().includes('/backup/')&&r.request().method()==='POST'){let j=await r.json();console.log(r.url().split('/').pop(),r.status(),j.error||'ok')}})
await page.goto(origin+'/#/settings')
await page.waitForTimeout(1800)
const count=()=>page.evaluate(countMistakes)
console.log('local loaded',await count())
const dl=page.waitForEvent('download')
await page.click('#fullBackupBtn')
const zipPath=path.resolve('../audit.zip')
await (await dl).saveAs(zipPath)
const entries=fflate.unzipSync(fs.readFileSync(zipPath))
console.log('zip',fs.statSync(zipPath).size,JSON.parse(new TextDecoder().decode(entries['mistakes/mistakes.json'])).items.length)
await page.click('#modalFoot [data-act="close-modal"]')
const src=(await (await realFetch(origin+'/api/backup',{headers:{'X-Study-Account':'test-account'}})).json()).modules.study
const cleared=await realFetch(origin+'/api/study',{method:'PUT',headers:{'Content-Type':'application/json','X-Study-Account':'test-account'},body:JSON.stringify({revision:src.revision,state:{...src.state,mistakes:[]}})})
console.log('clear simulated mistakes',cleared.status)
await page.close()
const p=(await makePage()).page
p.setDefaultTimeout(12000)
await p.goto(origin+'/#/settings')
await wait(1300)
const local=()=>p.evaluate(countMistakes)
console.log('new context',await local())
p.on('response',async r=>{if(r.url().includes('/backup/')&&r.request().method()==='POST'){let j=await r.json(); console.log(r.url().split('/').pop(),r.status(),j.error||'ok')}})
await p.click('#backupRestoreBtn')
await p.setInputFiles('#fullRestoreFile',zipPath)
await p.waitForSelector('#restoreConfirm')
await wait(600)
await p.evaluate(()=>{for(let e of document.querySelectorAll('[data-restore-module]')) e.checked=false})
await p.check('[data-restore-module="mistakes"]')
await wait(500)
await p.check('#restoreOverwrite')
await p.check('#restoreOverwriteAck')


const {gzipSync}=await import('node:zlib');
const payload=gzipSync(JSON.stringify({...seedState,mistakes:seedState.mistakes.slice(0,1500)}));
for(let i=1;i<=24;i++)env.sql.prepare('INSERT OR REPLACE INTO study_history VALUES(?,?,?,?)').run('test-account',i,payload,Date.now()-i*10000);
const cloud=await (await realFetch(origin+'/api/backup',{headers:{'X-Study-Account':'test-account'}})).json();
console.log('历史条数',cloud.modules.history.length,'字节数',Buffer.byteLength(JSON.stringify(cloud.modules.history,null,2)));

let writes=0;
p.on('request',r=>{if(r.url().includes('/api/backup/restore')&&r.method()==='POST')writes++});
const response=p.waitForResponse(r=>r.url().includes('/api/backup/restore')&&r.request().method()==='POST',{timeout:40000});
await p.click('#restoreConfirm');
assert.equal((await response).status(),200);
await wait(1200);
assert.equal(await local(),7000);
console.log('恢复提交次数',writes,await p.evaluate(()=>document.body.textContent.match(/恢复失败[^\n]*/)?.[0]||document.body.textContent.slice(-180)));
assert.deepEqual(errors,[]);
}finally{await browser.close();server.close()}
