import {renderMarkdown} from '../core/markdown.js';
import {structuredNote} from '../core/structured-note.js';
import {esc,toast} from '../core/util.js';
const targets='#mfStatement,#mfAnswer,#mfAnalysis,#mfNote,#pStatement,#pAnalysis,#arDocInput,#logNote,.ep-note-input';
const formats=[['加粗','**','**'],['代码','\n```\n','\n```\n'],['行内公式','$','$'],['块公式','\n$$\n','\n$$\n'],['挖空','{{c1::','}}']];
function importPanel(el){
  const panel=document.createElement('details');panel.className='smart-note';
  panel.innerHTML='<summary>从 Markdown / AI 输出智能拆填</summary><textarea aria-label="结构化内容" placeholder="## 题目、## 正确答案、## 解析、## 知识点、## 错因、## 标签"></textarea><pre></pre><button type="button" class="btn sm" disabled>应用预览内容</button>';
  const input=panel.querySelector('textarea'),button=panel.querySelector('button');
  let note;
  input.oninput=()=>{
    note=structuredNote(input.value);
    panel.querySelector('pre').textContent=JSON.stringify(note,null,2);
    button.disabled=!Object.keys(note).length;
  };
  button.onclick=e=>{
    e.preventDefault();
    const map=el.id==='arDocInput'?{[el.dataset.doc]:'arDocInput'}:el.id==='pStatement'?{title:'pTitle',statement:'pStatement',analysis:'pAnalysis',tags:'pTags',note:'pNote'}:
      {title:'mfTitle',statement:'mfStatement',analysis:'mfAnalysis',tags:'mfTags',note:'mfNote',answer:'mfAnswer',topic:'mfTopic',reasons:'mfReasons'};
    for(const [key,id] of Object.entries(map)){
      const field=document.getElementById(id);if(!field||!note[key])continue;
      if(field.multiple){for(const option of field.options)option.selected=note[key].split(/[,，、\s]+/).includes(option.value);}
      else field.value=note[key];
      field.dispatchEvent(new Event('input',{bubbles:true}));
    }
    panel.open=false;toast('已拆填，请核对后保存');
  };
  return panel;
}
function attach(el){
  if(el.dataset.mdReady)return;
  el.dataset.mdReady='1';
  const bar=document.createElement('div'),preview=document.createElement('div');
  preview.className='md editor-preview';preview.hidden=true;bar.className='md-tools';
  bar.innerHTML='<button type="button" class="btn sm" aria-pressed="false">预览</button>'+formats.map(([name])=>'<button type="button" class="btn sm">'+esc(name)+'</button>').join('');
  if(['mfStatement','pStatement','arDocInput'].includes(el.id))el.before(importPanel(el));
  el.before(bar);el.after(preview);
  const upload=preview.nextElementSibling?.matches('[data-insert-image]')?preview.nextElementSibling:null;
  if(upload)bar.append(upload);
  const paint=()=>{if(!preview.hidden)preview.innerHTML=renderMarkdown(el.value);};
  el.addEventListener('input',paint);
  bar.onclick=e=>{
    e.preventDefault();const n=[...bar.children].indexOf(e.target);
    if(n<0)return;
    if(n===0){preview.hidden=!preview.hidden;el.parentElement.classList.toggle('md-split',!preview.hidden);bar.firstChild.textContent=preview.hidden?'预览':'关闭预览';bar.firstChild.setAttribute('aria-pressed',String(!preview.hidden));paint();return;}
    if(n>formats.length)return;
    const [,left,right]=formats[n-1],start=el.selectionStart,value=el.value.slice(start,el.selectionEnd);
    el.setRangeText(left+value+right,start,el.selectionEnd,'end');
    el.focus();el.setSelectionRange(start+left.length,start+left.length+value.length);
    el.dispatchEvent(new Event('input',{bubbles:true}));
  };
}
export function bindEditors(){
  new MutationObserver(records=>{
    for(const record of records)for(const node of record.addedNodes)if(node.nodeType===1){
      if(node.matches(targets))attach(node);
      for(const el of node.querySelectorAll(targets))attach(el);
    }
  }).observe(document.body,{childList:true,subtree:true});
}
