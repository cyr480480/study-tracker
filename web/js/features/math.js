let loading;
function loadMath(){
  if(!loading){
    const style=document.createElement('link'),script=document.createElement('script');
    style.rel='stylesheet';style.href='/vendor/katex/katex.min.css';
    script.src='/vendor/katex/katex.min.js';
    loading=Promise.all([style,script].map(el=>new Promise((resolve,reject)=>{
      el.onload=resolve;
      el.onerror=reject;
      document.head.append(el);
    }))).catch(error=>{loading=null;style.remove();script.remove();throw error;});
  }
  return loading;
}
const selector='[data-tex]:not([data-math-ready])';
async function typeset(el){
  el.dataset.mathReady='true';
  const tex=el.dataset.tex;
  if(!tex||tex.length>8000)return;
  try{
    await loadMath();
    if(!el.isConnected)return;
    const box=document.createElement('span');
    window.katex.render(tex,box,{displayMode:el.classList.contains('md-math-block'),trust:false,throwOnError:true,maxSize:10,maxExpand:500});
    el.replaceChildren(box);
  }catch{el.title='公式未能渲染，已显示原文';}
}
function scan(node){
  if(node.nodeType!==1)return;
  if(node.matches(selector))typeset(node);
  node.querySelectorAll(selector).forEach(typeset);
}
new MutationObserver(records=>{
  for(const record of records)record.addedNodes.forEach(scan);
}).observe(document.body,{childList:true,subtree:true});
scan(document.body);
document.addEventListener('keydown',e=>{
  const input=e.target;
  if(!input.matches('textarea:is(#arDocInput,#mfStatement,#mfAnswer,#mfAnalysis,#mfNote,#mfMyAnswer,#pStatement,#pAnalysis,#practiceNote,#runCode,#runReason)')||e.isComposing)return;
  if(e.key==='Escape'){
    e.stopPropagation();input.blur();return;
  }
  if(e.key!=='Tab'||e.shiftKey||e.altKey||e.metaKey||e.ctrlKey)return;
  e.preventDefault();e.stopPropagation();
  const start=input.selectionStart,end=input.selectionEnd;
  input.setRangeText(input.value.slice(start,end).replace(/^/gm,'    '),start,end,'end');
  input.dispatchEvent(new Event('input',{bubbles:true}));
},true);
