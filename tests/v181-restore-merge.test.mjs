import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import {fixture} from './db.mjs';

const root='https://tracker.test';
function state(extra={}){
  return {schema:2,settings:{dailyGoal:3,targetDate:''},courses:[],days:{},resources:[],examLogs:[],tasks:[],mistakes:[],studyPlan:{done:{},order:{},locks:[]},algo:{problems:[],history:[]},...extra};
}
async function putStudy(env,user,st,rev){
  const res=await worker.fetch(new Request(root+'/api/study',{method:'PUT',headers:{'Content-Type':'application/json','X-Study-Account':encodeURIComponent(user),'oai-authenticated-user-id':user},body:JSON.stringify({revision:rev,state:st})}),env);
  return res;
}
const backup=(env,user,path='/api/backup',method='GET',body)=>worker.fetch(new Request(root+path,{method,headers:{'oai-authenticated-user-id':user,'X-Study-Account':encodeURIComponent(user),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}),env);
const getStudy=async(env,user)=>{const r=await backup(env,user);return r.json();};

test('V18.1 P0 合并恢复：保留当前新增、补充备份独有、字段合并、冲突人工选择、重复执行稳定',async()=>{
  const env=fixture();
  // 当前状态：90 天记录、150 课时完成、50 算法题、40 错题；备份：60 天、100 课时、30 算法题、20 错题。
  const current=state({
    settings:{dailyGoal:5,targetDate:'2027-01-10',fsrs:{mode:'fsrs',requestRetention:0.9,maximumInterval:36500}},
    courses:[{id:'c1',title:'课程一',episodes:Array.from({length:150},(_,i)=>({id:'e'+i,title:'课时'+i,done:true,doneAt:'2026-12-01',note:i===0?'手写笔记':''}))}],
    days:Object.fromEntries(Array.from({length:90},(_,i)=>{const d=new Date(Date.UTC(2026,8,1+i)).toISOString().slice(0,10);return [d,{minutes:60,note:'第'+i+'天',episodes:[],problems:[]}];})),
    mistakes:Array.from({length:40},(_,i)=>({id:'m'+i,title:'错题'+i,subject:'math',chapter:'极限',topic:'极限',difficulty:'medium',source:'自测',url:'',tags:['极限'],reasons:['计算错误'],statement:'题目',answer:'答案',myAnswer:'',analysis:'解析',note:i===0?'手动笔记':'',mastery:'learning',favorite:false,archived:false,history:[]})),
    algo:{problems:Array.from({length:50},(_,i)=>({id:'p'+i,title:'题'+i,platform:'leetcode',difficulty:'easy',url:'',status:'doing',tags:['链表'],note:'',attempts:1,firstDone:'2026-10-01',lastAt:'2026-12-01',createdAt:1,statement:'题面',analysis:'',training:[{id:'t'+i,date:'2026-12-01',minutes:10,result:'独立完成',reason:'',code:''}],practiceNotes:[],syncAttempts:[]})),history:[]}
  });
  assert.equal((await putStudy(env,'u',current,0)).status,200);
  // 备份较旧：仅 60 天、100 课时、30 题、20 错题，同时含备份独有的一天/错题/资源
  const backupState=state({
    settings:{dailyGoal:8,targetDate:'2027-01-10',fsrs:{mode:'fixed',requestRetention:0.9,maximumInterval:36500}},
    courses:[{id:'c1',title:'课程一',episodes:Array.from({length:100},(_,i)=>({id:'e'+i,title:'课时'+i,done:true,doneAt:'2026-12-01',note:i===0?'备份旧笔记':''}))}],
    days:Object.fromEntries(Array.from({length:60},(_,i)=>{const d=new Date(Date.UTC(2026,8,1+i)).toISOString().slice(0,10);return [d,{minutes:60,note:'第'+i+'天',episodes:[],problems:[]}];})),
    resources:[{id:'r-backup',title:'备份独有资源',url:'https://example.com/r',cat:'doc',note:'旧备份资源',createdAt:1}],
    mistakes:Array.from({length:20},(_,i)=>({id:'m'+i,title:'错题'+i,subject:'math',chapter:'极限',topic:'极限',difficulty:'medium',source:'自测',url:'',tags:['极限'],reasons:['计算错误'],statement:'题目',answer:'答案',myAnswer:'',analysis:'解析',note:i===0?'备份旧笔记':'',mastery:'learning',favorite:false,archived:false,history:[]})).concat([{id:'m-backup-only',title:'备份独有错题',subject:'math',chapter:'极限',topic:'',difficulty:'medium',source:'自测',url:'',tags:[],reasons:[],statement:'',answer:'',myAnswer:'',analysis:'',note:'',mastery:'learning',favorite:false,archived:false,history:[]}]),
    algo:{problems:Array.from({length:30},(_,i)=>({id:'p'+i,title:'题'+i,platform:'leetcode',difficulty:'easy',url:'',status:'doing',tags:['链表'],note:'',attempts:1,firstDone:'2026-10-01',lastAt:'2026-12-01',createdAt:1,statement:'题面',analysis:'',training:[{id:'t'+i,date:'2026-12-01',minutes:10,result:'独立完成',reason:'',code:''}],practiceNotes:[],syncAttempts:[]})),history:[]}
  });
  const preview=await backup(env,'u','/api/backup/preview','POST',{modules:['study'],mode:'merge',data:{study:{state:backupState}}});
  assert.equal(preview.status,200);
  const pv=await preview.json();
  assert.equal(pv.currentRevision,1);
  assert.ok(pv.study.mergeStats.addedRecords>=2);
  const conflictPaths=pv.study.conflicts.map(c=>c.path);
  assert.ok(conflictPaths.includes('settings.dailyGoal'));
  assert.ok(conflictPaths.includes('settings.fsrs.mode'));
  assert.ok(conflictPaths.includes('courses[c1].episodes[e0].note'));
  assert.ok(conflictPaths.includes('mistakes[m0].note'));
  // 未确认补充记录 + 未解决冲突时必须拒绝
  const missing=await backup(env,'u','/api/backup/restore','POST',{requestId:'merge-1',expectedRevision:1,modules:['study'],mode:'merge',data:{study:{state:backupState}}});
  assert.equal(missing.status,409);
  assert.equal((await missing.json()).error,'conflicts_require_resolution');
  // 人工选择：保留当前手写笔记、只把设置采用备份、补充备份独有记录
  const choices={'settings.dailyGoal':'backup','settings.fsrs.mode':'current','courses[c1].episodes[e0].note':'current','mistakes[m0].note':'current'};
  const payload={requestId:'merge-1',expectedRevision:1,modules:['study'],mode:'merge',data:{study:{state:backupState}},allowAdditions:true,conflictChoices:{...choices,'courses[c1].episodes[e1].done':'current','days.2026-09-01.note':'current'}};
  // 动态补齐预览中的全部冲突路径，保留当前值
  for(const c of pv.study.conflicts)if(!payload.conflictChoices[c.path])payload.conflictChoices[c.path]='current';
  const res=await backup(env,'u','/api/backup/restore','POST',payload);
  assert.equal(res.status,200,await res.clone().text());
  const report=await res.json();
  assert.equal(report.verified,true);assert.equal(report.revision,2);assert.equal(report.counts.study.conflictsResolved,Object.keys(payload.conflictChoices).length);
  const after=await getStudy(env,'u');
  const st=after.modules.study.state;
  assert.equal(st.courses[0].episodes.length,150); // 当前新增课时不丢失
  assert.equal(st.courses[0].episodes[0].note,'手写笔记'); // 个人笔记冲突选择当前
  assert.equal(st.mistakes.length,41); // 40 当前 + 1 备份独有，无重复
  assert.ok(st.mistakes.some(m=>m.id==='m-backup-only'));
  assert.equal(st.mistakes.find(m=>m.id==='m0').note,'手动笔记');
  assert.equal(Object.keys(st.days).length,90);
  assert.equal(st.algo.problems.length,50);
  assert.equal(st.resources.length,1);
  assert.equal(st.settings.dailyGoal,8); // 选择的备份字段
  assert.equal(st.settings.fsrs.mode,'fsrs'); // 保留当前 fsrs 模式
  assert.equal(after.modules.history.length,1);
  // 重复执行同一请求幂等，版本不增加
  const dup=await backup(env,'u','/api/backup/restore','POST',payload);
  assert.equal(dup.status,200);
  const dupReport=await dup.json();
  assert.equal(dupReport.revision,2);
  const after2=await getStudy(env,'u');
  assert.equal(after2.modules.study.revision,2);
  assert.equal(after2.modules.study.state.mistakes.length,41);
  // 基于共同基线的三方合并：只有备份修改的字段自动采用备份，不产生冲突
  const baseState=state({settings:{dailyGoal:3,targetDate:'2027-01-10'},courses:[{id:'c1',title:'课程一',episodes:[{id:'e0',title:'课时0',done:true,doneAt:'2026-12-01',note:''}]}],days:{'2026-12-26':{minutes:60,note:'原笔记',episodes:[],problems:[]}}});
  assert.equal((await putStudy(env,'b',baseState,0)).status,200);
  const curB=state({settings:{dailyGoal:3,targetDate:'2027-01-10'},courses:[{id:'c1',title:'课程一',episodes:[{id:'e0',title:'课时0',done:true,doneAt:'2026-12-01',note:'当前设备修改'}]}],days:{'2026-12-26':{minutes:60,note:'原笔记',episodes:[],problems:[]}}});
  const bakB=state({settings:{dailyGoal:6,targetDate:'2027-01-10'},courses:[{id:'c1',title:'课程一',episodes:[{id:'e0',title:'课时0',done:true,doneAt:'2026-12-01',note:''}]}],days:{'2026-12-26':{minutes:90,note:'原笔记',episodes:[],problems:[]}}});
  // 通过第二次 PUT 构造当前 revision=2
  assert.equal((await putStudy(env,'b',curB,1)).status,200);
  const basePreview=await backup(env,'b','/api/backup/preview','POST',{modules:['study'],mode:'merge',data:{study:{state:bakB}},baselineState:baseState});
  const bp=await basePreview.json();
  assert.equal(bp.study.conflicts.length,0); // 各自只改不同字段，基线可判定
  const br=await backup(env,'b','/api/backup/restore','POST',{requestId:'base-merge',expectedRevision:2,modules:['study'],mode:'merge',data:{study:{state:bakB}},baselineState:baseState});
  assert.equal(br.status,200,await br.clone().text());
  const bAfter=(await getStudy(env,'b')).modules.study.state;
  assert.equal(bAfter.settings.dailyGoal,6); // 备份单独修改采用备份
  assert.equal(bAfter.courses[0].episodes[0].note,'当前设备修改'); // 当前单独修改保留
  assert.equal(bAfter.days['2026-12-26'].minutes,90); // 备份单独修改采用备份
});

test('V18.1 P0 Anki 快照：旧备份不覆盖新快照、同时间戳冲突需选择、覆盖降级需确认、非法输入拒绝',async()=>{
  const env=fixture();
  assert.equal((await putStudy(env,'u',state(),0)).status,200);
  const curAnki={collected:5000,decks:[{path:['A'],counts:[7107,0,0,0,0,0],days:[['2026-12-26',53,60000,1,1,1,1]]}]};
  env.sql.prepare('INSERT INTO anki_stats VALUES(?,?,?)').run('u',5000,JSON.stringify(curAnki));
  const older={collected:4000,payload:{collected:4000,decks:[{path:['B'],counts:[7000,0,0,0,0,0],days:[['2026-12-20',30,30000,1,1,1,1]]}]}};
  // 合并恢复旧快照：必须跳过并保留当前 7107/53
  const r1=await backup(env,'u','/api/backup/restore','POST',{requestId:'anki-old',expectedRevision:1,modules:['anki'],mode:'merge',data:{anki:older}});
  assert.equal(r1.status,200,await r1.clone().text());
  const rep1=await r1.json();
  assert.equal(rep1.anki.action,'skip');assert.equal(rep1.skipped.anki,'current_newer');
  let after=await getStudy(env,'u');
  assert.equal(after.modules.anki.collected,5000);
  assert.equal(after.modules.anki.payload.decks[0].counts[0],7107);
  // 同时间戳不同内容：合并默认 409 冲突
  const sameTimeDiff={collected:5000,payload:{...curAnki,decks:[{path:['A'],counts:[1,0,0,0,0,0],days:[]}]}};
  const conflict=await backup(env,'u','/api/backup/restore','POST',{requestId:'anki-eq',expectedRevision:2,modules:['anki'],mode:'merge',data:{anki:sameTimeDiff}});
  assert.equal(conflict.status,409);assert.equal((await conflict.json()).error,'anki_conflict');
  // 预览显示冲突
  const pv=await (await backup(env,'u','/api/backup/preview','POST',{modules:['anki'],mode:'merge',data:{anki:sameTimeDiff}})).json();
  assert.equal(pv.anki.action,'conflict');
  // 明确选择保留当前 -> skip
  const keep=await backup(env,'u','/api/backup/restore','POST',{requestId:'anki-eq',expectedRevision:2,modules:['anki'],mode:'merge',data:{anki:sameTimeDiff},ankiChoice:'current'});
  assert.equal(keep.status,200);
  assert.equal((await keep.json()).skipped.anki,'conflict_keep_current');
  // 合法新快照可更新
  const newer={collected:6000,payload:{collected:6000,decks:[{path:['A'],counts:[7108,0,0,0,0,0],days:[['2026-12-27',54,61000,1,1,1,1]]}]}};
  const up=await backup(env,'u','/api/backup/restore','POST',{requestId:'anki-new',expectedRevision:3,modules:['anki'],mode:'merge',data:{anki:newer}});
  assert.equal(up.status,200,await up.clone().text());
  after=await getStudy(env,'u');
  assert.equal(after.modules.anki.collected,6000);
  // 覆盖模式降级必须确认：当前 6000/卡片7108/作答54，备份旧 4000 -> 需要 confirmDowngrade
  const down=await backup(env,'u','/api/backup/restore','POST',{requestId:'anki-down',expectedRevision:4,modules:['anki'],mode:'overwrite',confirm:true,backupStatus:{anki:{status:'complete'}},data:{anki:older}});
  assert.equal(down.status,409);assert.equal((await down.json()).error,'downgrade_requires_confirmation');
  const downOk=await backup(env,'u','/api/backup/restore','POST',{requestId:'anki-down',expectedRevision:4,modules:['anki'],mode:'overwrite',confirm:true,confirmDowngrade:true,backupStatus:{anki:{status:'complete'}},data:{anki:older}});
  assert.equal(downOk.status,200,await downOk.clone().text());
  after=await getStudy(env,'u');
  assert.equal(after.modules.anki.collected,4000);
  // 非法时间戳/损坏快照拒绝
  const bad=await backup(env,'u','/api/backup/restore','POST',{requestId:'anki-bad',expectedRevision:5,modules:['anki'],mode:'merge',data:{anki:{collected:'bad',payload:{collected:'bad',decks:[]}}}});
  assert.equal(bad.status,400);
  // 当前无快照时允许导入合法备份
  env.sql.prepare('DELETE FROM anki_stats WHERE account=?').run('u');
  const first=await backup(env,'u','/api/backup/restore','POST',{requestId:'anki-first',expectedRevision:5,modules:['anki'],mode:'merge',data:{anki:older}});
  assert.equal(first.status,200,await first.clone().text());
  assert.equal((await first.json()).anki.action,'insert');
  after=await getStudy(env,'u');
  assert.equal(after.modules.anki.collected,4000);
});

test('V18.1 P0 健康与完整备份状态：失败模块拒绝、部分不可覆盖、空模块二次确认、覆盖不误删',async()=>{
  const env=fixture();
  assert.equal((await putStudy(env,'u',state(),0)).status,200);
  env.HEALTH_WRITER='h';
  env.sql.prepare('INSERT INTO health_days VALUES(?,?,?,?)').run('u','2026-12-26',1000,JSON.stringify({steps:8000}));
  const rows=[{day:'2026-12-25',collected:900,metrics:{steps:100}}];
  const base={modules:['health'],mode:'merge',data:{health:rows}};
  // 未提供状态下 legacy 允许（向后兼容）；显式 failed/missing/corrupted/unsupported 拒绝且不删除
  for(const status of ['failed','missing','corrupted','unsupported']){
    const r=await backup(env,'u','/api/backup/restore','POST',{...base,requestId:'st-'+status,expectedRevision:1,backupStatus:{health:{status}}});
    assert.equal(r.status,409,'status '+status);
    const err=await r.json();assert.equal(err.error,'module_incomplete');
  }
  assert.equal((await (await backup(env,'u')).json()).modules.health.length,1);
  // 空数组未确认 -> 409；确认后合并不删除当前
  const empty=await backup(env,'u','/api/backup/restore','POST',{...base,requestId:'h-empty',expectedRevision:1,backupStatus:{health:{status:'empty'}},data:{health:[]}});
  assert.equal(empty.status,409);assert.equal((await empty.json()).error,'empty_requires_confirmation');
  // 部分备份禁止覆盖，但允许安全合并
  const po=await backup(env,'u','/api/backup/restore','POST',{...base,requestId:'h-po',expectedRevision:1,mode:'overwrite',confirm:true,backupStatus:{health:{status:'partial'}}});
  assert.equal(po.status,409);assert.equal((await po.json()).error,'partial_overwrite_forbidden');
  const pm=await backup(env,'u','/api/backup/restore','POST',{...base,requestId:'h-pm',expectedRevision:1,backupStatus:{health:{status:'partial'}}});
  assert.equal(pm.status,200,await pm.clone().text());
  let after=await (await backup(env,'u')).json();
  assert.equal(after.modules.health.length,2); // 原有 26 + 合并 25
  // 覆盖完整非空：替换当前
  const ow=await backup(env,'u','/api/backup/restore','POST',{requestId:'h-ow',expectedRevision:2,modules:['health'],mode:'overwrite',confirm:true,backupStatus:{health:{status:'complete'}},data:{health:[{day:'2026-12-24',collected:1200,metrics:{steps:3}},{day:'2026-12-23',collected:1100,metrics:{steps:4}}]}});
  assert.equal(ow.status,200,await ow.clone().text());
  const rep=await ow.json();
  assert.equal(rep.counts.health.replaced,2);
  after=await (await backup(env,'u')).json();
  assert.deepEqual(after.modules.health.map(x=>x.day),['2026-12-23','2026-12-24']);
  // 空确认覆盖：显式确认后才允许清空，且单独记录
  const owEmpty=await backup(env,'u','/api/backup/restore','POST',{requestId:'h-owe',expectedRevision:3,modules:['health'],mode:'overwrite',confirm:true,confirmEmpty:true,backupStatus:{health:{status:'empty'}},data:{health:[]}});
  assert.equal(owEmpty.status,200,await owEmpty.clone().text());
  after=await (await backup(env,'u')).json();
  assert.equal(after.modules.health.length,0);
});

test('V18.1 P0 恢复并发/回滚/幂等：版本冲突整体回滚、数据库异常无部分写入、响应丢失重试同结果',async()=>{
  const env=fixture();
  assert.equal((await putStudy(env,'u',state({days:{'2026-12-20':{minutes:10,note:'原',episodes:[],problems:[]}}}),0)).status,200);
  const bakStudy=state({days:{'2026-12-20':{minutes:10,note:'原',episodes:[],problems:[]},'2026-12-26':{minutes:30,note:'新',episodes:[],problems:[]}}});
  const health=[{day:'2026-12-26',collected:500,metrics:{steps:1}}];
  const oldHealth=env.DB.batch.bind(env.DB);
  // 1) 注入批处理异常：必须返回 502 且学习记录/健康均无变化（事务回滚）
  env.DB.batch=async()=>{throw new Error('injected_db_failure');};
  const fail=await backup(env,'u','/api/backup/restore','POST',{requestId:'atomic-1',expectedRevision:1,modules:['study','health'],mode:'merge',data:{study:{state:bakStudy},health},allowAdditions:true});
  assert.equal(fail.status,502);
  env.DB.batch=oldHealth;
  let after=await (await backup(env,'u')).json();
  assert.equal(after.modules.study.revision,1);
  assert.equal(after.modules.study.state.days['2026-12-26'],undefined);
  assert.equal(after.modules.health.length,0);
  // 2) 同一 requestId 失败后可重试；响应成功后重复发送返回相同报告不重复写入
  const ok=await backup(env,'u','/api/backup/restore','POST',{requestId:'atomic-1',expectedRevision:1,modules:['study','health'],mode:'merge',data:{study:{state:bakStudy},health},allowAdditions:true});
  assert.equal(ok.status,200,await ok.clone().text());
  const rep=await ok.json();
  assert.equal(rep.revision,2);assert.equal(rep.verified,true);assert.equal(rep.counts.health.applied,1);
  const dup=await backup(env,'u','/api/backup/restore','POST',{requestId:'atomic-1',expectedRevision:1,modules:['study','health'],mode:'merge',data:{study:{state:bakStudy},health},allowAdditions:true});
  assert.equal(dup.status,200);
  const rep2=await dup.json();
  assert.equal(rep2.revision,2);assert.equal(rep2.restoredAt,rep.restoredAt);
  after=await (await backup(env,'u')).json();
  assert.equal(after.modules.study.revision,2);
  assert.equal(after.modules.history.length,1);
  assert.equal(after.modules.health.length,1);
  // 3) 旧版本预检后云端被其他设备更新：提交必须 409 且不能写入任何模块（不能借新令牌覆盖）
  // 另一个请求先把 revision 2 -> 3 并修改学习状态
  const otherState=state({days:{'2026-12-27':{minutes:99,note:'其他设备',episodes:[],problems:[]}}});
  const other=await backup(env,'u','/api/backup/restore','POST',{requestId:'other-device',expectedRevision:2,modules:['study'],mode:'overwrite',confirm:true,backupStatus:{study:{status:'complete'}},data:{study:{state:otherState}}});
  assert.equal(other.status,200,await other.clone().text());
  // 旧预览 expectedRevision=2（现已 revision3），且附带健康写入：必须整体失败、健康不被写入
  const stale=await backup(env,'u','/api/backup/restore','POST',{requestId:'stale-1',expectedRevision:2,modules:['study','health'],mode:'merge',data:{study:{state:bakStudy},health:[{day:'2026-12-28',collected:999,metrics:{steps:9}}]},allowAdditions:true});
  const staleBody=await stale.json();
  assert.equal(stale.status,409);assert.equal(staleBody.error,'revision_changed');
  after=await (await backup(env,'u')).json();
  assert.equal(after.modules.study.revision,3);
  assert.equal(after.modules.study.state.days['2026-12-27'].minutes,99);
  assert.equal(after.modules.health.some(x=>x.day==='2026-12-28'),false);
  // 4) 不同 requestId 的仅健康恢复：不触碰学习记录版本，两个不同日期均可安全合并（并发重叠由 V18.2 恢复锁专项单独验证）
  const otherBody=(rid,day)=>({requestId:rid,expectedRevision:3,modules:['health'],mode:'merge',data:{health:[{day,collected:800,metrics:{steps:5}}]}});
  const p1=await backup(env,'u','/api/backup/restore','POST',otherBody('par-1','2026-12-29'));
  const p2=await backup(env,'u','/api/backup/restore','POST',otherBody('par-2','2026-12-30'));
  assert.equal(p1.status,200,await p1.clone().text());
  assert.equal(p2.status,200,await p2.clone().text());
  after=await (await backup(env,'u')).json();
  assert.equal(after.modules.study.revision,3,'仅恢复健康模块不得增加学习记录 revision（V18.2 版本隔离）');
  assert.equal(after.modules.history.length,2,'仅恢复健康不得新增学习历史版本');
  const added=after.modules.health.filter(x=>['2026-12-29','2026-12-30'].includes(x.day));
  assert.equal(added.length,2); // 两次仅健康恢复各自合并，不互相覆盖且不改写学习记录
  // 5) 账号隔离：其他账号不能读取/恢复 u 的数据
  assert.equal((await putStudy(env,'v',state(),0)).status,200);
  const cross=await backup(env,'v','/api/backup/restore','POST',{account:'u',requestId:'cross',expectedRevision:1,modules:['health'],mode:'merge',data:{health:[{day:'2026-12-29',collected:1,metrics:{}}]}});
  assert.equal(cross.status,403);
  const uAfter=await (await backup(env,'u')).json();
  assert.equal(uAfter.modules.health.filter(x=>x.day==='2026-12-29').length,1);
});

test('V18.1 P0 追加：系统元数据字段不产生伪冲突，业务字段冲突仍需人工选择（预览与恢复口径一致）',async()=>{
  const env=fixture();
  const baseline=state({updatedAt:1798275851846,createdAt:1700000000000,settings:{dailyGoal:3,targetDate:''}});
  assert.equal((await putStudy(env,'u',baseline,0)).status,200);
  // 当前状态被其他设备更新（仅推进自动维护的 updatedAt），业务内容不变。
  const current=state({...baseline,updatedAt:1798275854774});
  assert.equal((await putStudy(env,'u',current,1)).status,200);
  // 备份中的 updatedAt 与基线、当前都不同：属于系统元数据，不应升级为需要人工选择的冲突。
  const backupState=state({...baseline,updatedAt:1798275854129});
  const body={requestId:'meta-1',expectedRevision:2,modules:['study'],mode:'merge',baselineState:baseline,data:{study:{state:backupState}},allowAdditions:true};
  const preview=await backup(env,'u','/api/backup/preview','POST',body);
  assert.equal(preview.status,200,await preview.clone().text());
  const pv=await preview.json();
  assert.equal(pv.study.totalConflicts,0,'预览不应把 updatedAt 当成业务冲突');
  const res=await backup(env,'u','/api/backup/restore','POST',body);
  assert.equal(res.status,200,await res.clone().text());
  const report=await res.json();
  assert.equal(report.verified,true);
  const after=await getStudy(env,'u');
  assert.equal(after.modules.study.state.settings.dailyGoal,3);
  assert.equal(after.modules.study.revision,3);
  // 真实业务冲突仍然必须人工选择：settings.dailyGoal 当前与备份双方均偏离基线。
  const currentChanged=state({...baseline,updatedAt:Date.now(),settings:{dailyGoal:5,targetDate:''}});
  assert.equal((await putStudy(env,'u',currentChanged,3)).status,200);
  const conflictBackup=state({...baseline,updatedAt:1798275854129,settings:{dailyGoal:9,targetDate:''}});
  const body2={requestId:'meta-2',expectedRevision:4,modules:['study'],mode:'merge',baselineState:baseline,data:{study:{state:conflictBackup}},allowAdditions:true};
  const pv2=await (await backup(env,'u','/api/backup/preview','POST',body2)).json();
  assert.ok(pv2.study.conflicts.some(c=>c.path==='settings.dailyGoal'),'真实业务冲突不得被忽略');
  const blocked=await backup(env,'u','/api/backup/restore','POST',body2);
  assert.equal(blocked.status,409);
  assert.equal((await blocked.json()).error,'conflicts_require_resolution');
  const chosen={...body2,requestId:'meta-3',conflictChoices:{'settings.dailyGoal':'backup'}};
  const ok=await backup(env,'u','/api/backup/restore','POST',chosen);
  assert.equal(ok.status,200,await ok.clone().text());
  assert.equal((await getStudy(env,'u')).modules.study.state.settings.dailyGoal,9);
});
