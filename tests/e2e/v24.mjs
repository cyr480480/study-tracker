import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright-core';
import {startServer} from '../v19-fixture.mjs';

const executablePath=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const {server,origin}=await startServer();
const browser=await chromium.launch({executablePath});
const page=await browser.newPage({serviceWorkers:'block'}),errors=[],calls=[];
page.setDefaultTimeout(6000);
page.on('console',m=>{if(/content security policy/i.test(m.text()))errors.push(m.text());});
page.on('pageerror',e=>errors.push(e.message));
page.on('request',req=>calls.push(new URL(req.url()).pathname+new URL(req.url()).search));
const go=async name=>{
  await page.evaluate(v=>{location.hash='#/'+v;},name);
  await page.waitForSelector('#view-'+name+'.on');
};
const stored=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('java-learning-tracker/v1')));
try{
  await page.goto(origin+'/#/today');
  await page.waitForSelector('#logMinutes');
  const start=Number(await page.inputValue('#logMinutes'));
  for(const n of [15,30])await page.click('[data-act=pick-min][data-min="'+n+'"]');
  assert.equal(Number(await page.inputValue('#logMinutes')),start+45);
  await page.fill('#logNote','快捷保存');
  await page.waitForSelector('#view-today .draft-hint:visible');
  await page.press('#logNote','Control+Enter');
  assert.ok(Object.values((await stored()).days).some(d=>d.note==='快捷保存'&&d.minutes===start+45));
  await page.keyboard.press('Control+k');
  assert.equal(await page.locator('#quickCommands button:visible').count(),4);
  await page.fill('#siteQuery','log 25');
  assert.equal(await page.locator('#quickCommands button:visible').count(),0);
  await page.keyboard.press('Escape');
  console.log('时长累加、笔记快捷保存和搜索入口通过');
  await page.evaluate(()=>{
    const view=document.querySelector('#view-records');
    Object.defineProperty(view,'innerHTML',{configurable:true,set(_value){
      delete this.innerHTML;
      throw Error('test-secret');
    }});
  });
  await go('records');
  await page.waitForSelector('#view-records [role=alert]');
  assert.doesNotMatch(await page.textContent('#view-records'),/test-secret/);
  await page.click('#view-records [role=alert] button');
  await page.waitForSelector('#recCount');
  await page.route('**/api/anki',route=>route.fulfill({status:503,json:{}}));
  await go('annual');
  assert.equal(await page.locator('#nav [data-nav=annual]').count(),0);
  await page.waitForSelector('#nav [data-nav=analytics].on');
  await page.waitForSelector('#view-annual [data-retry=anki]:enabled');
  assert.equal(await page.locator('#view-annual [data-retry=health]').count(),0);
  await page.unroute('**/api/anki');
  await page.click('#view-annual [data-retry=anki]');
  await page.waitForSelector('#view-annual [data-retry=anki]',{state:'detached'});
  await page.click('#view-annual a[href="#/analytics"]');
  await page.waitForSelector('#view-analytics.on');
  console.log('视图异常隔离、重试、年度路由与侧栏高亮通过');
  await go('settings');
  await page.waitForSelector('#storageStatsBody .kv');
  assert.ok(calls.includes('/api/backup?summary=1')&&!calls.includes('/api/backup'));
  assert.ok(!calls.includes('/api/study?removeCards'));
  await page.fill('#setTarget','2028-04-08');
  await page.click('[data-act=save-settings]');
  assert.equal((await stored()).settings.studyPlan.examDate,'2028-04-08');
  await go('plan');
  await page.click('[data-plan-tab=settings]');
  await page.fill('[data-plan-set=examDate]','2028-04-09');
  await page.click('#planSave');
  assert.equal((await stored()).settings.targetDate,'2028-04-09');
  await go('exam');
  await page.click('#examDate');
  assert.equal(await page.inputValue('#examWhen'),'2028-04-09');
  await page.fill('#examWhen','');
  await page.click('#modalFoot [data-act=modal-ok]');
  const settings=(await stored()).settings;
  assert.equal(settings.targetDate,'');
  assert.equal(settings.studyPlan.examDate,'');
  console.log('摘要请求、按需清理和三处考试日期同步通过');
  await go('courses');
  const focus=page.locator('.is-next [data-ep-timer]').first();
  const id=await focus.getAttribute('data-ep-timer');
  await page.locator('.is-next .ep-t').first().click();
  const note=page.locator('.ep-note-input').first();
  await note.fill('课时笔记测试');
  await note.press('Control+Enter');
  assert.equal((await stored()).courses.flatMap(c=>c.episodes).find(ep=>ep.id===id).note,'课时笔记测试');
  await focus.click();
  const timer=await page.evaluate(()=>JSON.parse(localStorage.getItem('java-learning-tracker/v1/focus')));
  assert.ok(timer.courseId&&timer.episodeId===id&&timer.minutes===25);
  console.log('下一节直接启动关联专注通过');
  for(const view of ['today','courses','exam','plan','records','analytics','annual','mistakes','anki','health','weread','settings','obsidian','library','algo']){
    await go(view);
    for(const theme of ['dark','light']){
      await page.evaluate(t=>{document.documentElement.dataset.theme=t;},theme);
      for(const width of [320,390,768,820,821,1280,1920]){
        await page.setViewportSize({width,height:840});
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),view+' '+theme+' '+width);
      }
      const contrast=await page.evaluate(()=>{
        const rgb=value=>value.match(/[\d.]+/g).map(Number);
        const luminance=channels=>{
          const [r,g,b]=channels.slice(0,3).map(n=>n/255).map(v=>v<.04045?v/12.92:((v+.055)/1.055)**2.4);
          return .2126*r+.7152*g+.0722*b;
        };
        const background=el=>{
          if(!el)return [255,255,255];
          const [r,g,b,a=1]=rgb(getComputedStyle(el).backgroundColor);
          if(a===1)return [r,g,b];
          const base=background(el.parentElement);
          return [r,g,b].map((v,i)=>v*a+base[i]*(1-a));
        };
        return Math.min(...Array.from(document.querySelectorAll('.view.on h1,.view.on .chart text,.view.on .chart [data-point],.view.on .anki-trend em')).map(el=>{
          const css=getComputedStyle(el),fg=el instanceof SVGElement?(css.fill==='none'?css.stroke:css.fill):el.tagName==='EM'?css.backgroundColor:css.color;
          const a=luminance(rgb(fg)),b=luminance(background(el.tagName==='EM'?el.parentElement:el));
          return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
        }));
      });
      assert.ok(contrast>=4.5,view+' '+theme+' '+contrast);
    }
  }
  await go('today');
  await page.route('**/api/study',route=>route.request().method()==='POST'?route.fulfill({status:413,json:{}}):route.continue());
  await page.click('[data-act=pick-min][data-min="15"]');
  await page.waitForSelector('#storageWarning:visible');
  await page.click('#dismissStorage');
  assert.equal(await page.isVisible('#storageWarning'),false);
  assert.equal(Number(await page.inputValue('#logMinutes')),start+60);
  await page.evaluate(()=>window.dispatchEvent(new PromiseRejectionEvent('unhandledrejection',{
    promise:Promise.resolve(),reason:Error('Failed to fetch dynamically imported module')
  })));
  await page.waitForSelector('#updateSite button');
  assert.deepEqual(errors,[]);
  console.log('15 页双主题、标题与图表对比度、210 个宽度组合、CSP 通过');
}finally{await browser.close();server.close();}
