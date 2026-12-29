import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {existsSync,readFileSync,readdirSync} from 'node:fs';
import {startServer,mockWeRead,ACCOUNT,buildSeed} from './v19-fixture.mjs';
const executablePath=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const browser=await chromium.launch({executablePath});
const {origin,server}=await startServer();
const errors=[],requests=[];
const page=await browser.newPage({hasTouch:true,viewport:{width:1366,height:860}});
const shot=name=>page.screenshot({path:'dist/screenshots/V20-'+name+'.png'});
const press=key=>page.keyboard.press(key);
const goto=async name=>{await page.goto(origin+'/#/'+name);await page.waitForSelector('#view-'+name+'.on');};
page.setDefaultTimeout(6000);
page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
page.on('request',r=>requests.push(r.url()));
page.on('dialog',d=>{errors.push(d.message());d.dismiss();});
try{
  for(const f of readdirSync('web/js',{recursive:true}).filter(f=>f.endsWith('.js')))assert.doesNotMatch(readFileSync('web/js/'+f,'utf8'),/\b(?:prompt|confirm)\s*\(/);
  const state=buildSeed();
  for(const course of state.courses)course.episodes[1].doneAt='2026-01-01';
  state.courses[1].episodes[9].mastery='fuzzy';
  for(const [i,m] of state.mistakes.entries()){
    m.wrongCount=4-i;
    m.wrongCount=Math.max(0,m.wrongCount);
    m.answer='$\\lim_{x\\to 0}\\frac{\\sin x}{x}=1$\n\n$$\\int_0^1 x^2\\,dx$$\n\n$<img onerror=alert(1)>$';
    m.analysis='~~~java\nclass Sum { int n = 3; String name = "sum"; // 累加\n}\n~~~'.replaceAll('~~~',String.fromCharCode(96).repeat(3));
  }
  state.settings.studyPlan.restDays=[0,1,2,3,4,5,6];
  const result=await fetch(origin+'/api/study',{method:'PUT',headers:{'Content-Type':'application/json','X-Study-Account':ACCOUNT},body:JSON.stringify({revision:1,state})});
  assert.equal(result.status,200);
  await mockWeRead(page);
  await goto('today');
  assert.ok(!requests.some(u=>u.includes('/katex/')));
  const title=await page.title();
  assert.match(await page.locator('#view-today .sub').first().innerText(),/计划休息日/);
  await page.locator('#dailyReview').scrollIntoViewIfNeeded();
  await shot('每日回顾');
  console.log('daily',await page.locator('#dailyReview').innerText());
  await page.click('#recallNext');
  await page.click('[data-recall="0"]');
  await page.waitForSelector('#view-courses.on .ep-wrap.open');
  await goto('today');
  await press('Control+k');
  await page.waitForSelector('#siteResults [data-hit]');
  await shot('命令面板');
  await page.fill('#siteQuery','>正计时');
  await press('Enter');
  await page.waitForSelector('[data-focus=toggle]');
  await page.waitForFunction(()=>document.title.startsWith('⏱')&&document.querySelector('#focusTime').textContent!=='00:00');
  await shot('正计时');
  if(await page.locator('[data-focus=pip]').count()){
    await page.click('[data-focus=pip]');
    await page.waitForFunction(()=>window.documentPictureInPicture?.window?.document.querySelector('#pause'));
    await page.evaluate(()=>window.documentPictureInPicture.window.document.querySelector('#pause').click());
    assert.ok((await page.title()).startsWith('⏸'));
    const pip=page.context().pages().find(p=>p!==page);
    if(pip)await pip.setViewportSize({width:320,height:196});
    if(pip)await pip.screenshot({path:'dist/screenshots/V20-悬浮窗.png'});
    await page.evaluate(()=>window.documentPictureInPicture.window.close());
    console.log('PASS PiP',!!pip);
  }else{console.log('UNVERIFIED PiP');await page.click('[data-focus=toggle]');}
  await page.reload();await page.waitForFunction(()=>document.title.startsWith('⏸'));
  async function cancel(){
    await page.click('[data-focus=cancel]');await page.click('#modal.on [data-act=modal-ok]');
    assert.equal(await page.title(),title);
  }
  await cancel();
  await page.selectOption('#duration','25');await page.click('[data-focus=start]');
  await page.reload();await page.waitForFunction(()=>/^⏱ (24|25):/.test(document.title));await cancel();
  console.log('PASS timers');
  await press('Control+k');await page.fill('#siteQuery','>错题');await press('Enter');

  await page.waitForSelector('#reviewProgress');
  await shot('连续复习');
  await press('Space');await page.waitForSelector('#msReviewPanel .katex');
  assert.equal(await page.locator('#msReviewPanel img').count(),0);
  assert.ok(requests.filter(u=>u.includes('/katex/')).every(u=>u.startsWith(origin)));
  await page.locator('.tok-keyword').last().scrollIntoViewIfNeeded();
  for(const theme of ['dark','light']){
    const ratios=await checkContrast(theme);
    console.log(theme,JSON.stringify(ratios));
    assert.ok(ratios.every(x=>x.ratio>=4.5));
    await shot('公式代码-'+theme);
  }
  await press('1');await press('z');
  assert.equal(await page.locator('#reviewProgress').getAttribute('value'),'0');
  for(let i=0;i<12&&await page.locator('#reviewProgress').count();i++){
    await press(i%2?'Enter':'Space');
    await press(String(i%4+1));
  }
  await page.waitForSelector('#queueSummary');await shot('汇总');await press('z');
  await page.waitForSelector('#reviewProgress');await press('Escape');
  console.log('PASS review');
  await goto('courses');
  const list=page.locator('#view-courses .ep-list[data-cid="c-500"]');
  const controls=list.locator('..').locator('.ep-controls');
  assert.equal(await list.locator('.ep').count(),520);
  assert.equal(await list.getAttribute('data-fold'),'true');
  await controls.locator('[data-ep-mode=next]').click();
  await page.waitForTimeout(800);
  await shot('大课');
  const times=await controls.evaluate(bar=>['pending','notes','review','all','fold','fold'].map(mode=>{
    const t=performance.now();
    bar.querySelector('[data-ep-mode='+mode+']').click();
    const count=[...bar.closest('.chapters').querySelectorAll('.ep-wrap')].filter(row=>row.offsetHeight).length;
    return [mode,count,performance.now()-t];
  }));
  console.log('course timings',times);
  assert.deepEqual(times.slice(0,3).map(r=>r[1]),[287,1,1]);
  for(const width of [320,360,375,390,412,430,480,560,640,720,768,820,821,860,960,1024,1093,1280,1366,1440,1920]){
    await page.setViewportSize({width,height:844});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'width '+width);
    if(width===390){
      await controls.locator('[data-ep-mode=next]').click();await page.waitForTimeout(700);
      await shot('手机390');
      const sizes=await list.locator('.is-next .chk-wrap,.is-next .icon-btn').evaluateAll(a=>a.map(b=>[b.offsetWidth,b.offsetHeight]));
      console.log('touch sizes',sizes);assert.ok(sizes.length>=4&&sizes.flat().every(n=>n>=36));
    }
  }
  await page.setViewportSize({width:1100,height:610});
  await page.click('[data-act="side-toggle"]');
  await press('Tab');
  await page.locator('#nav [data-nav=health]').focus();
  await page.evaluate(()=>document.querySelector('#nav').dispatchEvent(new Event('scroll')));
  assert.equal(await page.locator('.nav-tooltip:visible').innerText(),'健康');
  console.log('PASS courses and nav');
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

  await goto('settings');
  await page.waitForSelector('#snapshotSize progress');
  await page.selectOption('#setReviewMode','fsrs');
  await page.check('#setFuzz');
  await page.click('#saveReviewSettings');
  await page.reload();
  await page.waitForSelector('#setFuzz:checked');
  await goto('mistakes');
  await page.click('#msQueue');
  await page.waitForSelector('#reviewProgress');
  await press('Space');await press('3');await press('z');
  assert.equal(await page.locator('#reviewProgress').getAttribute('value'),'0');
  await press('Escape');
  await goto('algo');
  await page.click('.topic-progress summary');
  await page.click('[data-train]');
  await page.click('[data-limit="35"]');await page.fill('#runCode','int x;');
  await press('Tab');
  assert.equal(await page.inputValue('#runCode'),'int x;    ');
  await page.click('#stopPractice');
  assert.equal(await page.inputValue('#runTime'),'1');
  await shot('自测');
  await press('Escape');
  assert.equal((await page.evaluate(async()=>await (await fetch('/manifest.webmanifest')).json())).shortcuts.length,4);
  assert.deepEqual(errors,[]);
  console.log('PASS V20');
}finally{await browser.close();server.close();}
    async function checkContrast(theme) {
      await page.evaluate(t => { document.documentElement.setAttribute('data-theme', t); }, theme);
      await page.waitForTimeout(120);
      return page.evaluate(() => {
        const parse = c => {
          const m = (c.match(/\d+(\.\d+)?/g) || [0, 0, 0]).map(Number);
          return [m[0] || 0, m[1] || 0, m[2] || 0, m.length >= 4 ? m[3] : 1];
        };
        const blend = (fg, bg) => {
          const a = fg[3];
          return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a), 1];
        };
        const lum = ([r, g, b]) => {
          const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
          return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
        };
        const ratio = (c1, c2) => { const l1 = lum(c1), l2 = lum(c2); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
        const effectiveBg = el => {
          const stack = [];
          let cur = el;
          while (cur && cur !== document.documentElement) {
            const bg = getComputedStyle(cur).backgroundColor;
            if (bg && bg !== 'transparent') {
              const p = parse(bg);
              if (p[3] > 0) stack.push(p);
            }
            cur = cur.parentElement;
          }
          let out = parse(getComputedStyle(document.body).backgroundColor);
          for (let i = stack.length - 1; i >= 0; i--) out = blend(stack[i], out);
          return out;
        };
        const targets = [
          ...['keyword','type','string','number','comment'].map(k=>[k,document.querySelector('#msReviewPanel .tok-'+k)]),
          ['标题', document.querySelector('#view-today h1')],
          ['统计数值', document.querySelector('#view-today .stat .v')],
          ['主按钮', document.querySelector('#quickTime')],
          ['侧栏导航', document.querySelector('#nav a.on')],
          ...['#view-today .stat .s','.nav-sec-toggle','#backupTime','.topbar-date','#view-today .sub'].map(selector=>[selector,document.querySelector(selector)])
        ];
        return targets.map(([name, el]) => {
          const cs = getComputedStyle(el);
          const bg = effectiveBg(el);
          const fg = blend(parse(cs.color), bg);
          return { name, ratio: +ratio(fg, bg).toFixed(2) };
        });
      });
    }
