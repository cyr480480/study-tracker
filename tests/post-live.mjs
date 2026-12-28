import {countMistakes} from './read-browser-state.mjs';
import assert from 'node:assert/strict';
import {env,server,origin,realFetch,browser,makePage,errors,seedState} from './v184-browser-fixture.mjs';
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

const {gzipSync}=await import('node:zlib');
const payload=gzipSync(JSON.stringify({...seedState,mistakes:seedState.mistakes.slice(0,1500)}));
for(let i=1;i<=24;i++)env.sql.prepare('INSERT OR REPLACE INTO study_history VALUES(?,?,?,?)').run('test-account',i,payload,Date.now()-i*10000);
const cloud=await (await realFetch(origin+'/api/backup',{headers:{'X-Study-Account':'test-account'}})).json();
console.log('历史条数',cloud.modules.history.length,'字节数',Buffer.byteLength(JSON.stringify(cloud.modules.history,null,2)));
await page.route('**/api/backup',async route=>{
  const response=await route.fetch();
  const data=await response.json();
  data.modules.weread={connected:true,progress:[],chunks:[],notes:Array.from({length:1200},(_,i)=>({bookId:'book'+i,notes:'书籍'+i}))};
  data.moduleStatus.weread={status:'complete',count:1200};
  await route.fulfill({response,json:data});
});
const dl=page.waitForEvent('download',{timeout:40000});
await page.click('#fullBackupBtn');
await page.waitForFunction(()=>document.body.textContent.includes('完整 ZIP 备份已生成'),null,{timeout:30000});
const download=await dl;
const target=path.resolve('../many-books.zip');
await download.saveAs(target);
const contents=fflate.unzipSync(fs.readFileSync(target));
const json=name=>JSON.parse(new TextDecoder().decode(contents[name]));
assert.equal(json('modules.json').modules.weread.count,1200);
assert.equal(Object.keys(contents).length<1200,true);
const parts=json('volumes/index.json');
const joined=name=>JSON.parse(parts.find(r=>r[0]===name)[1].map(k=>new TextDecoder().decode(contents[k])).join(''));
assert.equal(joined('notes').length,1200);
assert.equal(joined('study/history.json').length,24);
console.log('1200 本笔记和 24 条大历史分块回读通过');
console.log('下载',!!download,'备份提示',await page.evaluate(()=>document.body.textContent.match(/备份生成失败[^\n]*/)?.[0]||document.body.textContent.slice(-200)));
assert.deepEqual(errors,[]);
}finally{await browser.close();server.close()}
