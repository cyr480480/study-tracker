// 仅在本机运行：用 Playwright 驱动本机 Chrome/Edge，两个浏览器上下文共用测试账号和内存数据库。
import {chromium} from 'playwright-core';
import {createServer} from 'node:http';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import worker from '../dist/server/index.js';
import {fixture} from './db.mjs';

const env=fixture(), errors=[];
const server=createServer(async(req,res)=>{
  const body=[];
  for await (const part of req) body.push(part);
  const request=new Request(origin+req.url,{method:req.method,headers:{
    ...req.headers,'oai-authenticated-user-id':'test-account'
  },body:body.length?Buffer.concat(body):undefined});
  const out=await worker.fetch(request,env);
  res.writeHead(out.status,Object.fromEntries(out.headers));
  res.end(Buffer.from(await out.arrayBuffer()));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const chrome=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(fs.existsSync);
assert.ok(chrome,'未找到本机 Chrome 或 Edge');
const browser=await chromium.launch({executablePath:chrome,headless:true});

async function device(mobile,restricted=false){
  const context=await browser.newContext({
    viewport:mobile?{width:390,height:844}:{width:1280,height:900},
    isMobile:mobile,hasTouch:mobile,deviceScaleFactor:1,acceptDownloads:true
  });
  if(restricted)await context.addInitScript(()=>{
    const deny=()=>{throw new DOMException('denied','SecurityError')};
    Object.defineProperty(window,'indexedDB',{get:deny});
    Object.defineProperty(navigator,'locks',{get:deny});
  });
  const page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.stack||String(error)));
  page.on('console',message=>{
    if(message.type()!=='error')return;
    const text=message.text();
    if(!/favicon|ERR_NAME_NOT_RESOLVED|ERR_INTERNET|Failed to load resource/.test(text))errors.push(text);
  });
  const evaluate=async expression=>{
    try { return await page.evaluate(expression); }
    catch(error){ throw new Error('evaluate failed: '+expression+' → '+error.message); }
  };
  async function until(expr){
    for(let i=0;i<80;i++){
      if(await evaluate(expr))return;
      await wait(100);
    }
    throw Error(expr+' failed: '+await evaluate("document.getElementById('cloudLabel')?.textContent")+' '+errors.join(','));
  }
  await page.goto(origin+'/#/today');
  const synced=()=>until("document.querySelector('#cloudPanel')?.dataset.status==='ok'");
  await synced();
  return {
    page,context,evaluate,until,synced,
    click:id=>evaluate("document.getElementById('"+id+"').click()"),
    offline:async offline=>{await context.setOffline(offline);},
    save:(field,value,action)=>evaluate("(()=>{const input=document.getElementById('"+field+"');input.value="+JSON.stringify(value)+";input.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('[data-act="+action+"]').click()})()")
  };
}

try {
  const pc=await device(false,true);
  assert.match(await pc.evaluate("document.querySelector('#cloudLabel').textContent"),/等待首次保存/);
  await pc.save('logNote','电脑笔记','save-note');
  await pc.synced();
  const phone=await device(true);
  assert.equal(await phone.evaluate("document.querySelector('#logNote').value"),'电脑笔记');
  assert.ok(await phone.evaluate('document.documentElement.scrollWidth<=innerWidth'));
  const initialJs=await phone.evaluate("[...new Set(performance.getEntriesByType('resource').filter(r=>r.name.includes('/js/')).map(r=>r.name.split('/').pop()))]");
  assert.ok(initialJs.length<=3 || !initialJs.includes('hot-lessons.js'), '首屏应按需加载题解：'+initialJs.join(','));
  assert.ok(await phone.evaluate("document.getElementById('quickTime').getBoundingClientRect().bottom<innerHeight && document.elementFromPoint(innerWidth-35,innerHeight-26).id==='morePages'"));
  env.sql.prepare('INSERT INTO health_days VALUES(?,?,?,?)').run('test-account','2026-12-22',Date.now(),JSON.stringify({sleep:26400,score:82,rhr:55,hrv:52,steps:3200,training:'RECOVERY',report:'睡眠 7.3 小时。<b>原文</b>',reportedAt:Date.now()}));
  env.sql.prepare('INSERT INTO health_days VALUES(?,?,?,?)').run('test-account','2026-12-21',Date.now(),JSON.stringify({sleep:22000}));
  env.sql.prepare('INSERT INTO anki_stats VALUES(?,?,?)').run('test-account',1,JSON.stringify({collected:1,decks:[
    {path:['Java','集合'],counts:[20,2,3,0,1,0],days:[['2026-12-16',2,13500,1,1,1,0],['2026-12-17',1,5000,0,0,1,0]]},
    {path:['其他'],counts:[2,0,1,0,0,0],days:[]}]}));
  for(const route of ['anki','courses','exam','algo','records','health','library','weread','obsidian','settings','today']){
    await phone.evaluate("location.hash='#/"+route+"'");
    await phone.until("document.querySelector('.view.on').id==='view-"+route+"'");
    if(route==='anki'){
      await phone.until("document.querySelector('#ankiDecks')?.textContent.includes('Java')");
      await phone.evaluate("document.querySelector('#ankiDecks button').click()");
      await phone.until("document.querySelector('#ankiDecks')?.textContent.includes('集合')");
      await phone.evaluate("document.querySelector('#ankiDate').value='2026-12-16'; document.querySelector('#ankiDate').dispatchEvent(new Event('change',{bubbles:true}))");
      await phone.until("document.querySelector('#ankiBody').textContent.includes('3 次') && document.querySelector('#ankiBody').textContent.includes('14 秒')");
      await phone.evaluate("document.querySelector('#ankiSearch').value='其他';document.querySelector('#ankiSearch').dispatchEvent(new Event('input',{bubbles:true}))");
      await phone.until("document.querySelector('#ankiDecks').textContent.includes('其他')");
    }
    if(route==='health'){
      // 首页可能已缓存插入夹具前的空快照。
      await phone.until("!!document.querySelector('#healthRefresh:enabled')");
      await phone.click('healthRefresh');
      await phone.until("document.querySelector('.health-hours')?.textContent.includes('7 小时 20 分')");
      await phone.until("document.querySelector('.report-text')?.textContent.includes('<b>原文</b>')");
      await phone.evaluate("document.querySelector('[data-health-day=\"2026-12-21\"]').click()");
      await phone.until("document.querySelector('.daily-report')?.textContent.includes('没有保存日报')");
      await phone.evaluate("const el=document.querySelector('#healthDate');el.value='2026-12-22';el.dispatchEvent(new Event('change',{bubbles:true}))");
      await phone.until("document.querySelector('.report-text')?.textContent.includes('睡眠 7.3')");
      await phone.evaluate("document.querySelector('[data-length=\"30\"]').click();document.querySelector('[data-metric=hrv]').click()");
      assert.equal(await phone.evaluate("document.querySelectorAll('[data-health-day]').length"),30);
    }
    assert.ok(await phone.evaluate('document.documentElement.scrollWidth<=innerWidth'),route);
  }
  console.log('手机 11 页宽度、健康页睡眠与 HRV 趋势、底栏及按需加载正常');
  console.log('电脑保存 → 新手机自动拉取，空白设备没有覆盖云端');
  await phone.offline(true);
  await phone.save('logMinutes','42','save-log');
  await phone.until("document.getElementById('cloudLabel').textContent.includes('离线')");
  await pc.save('logNote','电脑更新','save-note');
  await pc.synced();
  await phone.offline(false);
  await phone.synced();
  await pc.evaluate("dispatchEvent(new Event('focus'))");
  await pc.until("document.getElementById('logMinutes').value==='42'");
  assert.equal(await phone.evaluate("document.getElementById('logNote').value"),'电脑更新');
  console.log('手机断网记录时长，电脑更新笔记，重连自动合并并双向同步');
  await phone.offline(true);
  await phone.save('logNote','手机冲突版本','save-note');
  await pc.save('logNote','电脑冲突版本','save-note');
  await pc.synced();
  await phone.offline(false);
  await phone.until("!document.getElementById('cloudChoices').hidden");
  assert.match(await phone.evaluate("document.getElementById('cloudDiff').textContent"),/手机冲突版本.*电脑冲突版本/s);
  await phone.page.locator('#cloudDiff select').first().selectOption('manual');
  await phone.page.locator('#cloudDiff textarea').first().fill('手机冲突版本');
  await phone.page.locator('#cloudDiff summary').first().click();
  await phone.until("document.querySelector('#cloudDiff pre').textContent.includes('手机冲突版本')");
  assert.match(await phone.page.locator('#cloudDiff pre').first().innerText(),/手机冲突版本/);
  await phone.click('useFields');
  await phone.synced();
  await pc.click('syncNow');
  await pc.until("document.getElementById('logNote').value==='手机冲突版本'");
  console.log('同一笔记并发编辑 → 展示两份内容 → 选择后同步');
  await phone.evaluate("location.hash='#/settings'");
  await phone.until("document.querySelector('#oldConflict')?.hidden===false");
  await phone.evaluate("location.hash='#/algo'");
  await phone.until("!!document.querySelector('#algoSet')");
  await phone.evaluate("(()=>{const sel=document.querySelector('#algoSet');sel.value='hot100';sel.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('[data-act=hot-solve]').click()})()");
  await phone.synced();
  await pc.click('syncNow');
  await pc.until("JSON.parse(localStorage.getItem('java-learning-tracker/v1')).algo.problems[0]?.attempts===1");
  console.log('手机 Hot 100 练习记录 → 电脑');
  await phone.evaluate("document.querySelector('[data-act=hot-doc]').click()");
  await phone.until("!!document.querySelector('.hot-preview')");
  await phone.evaluate("location.hash='#/today'");
  await wait(250);
  await pc.save('logNote','打开题解也同步','save-note');
  await pc.synced();
  await phone.click('syncNow');
  await phone.until("document.getElementById('logNote').value==='打开题解也同步'");
  await phone.evaluate("(()=>{const el=document.getElementById('logNote');el.value='测试草稿';el.dispatchEvent(new Event('input',{bubbles:true}));location.hash='#/records'})()");
  await wait(250);
  await pc.save('logNote','手机冲突版本','save-note');
  await pc.synced();
  await phone.click('syncNow');
  await phone.synced();
  await phone.evaluate("location.hash='#/today'");
  await wait(200);
  await phone.evaluate("setTimeout(()=>location.reload(),20)");
  await wait(1100);
  await phone.until("document.getElementById('logNote')?.value==='测试草稿'");
  await phone.evaluate("document.querySelector('[data-act=save-note]').click()");
  await phone.until("!!document.getElementById('dropDraft')");
  await phone.click('dropDraft');
  assert.equal(await phone.evaluate("document.getElementById('logNote').value"),'手机冲突版本');
  console.log('只读题解不阻塞、草稿刷新恢复、跨端更新需核对');
  await phone.evaluate("document.getElementById('taskTitle').value='背单词';document.querySelector('#addTask').requestSubmit();document.querySelector('.plan-task input').click()");
  await phone.synced();
  await pc.click('syncNow');
  await pc.until("document.querySelector('.plan-task input')?.checked");
  await phone.evaluate("document.querySelector('[data-focus=start]').click();document.querySelector('[data-focus=toggle]').click();document.querySelector('[data-focus=toggle]').click()");
  await phone.evaluate("(()=>{const k='java-learning-tracker/v1/focus',t=JSON.parse(localStorage.getItem(k));t.start-=120000;localStorage.setItem(k,JSON.stringify(t));document.querySelector('[data-focus=finish]').click()})()");
  await phone.synced();
  assert.equal(await phone.evaluate("document.getElementById('logMinutes').value"),'44');
  console.log('任务同步、专注暂停继续及累计用时通过');
  await phone.click('morePages');
  await phone.evaluate("document.querySelector('.mobile-links a[href=\"#/settings\"]').click()");
  await phone.until("!!document.querySelector('#historyList')");
  await phone.click('historyList');
  await phone.until("!!document.querySelector('[data-version]')");
  await phone.evaluate("document.querySelector('[data-version]').click()");
  await phone.until("!!document.getElementById('historyDownload')");
  await phone.evaluate("document.querySelector('#modalFoot [data-act=modal-ok]').click()");
  await phone.synced();
  await pc.click('syncNow');
  await pc.until("document.getElementById('logMinutes').value==='42'");
  console.log('手机恢复云端历史 → 电脑收到恢复版本');
  await phone.evaluate("location.hash='#/today'");
  await phone.until("document.querySelector('#view-today.on [data-focus=start]')!==null");
  await phone.evaluate("(()=>{document.querySelector('[data-focus=start]').click(); const k='java-learning-tracker/v1/focus',t=JSON.parse(localStorage.getItem(k));t.start-=26*60000;localStorage.setItem(k,JSON.stringify(t))})()");
  await phone.until("document.getElementById('logMinutes').value==='67'");
  await phone.synced();
  await phone.until("!!document.querySelector('#modal.on #reflection')");
  await phone.evaluate("document.querySelector('#modalFoot [data-act=modal-ok]').click()");
  await phone.synced();
  console.log('倒计时到点自动累计 25 分钟');
  const record={schema:2,courses:[{id:'from-old',title:'旧课',episodes:[{id:'e',title:'第1课',done:true}]}],
    resources:[],algo:{problems:[]},days:{'2020-01-01':{minutes:42,note:'历史'}}};
  await phone.evaluate("location.hash='#/settings'");
  await phone.until("!!document.querySelector('#mergeFile')");
  await phone.evaluate("document.querySelector('.settings-compat summary').click()");
  await phone.evaluate(`(()=>{
    const dt=new DataTransfer();
    dt.items.add(new File([${JSON.stringify(JSON.stringify(record))}],'backup.json',{type:'application/json'}));
    const input=document.querySelector('#mergeFile');
    input.files=dt.files;
    input.dispatchEvent(new Event('change',{bubbles:true}));
  })()`);
  await phone.until("document.querySelector('#modalTitle').textContent==='合并本地学习记录'");
  await phone.evaluate("document.querySelector('#modalFoot [data-act=modal-ok]').click()");
  await phone.synced();
  await pc.click('syncNow');
  await pc.until("JSON.parse(localStorage.getItem('java-learning-tracker/v1')).courses[0]?.id==='from-old'");
  const merged=await pc.evaluate("JSON.parse(localStorage.getItem('java-learning-tracker/v1'))");
  assert.equal(merged.days['2020-01-01'].note,'历史');
  assert.equal(merged.algo.problems[0].attempts,1);
  assert.ok(Object.values(merged.days).some(d=>d.note==='手机冲突版本'));
  console.log('备份合并保留已有刷题和笔记，禁用 IndexedDB 和 Web Locks 的电脑收到旧课');
  const go=async route=>{
    await phone.evaluate("location.hash='#/"+route+"'");
    await wait(240);
  };
  const click=selector=>phone.evaluate("document.querySelector("+JSON.stringify(selector)+").click()");
  const type=async (id,val)=>phone.evaluate("(()=>{const el=document.getElementById('"+id+"');el.value="+JSON.stringify(val)+";el.dispatchEvent(new Event('input',{bubbles:true}))})()");
  const ok=()=>click('#modalFoot [data-act=modal-ok]');
  await go('algo');
  await phone.evaluate("(()=>{const sel=document.querySelector('#algoSet');sel.value='hot100';sel.dispatchEvent(new Event('change',{bubbles:true}))})()");
  await type('hotFind','反转链表');
  assert.ok(await phone.evaluate("document.querySelectorAll('.hot-item:not([hidden])').length===1"));
  await click('.hot-item:not([hidden]) [data-train-hot]');
  await type('runReason','遗漏保存后继节点');
  await type('runCode','return pre;');
  await type('runTime','12');
  await type('runResult','看提示');
  await ok();
  await phone.synced();
  await pc.click('syncNow');
  await pc.until("JSON.parse(localStorage.getItem('java-learning-tracker/v1')).algo.problems.some(p=>p.training?.[0]?.minutes===12)");
  await click('[data-draw=weak]');
  await phone.until("document.querySelector('#modal.on #runTime')!==null");
  await click('#modalFoot [data-act=close-modal]');
  await go('exam?subject=english');
  await phone.click('newExamLog');
  await type('elTitle','模拟阅读训练');
  await type('elWords','80');
  await type('elMinutes','38');
  await type('elTotal','5');
  await type('elCorrect','4');
  await type('elScore','85');
  await ok();
  await phone.synced();
  assert.ok(await phone.evaluate("document.querySelector('.exam-journal').textContent.includes('80%')"));
  await phone.click('examPlan');
  await type('examTask','回顾错词');
  await ok();
  await phone.synced();
  await go('exam?subject=408');
  await phone.click('newExamLog');
  await type('elTitle','进程与线程');
  await type('elKind','错题');
  await type('elTopic','操作系统');
  await ok();
  await phone.synced();
  await click('[data-log-op=retry]');
  await phone.synced();
  await pc.click('syncNow');
  await pc.until("JSON.parse(localStorage.getItem('java-learning-tracker/v1')).examLogs.some(e=>e.retries===1)");
  await go('records');
  await phone.until("document.querySelector('#view-records .heat-wrap')&&!!document.querySelector('#recCount')");
  await go('analytics');
  await phone.until("Array.from(document.querySelectorAll('#view-analytics .an-bars [title]')).some(el=>el.title==='英语 38 分钟')");
  for(const period of ['weekly','monthly']){
    await click('[data-an-sum="'+period+'"]');
    await phone.until("!!document.querySelector('#view-analytics .an-summary pre')?.textContent");
  }
  await phone.click('siteSearch');
  await type('siteQuery','遗漏保存后继节点');
  await click('.study-hit');
  await phone.until("document.querySelector('#view-algo.on .ar-history')?.textContent.includes('return pre;')");
  assert.ok(await phone.evaluate("document.documentElement.scrollWidth<=innerWidth"));
  await phone.until("navigator.serviceWorker.getRegistration().then(reg=>!!reg?.active)");
  console.log('Hot 100 检索和专项练习、考研周计划和错题、分科统计、周报、跨端搜索及桌面服务注册通过');
  assert.deepEqual(errors,[]);
} finally {
  await browser.close();
  server.close();
}
