import {algoAnalysis} from '../../web/js/core/analytics.js';
import {allMistakes,mistakeDueInfo,reviewMistake,undoMistakeGrade} from '../../web/js/core/mistakes.js';
import {fsrsGrade} from '../../web/js/core/review/fsrs.js';
import {todayStr,shiftDay,dayStartMs} from '../../web/js/core/util.js';
const state={settings:{fsrs:{mode:'fsrs'}},days:{},algo:{problems:[]},mistakes:[]};
for(const [k,fsrs,status] of [['暂停无卡',{paused:true,card:null},'review'],['次日零点',{card:{due:new Date(dayStartMs(shiftDay(todayStr(),1))).toISOString()}},'doing'],['已掌握',{card:{due:new Date(Date.now()-1000).toISOString()}},'mastered']]){
state.algo.problems=[{id:'p',title:'p',training:[],status,fsrs}];
console.log(k,'错题中心',mistakeDueInfo(allMistakes(state)[0]).due,'分析中心',algoAnalysis(state).due)}
state.mistakes=[{id:'m',title:'新题',wrongCount:0}];
console.log('无调度时',mistakeDueInfo(state.mistakes[0]).due);
const now=Date.now();reviewMistake(state,'m',{fsrs:true,fsrsResult:fsrsGrade(null,'good',now),now});undoMistakeGrade(state,'m');console.log('首次评分撤销后',mistakeDueInfo(state.mistakes[0]).due);
