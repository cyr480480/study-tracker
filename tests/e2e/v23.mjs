import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright-core';
import {startServer,ACCOUNT} from '../v19-fixture.mjs';
import {client,baseState} from '../v182-helpers.mjs';
import {todayStr,shiftDay} from '../../web/js/core/util.js';
const executablePath=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const {env,server,origin}=await startServer({empty:true});
const browser=await chromium.launch({executablePath}),page=await browser.newPage({serviceWorkers:'block'}),errors=[];
page.setDefaultTimeout(10000);
page.on('console',m=>{if(/content security policy/i.test(m.text()))errors.push(m.text());});
page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
const go=async v=>{
  await page.evaluate(name=>{location.hash='#/'+name;},v);await page.waitForSelector('#view-'+v+'.on');
};
const stored=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('java-learning-tracker/v1')));
const ok='#modal.on [data-act="modal-ok"]';
const day=todayStr();
try{
  const days={};
  for(let i=0;i<9;i++){
    const date=shiftDay(day,-i);
    days[date]={minutes:30+i,episodes:[],problems:[],focusSessions:[{id:'s'+i,minutes:30,subject:'math'}]};
    env.sql.prepare('INSERT OR REPLACE INTO health_days VALUES(?,?,?,?)').run(ACCOUNT,date,Date.now(),JSON.stringify({sleep:i?28800:18000,hrv:52,score:80,steps:123}));
  }
  const snapshot={collected:Date.now(),decks:[{path:['a'],counts:[0,0,1,0,0,0],days:Object.keys(days).map(d=>[d,1,100,1,0,0,0])}],leeches:[{deckPath:'a',title:'卡片摘要',reps:20,lapses:6,ivl:2}]};
  env.sql.prepare('INSERT OR REPLACE INTO anki_stats VALUES(?,?,?)').run(ACCOUNT,snapshot.collected,JSON.stringify(snapshot));
  await client(env).putStudy(ACCOUNT,baseState({days,settings:{studyPlan:{studyDaysPerWeek:7,weekdayMinutes:100,weekendMinutes:100}},
    mistakes:[{id:'m',title:'二叉树',subject:'408',wrongCount:1,tags:['动态规划'],note:'原笔记',createdAt:Date.now()}]}),1);
  await page.addInitScript(()=>{
    const files={'错题':'---\ntype: 学习打卡/错题\nsource_id: "m"\n---\n<!-- STUDY-TRACKER:START -->\n题目\n<!-- STUDY-TRACKER:END -->\n补充内容',
      '收件箱':'---\ntype: 学习打卡/错题\ntitle: 收件箱导入\n---\n## 题目\n新的题目'};
    window.showDirectoryPicker=async()=>({name:'测试仓库',getDirectoryHandle:async()=>({
      getDirectoryHandle:async name=>({async *values(){
        if(files[name])yield {kind:'file',name:'笔记.md',getFile:async()=>new File([files[name]],'笔记.md')};
      }})
    })});
  });
  await page.goto(origin+'/#/today');
  await page.click('#view-today [data-light]');
  assert.equal((await stored()).settings.studyPlan.specialDays[day],65);
  await page.keyboard.press('g');await page.keyboard.press('p');await page.waitForSelector('#view-plan.on');
  await page.waitForSelector('#view-plan .plan-item:has-text("到期错题复习")');
  await page.keyboard.press('?');await page.waitForSelector('#modal.on :has-text("快捷键速查")');await page.keyboard.press('Escape');
  for(const q of ['+ 今日任务 @math','log 15 补记','m 快速题 #图']){
    await page.keyboard.press('Control+k');await page.fill('#siteQuery',q);await page.click('[data-execute]');
  }
  const st=await stored();assert.equal(st.tasks[0].subject,'math');assert.equal(st.days[day].minutes,45);assert.equal(st.mistakes.at(-1).title,'快速题');
  await page.keyboard.press('Control+k');await page.fill('#siteQuery','type:错题 subject:408 ecs');
  await page.waitForSelector('.ms-hit:has-text("二叉树")');await page.keyboard.press('Escape');
  console.log('轻量模式、快捷键、快录及结构化拼音检索通过');
  await go('mistakes');await page.click('#msAdd');await page.click('#modal .smart-note summary');
  await page.fill('#modal .smart-note textarea','## 题目\n测试拆填\n## 正确答案\n答案\n## 解析\n*分析*');
  await page.click('#modal .smart-note button');assert.equal(await page.inputValue('#mfAnswer'),'答案');
  await page.locator('#modal .md-tools').first().locator('button').first().click();
  await page.waitForSelector('#modal .editor-preview:has-text("测试拆填")');await page.keyboard.press('Escape');
  await page.evaluate(()=>{location.hash='#/capture?'+new URLSearchParams({title:'力扣测试',url:'https://leetcode.cn/problems/two-sum/description/',quote:'题目'});});
  await page.waitForSelector('#clipWhere');await page.click(ok);
  assert.equal((await stored()).algo.problems[0].url,'https://leetcode.cn/problems/two-sum/');
  await page.evaluate(()=>{location.hash='#/capture?url=javascript%3Avoid(0)';});
  await page.waitForFunction(()=>location.hash==='#/today');assert.equal(await page.locator('#modal.on').count(),0);
  await go('records');assert.equal(await page.locator('#view-records .heat-grid .col').count(),52);
  await page.selectOption('#heatMode','anki');await page.waitForSelector('#view-records .cell[title*="1 次"]');
  await page.selectOption('#heatYear',day.slice(0,4));await page.waitForFunction(()=>document.querySelectorAll('.heat-grid .col').length>=53);
  await go('obsidian');await page.click('[data-act="obs-pick"]');await page.waitForSelector('[data-act="obs-forget"]');
  await page.click('#obsPull');await page.waitForSelector('[data-pull]');assert.equal((await stored()).mistakes[0].note,'原笔记');
  await page.click(ok);const pulled=(await stored()).mistakes;assert.match(pulled[0].note,/原笔记\n\n补充内容/);assert.equal(pulled.at(-1).title,'收件箱导入');
  await go('anki');
  await page.setViewportSize({width:320,height:820});
  const trend=page.locator('#view-anki .anki-trend');
  assert.equal(await trend.locator('[data-point]').count(),9);
  const colors=await page.locator('#view-anki .anki-legend').evaluateAll(legends=>legends.map(el=>Array.from(el.querySelectorAll('i'),i=>i.style.backgroundColor)));
  assert.equal(colors[1].length,4);
  assert.deepEqual(colors[1],colors[2]);
  assert.equal(await trend.locator('em').last().evaluate(el=>el.style.backgroundColor),colors[1][0]);
  await page.click('#ankiSync');
  await page.waitForSelector('#ankiSyncDialog');
  assert.match(await page.innerText('#ankiSyncDialog'),/anki-cloud-sync/);
  assert.ok(await page.locator('#ankiSyncDialog').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await page.keyboard.press('Escape');
  await page.waitForSelector('#ankiSyncDialog',{state:'detached'});
  const actions=[];
  await page.route('**/api/anki/collect',route=>{
    const {action}=route.request().postDataJSON();
    actions.push(action);
    if(action==='status'){
      snapshot.collected+=1000;
      env.sql.prepare('UPDATE anki_stats SET payload=? WHERE account=?').run(JSON.stringify(snapshot),ACCOUNT);
    }
    return route.fulfill({json:{state:action==='start'?'pending':'success'}});
  });
  await page.click('#ankiSyncConfig');
  await page.fill('#ankiSyncDialog input','github_pat_'+'x'.repeat(50));
  await page.click('#ankiSyncDialog [value=save]');
  await page.waitForSelector('#view-anki [role=status]:has-text("已从官方")');
  await page.click('#ankiSyncConfig');
  await page.click('#ankiSyncDialog [value=remove]');
  await page.waitForSelector('#view-anki [role=status]:has-text("已移除")');
  assert.deepEqual(actions,['start','status','remove']);
  await page.setViewportSize({width:1280,height:820});
  await page.click('[data-leech]');await page.waitForSelector('.ms-detail-title:has-text("卡片摘要")');await page.keyboard.press('Escape');
  console.log('拆填、预览、剪藏、热力图、手写回流、Anki 难卡通过');
  for(const view of ['today','analytics','health','anki','mistakes']){
    await go(view);
    if(view==='mistakes')await page.locator('#view-mistakes summary').first().click();
    const node=page.locator('#view-'+view+' .chart [data-point]').first();
    if(view==='health')await page.waitForSelector('#healthRefresh:enabled');
    await node.waitFor();await node.focus();await page.waitForSelector('.chart-tip:not([hidden])',{state:'attached'});
    await node.evaluate(el=>el.dispatchEvent(new PointerEvent('pointerout',{bubbles:true,pointerType:'mouse'})));
    await page.mouse.move(1,1);
    assert.equal(await page.locator('.chart-tip:not([hidden])').textContent({timeout:2000}),await node.getAttribute('aria-label'),view+' 键盘焦点提示');
    for(const theme of ['dark','light']){
      await page.evaluate(v=>{document.documentElement.dataset.theme=v;},theme);
      const ratio=await node.evaluate(point=>{
        const lum=color=>{
          const rgb=color.match(/\d+/g).slice(0,3).map(n=>Number(n)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
          return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
        };
        const chart=point.closest('.chart');
        return Math.min(...[chart,chart.querySelector('text'),document.querySelector('.chart-tip')].filter(Boolean).map(el=>{
          let box=el;
          while(box.parentElement&&getComputedStyle(box).backgroundColor==='rgba(0, 0, 0, 0)')box=box.parentElement;
          const a=lum(getComputedStyle(el)[el.tagName==='text'?'fill':'color']),b=lum(getComputedStyle(box).backgroundColor);
          return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
        }));
      });
      assert.ok(ratio>=4.5,view+' '+theme+' 对比度 '+ratio);
      for(const width of [320,390,540,768,980,1280,1920]){
        await page.setViewportSize({width,height:820});
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),view+' '+theme+' '+width);
      }
    }
  }
  await page.route('**/test-morph.js',route=>route.fulfill({path:'web/js/ui/morph.js',contentType:'application/javascript'}));
  const patched=await page.evaluate(async()=>{
    const {morph}=await import('/test-morph.js');
    const host=document.createElement('div');document.body.append(host);
    host.innerHTML='<details open id="keep"><input id="field" value="abc"><span data-tex="x" data-math-ready="true">排版</span></details>';
    const original=host.querySelector('input');original.focus();original.setSelectionRange(1,2);
    morph(host,'<p>新增</p><details id="keep"><input id="field" value="新值"><span data-tex="x">x</span></details>');
    const result=[host.querySelector('details').open,original===document.activeElement,original.value,original.selectionStart,host.querySelector('span').textContent];
    host.remove();return result;
  });
  assert.deepEqual(patched,[true,true,'abc',1,'排版']);
  await page.setViewportSize({width:390,height:820});
  await page.click('#msQueue');await page.waitForSelector('#reviewProgress');
  const card=page.locator('#modal .ms-detail');
  const bounds=await card.boundingBox();
  await page.mouse.move(bounds.x+12,bounds.y+14);await page.mouse.down();await page.mouse.move(bounds.x+170,bounds.y+15,{steps:6});await page.mouse.up();
  await page.waitForSelector('#modal [data-ms-rate]');
  const buttons=await page.locator('#modal [data-ms-rate]').evaluateAll(els=>els.map(el=>{const r=el.getBoundingClientRect();return [r.width,r.height,r.top];}));
  assert.equal(buttons.length,4);assert.ok(buttons.every(([w,h,y])=>w>=36&&h>=36&&Math.abs(buttons[0][2]-y)<2));
  assert.deepEqual(errors,[]);
  console.log('图表键盘提示、双主题与窄屏通过');
}catch(e){
  console.error(await page.evaluate(()=>[location.hash,document.querySelector('.view.on')?.textContent.slice(0,180),document.querySelector('#modal.on')?.textContent.slice(0,120)]));
  throw e;
}finally{await browser.close();server.close();}

