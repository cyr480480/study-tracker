import test from 'node:test';
import assert from 'node:assert/strict';
import {fsrsSettings,emptyFsrsCard,fsrsPreview,fsrsGrade,fsrsUndo,fsrsRetrievability,FSRS_VERSION,DEFAULT_FSRS} from '../web/js/core/review/fsrs.js';
import {allMistakes,upsertMistake,filterMistakes,mistakeStats,reviewMistake,patchMistake,exportMistakesMarkdown,MISTAKE_REASONS} from '../web/js/core/mistakes.js';

test('V15 FSRS：真实算法确定性、四种评分预览、撤销与旧模式兼容',()=>{
  assert.equal(FSRS_VERSION,'ts-fsrs@5.2.1');
  assert.equal(fsrsSettings(undefined).mode,'fixed');
  assert.equal(fsrsSettings({fsrs:{mode:'fsrs',requestRetention:0.85,maximumInterval:1000}}).requestRetention,0.85);
  assert.equal(fsrsSettings({fsrs:{mode:'weird',requestRetention:2,maximumInterval:-1}}).mode,'fixed');
  assert.equal(fsrsSettings({fsrs:{mode:'fsrs',requestRetention:2,maximumInterval:-1}}).requestRetention,DEFAULT_FSRS.requestRetention);
  const now=Date.UTC(2026,11,26,2,0,0);
  const card=emptyFsrsCard(now);
  const p1=fsrsPreview(card,now,{requestRetention:0.9,maximumInterval:36500});
  const p2=fsrsPreview(card,now,{requestRetention:0.9,maximumInterval:36500});
  assert.deepEqual(p1,p2);
  assert.deepEqual(Object.keys(p1),['again','hard','good','easy']);
  const times=['again','hard','good','easy'].map(k=>Date.parse(p1[k].due));
  assert.ok(times[0]<=times[1]&&times[1]<=times[2]&&times[2]<times[3]);
  assert.ok(p1.easy.scheduledDays>=p1.good.scheduledDays);
  const g1=fsrsGrade(card,'good',now,{requestRetention:0.9,maximumInterval:36500});
  const g2=fsrsGrade(card,'good',now,{requestRetention:0.9,maximumInterval:36500});
  assert.deepEqual(g1,g2);
  assert.equal(g1.ratingKey,'good');assert.ok(g1.card.reps>=1);
  const later=Date.parse(g1.card.due)+86400000;
  const g3=fsrsGrade(g1.card,'easy',later,{requestRetention:0.9,maximumInterval:36500});
  assert.ok(g3.card.reps>g1.card.reps);
  const ret=fsrsRetrievability(g1.card,Date.parse(g1.card.due),{requestRetention:0.9,maximumInterval:36500});
  assert.ok(ret===null||ret>=0&&ret<=1.1);
  const stored={card:g3.card,history:[{before:card,after:g1.card,ratingKey:'good'},{before:g1.card,after:g3.card,ratingKey:'easy'}]};
  const undone=fsrsUndo(stored);
  assert.equal(undone.card.due,g1.card.due);assert.equal(undone.history.length,1);
  // 不同目标保持率产生不同间隔（不是写死固定 1/3/7/14/30）
  const low=fsrsPreview(card,now,{requestRetention:0.8,maximumInterval:36500});
  const high=fsrsPreview(card,now,{requestRetention:0.95,maximumInterval:36500});
  assert.notEqual(low.easy.scheduledDays,high.easy.scheduledDays);
});

test('V15 统一错题中心：算法题自动进入不重复，自定义字段/筛选/复习/FSRS/导出',()=>{
  const state={schema:2,settings:{fsrs:{mode:'fsrs'}},courses:[],days:{'2026-12-26':{minutes:0,episodes:[],problems:['p1']}},tasks:[],examLogs:[],resources:[],mistakes:[],algo:{history:[],problems:[{id:'p1',title:'两数之和',platform:'leetcode',difficulty:'medium',status:'review',url:'https://leetcode.cn/problems/two-sum/',tags:['哈希表','数组'],note:'题目笔记',statement:'给定数组与目标值',analysis:'用哈希表',createdAt:1700000000000,attempts:2,firstDone:'2026-12-20',lastAt:'2026-12-26',training:[{id:'t1',date:'2026-12-25',minutes:12,result:'未通过',reason:'边界条件',code:''},{id:'t2',date:'2026-12-26',minutes:8,result:'看提示',reason:'边界条件',code:''}],practiceNotes:[{round:1,date:'2026-12-25',note:'先存下标'}]}]}};
  let list=allMistakes(state);
  assert.equal(list.length,1);
  const m=list[0];
  assert.equal(m.id,'algo:p1');assert.equal(m.subject,'algo');assert.equal(m.linkedProblemId,'p1');
  assert.equal(m.wrongCount,2);assert.equal(m.independentCount,0);
  assert.ok(m.reasons.includes('边界条件'));assert.ok(m.note.includes('题目笔记')&&m.note.includes('先存下标'));
  assert.equal(m.statement,'给定数组与目标值');
  // 自定义错题与算法题共存、字段归一化
  const custom=upsertMistake(state,{id:'m-custom',title:'极限计算错误',subject:'math',chapter:'高等数学',topic:'极限',statement:'求极限',answer:'1',myAnswer:'0',analysis:'洛必达',note:'注意条件',reasons:['计算错误'],tags:['极限'],difficulty:'easy'});
  assert.equal(allMistakes(state).length,2);
  assert.equal(custom.sourceType,'custom');
  assert.equal(filterMistakes(allMistakes(state),{}).length,2);
  assert.equal(filterMistakes(allMistakes(state),{subject:'math'}).length,1);
  assert.equal(filterMistakes(allMistakes(state),{reason:'计算错误'}).length,1);
  assert.equal(filterMistakes(allMistakes(state),{difficulty:'easy'}).length,1);
  assert.equal(filterMistakes(allMistakes(state),{query:'洛必达'}).length,1);
  assert.equal(filterMistakes(allMistakes(state),{query:'哈希'}).length,1);
  assert.equal(filterMistakes(allMistakes(state),{status:'unmastered'}).length,2);
  // 算法题 FSRS 复习写入同一算法记录，不新建重复题
  const now=Date.UTC(2026,11,26,3,0,0);
  const grade=fsrsGrade(null,'good',now,{requestRetention:0.9,maximumInterval:36500});
  const beforeProblems=state.algo.problems.length;
  const res=reviewMistake(state,'algo:p1',{fsrs:true,fsrsResult:grade,minutes:5,now});
  assert.equal(state.algo.problems.length,beforeProblems);
  assert.equal(res.mistake.id,'algo:p1');
  assert.equal(state.algo.problems[0].attempts,3);
  assert.equal(state.algo.problems[0].fsrs.card.due,grade.card.due);
  assert.equal(state.algo.problems[0].fsrs.history.at(-1).ratingKey,'good');
  assert.ok(state.days['2026-12-26'].problems.includes('p1'));
  // 自定义错题复习与撤销前置状态
  const g2=fsrsGrade(null,'again',now+1000,{requestRetention:0.9,maximumInterval:36500});
  const r2=reviewMistake(state,'m-custom',{fsrs:true,fsrsResult:g2,minutes:6,now:now+1000});
  assert.equal(r2.mistake.mastery,'learning');assert.equal(r2.mistake.wrongCount,1);
  // 保留算法使用的初始卡快照，撤销时按 wasEmpty 区分首次评分与原有卡片。
  const preGrade=r2.mistake.fsrs.history.at(-1).before;
  assert.ok(preGrade&&preGrade.due,'评分前卡片已完整记录');
  const undo=fsrsUndo(r2.mistake.fsrs);
  assert.equal(r2.mistake.fsrs.history.at(-1).wasEmpty,true);
  assert.equal(undo.card,null,'首次评分撤销应回到尚无调度状态');assert.equal(undo.history.length,0);
  const copy=structuredClone(state);
  const next=reviewMistake(copy,'m-custom',{fsrs:true,fsrsResult:fsrsGrade(r2.mistake.fsrs.card,'good',now+61000,{requestRetention:0.9,maximumInterval:36500}),now:now+61000});
  assert.deepEqual(fsrsUndo(next.mistake.fsrs).card,r2.mistake.fsrs.card,'非首次撤销保留原卡片');
  assert.notEqual(undo.card?.due,r2.mistake.fsrs.card.due);
  // 掌握/收藏/归档与统计数量守恒
  patchMistake(state,'m-custom',{mastery:'mastered',favorite:true});
  assert.equal(mistakeStats(allMistakes(state),'2026-12-26').mastered,1);
  assert.equal(filterMistakes(allMistakes(state),{status:'mastered'}).length,1);
  patchMistake(state,'m-custom',{archived:true});
  assert.equal(filterMistakes(allMistakes(state),{}).length,1);
  assert.equal(mistakeStats(allMistakes(state),'2026-12-26').archived,1);
  assert.equal(MISTAKE_REASONS.length,12);
  const md=exportMistakesMarkdown(allMistakes(state));
  assert.match(md,/# 错题中心/);assert.match(md,/## 极限计算错误/);assert.match(md,/待复习|学习中/);
});
