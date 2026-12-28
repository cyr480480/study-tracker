import { ALGO_HOT100 } from '../../core/algo-hot100.js';
import { hotMatch, hotAdd, hotSolve, hotStats, addHotProblem } from './hot100.js';
import { state } from '../../core/store.js';
import { esc } from '../../core/util.js';
import { filterHot } from '../../features/training.js';
import { findProblem, historicalProblem, algoStats, allAlgoTags, filteredProblems, diffBadge, statusBadge, renderAlgo, algoSolve, algoSetStatus, algoDelete, algoClearBank, problemNotesText, recordSolve } from './bank.js';
import { openProblemEditor, algoDocStart, algoDocSave, algoDocCancel, hotDocToggle, hotDocSave, togglePractice, editPracticeNote } from './editor.js';

function topicOverview(hot){
  const counts=new Map();
  function add(label,p){
    const group=counts.get(label)||{total:0,done:0};
    group.total++;
    if(p?.status==='mastered')group.done++;
    counts.set(label,group);
  }
  if(hot)for(const item of ALGO_HOT100)add(item.group,hotMatch(item));
  else for(const p of state.algo.problems)for(const label of new Set(p.tags||[]))add(label,p);
  if(!counts.size)return '';
  return '<details class="card topic-progress"><summary>专题掌握概览</summary><div class="plan-actions">'+
    [...counts].map(([label,g])=>'<button class="btn sm ghost" '+(hot?'data-topic="'+esc(label)+'"':'data-act="algo-tag" data-v="'+esc(label)+'"')+'>'+esc(label)+' · '+g.done+'/'+g.total+'<progress aria-label="掌握进度" value="'+g.done+'" max="'+g.total+'"></progress></button>').join('')+'</div></details>';
}
document.addEventListener('click',e=>{
  const more=e.target.closest('.algo-overflow');
  if(more)more.setAttribute('aria-expanded',String(more.getAttribute('aria-expanded')!=='true'));
  const topic=e.target.closest('[data-topic]');
  if(topic){
    const input=document.getElementById('hotFind');
    input.value=topic.dataset.topic;filterHot(input.value);
  }
});

export { topicOverview, findProblem, historicalProblem, algoStats, allAlgoTags, filteredProblems, diffBadge, statusBadge, renderAlgo, openProblemEditor, algoDocStart, algoDocSave, algoDocCancel, hotDocToggle, hotDocSave, algoSolve, algoSetStatus, algoDelete, algoClearBank, togglePractice, editPracticeNote, problemNotesText, hotAdd, hotSolve, hotMatch, hotStats, addHotProblem, recordSolve };
