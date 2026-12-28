import {countMistakes} from './read-browser-state.mjs';
import assert from 'node:assert/strict';
import {env,server,origin,browser,makePage,errors} from './v184-browser-fixture.mjs';
import {setTimeout as wait} from 'node:timers/promises';
async function go(page,route){await page.evaluate(r=>{location.hash=r;},route);await page.waitForFunction(r=>document.querySelector('.view.on')?.id==='view-'+r.split('?')[0],route.split('?')[0]);}
try{ const {page}=await makePage()
page.setDefaultTimeout(12000)
page.on('response',async r=>{if(r.url().includes('/backup/')&&r.request().method()==='POST'){let j=await r.json();console.log(r.url().split('/').pop(),r.status(),j.error||'ok')}})
await page.goto(origin+'/#/settings')
await page.waitForTimeout(1800)
const count=()=>page.evaluate(countMistakes)
console.log('local loaded',await count())

const years=[];
env.sql.prepare('INSERT OR REPLACE INTO health_days VALUES(?,?,?,?)').run('test-account','2025-01-02',Date.now(),JSON.stringify({sleep:23400,score:76,steps:5612}));
page.on('request',r=>{if(r.url().includes('/api/health?year='))years.push(new URL(r.url()).searchParams.get('year'))});
await go(page,'annual');await wait(800);
await page.selectOption('#annYear','2025');await wait(850);
assert.ok(!(await page.locator('#view-annual').innerText()).includes('本年度暂无已保存健康记录'));
console.log('选择年份',await page.inputValue('#annYear'),'请求年份',years,'显示暂无记录',(await page.locator('#view-annual').innerText()).includes('本年度暂无已保存健康记录'));
await go(page,'plan');await wait(500);
const items=page.locator('.plan-item');
console.log('计划项数',await items.count());
const first=await items.first().getAttribute('data-plan-id');
await items.first().locator('[data-plan-lock]').click();
assert.ok(await items.nth(1).locator('[data-plan-move="-1"]').isDisabled());
await items.nth(1).locator('[data-plan-move="-1"]').evaluate(el=>el.dispatchEvent(new MouseEvent('click',{bubbles:true})));
assert.equal(await items.first().getAttribute('data-plan-id'),first);
console.log('锁定项',first,'交换后第一项',await items.first().getAttribute('data-plan-id'));
const skip=page.locator('[data-plan-id^="plan:"] [data-plan-skip]').first();
const id=await skip.getAttribute('data-plan-skip');await skip.click();await wait(150);
assert.equal(await page.locator('[data-plan-done="'+id+'"]').isChecked(),false);assert.ok(years.includes('2025'));
console.log('跳过',id,'完成框',await page.locator('[data-plan-done="'+id+'"]').isChecked());
assert.deepEqual(errors,[]);
}finally{await browser.close();server.close()}
