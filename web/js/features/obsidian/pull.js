import {structuredNote} from '../../core/structured-note.js';
import {obsParseFile} from './conflict.js';
import {obsModuleRoot} from './format.js';
import {rt} from './state.js';
import {state,save} from '../../core/store.js';
import {upsertMistake} from '../../core/mistakes.js';
import {esc,toast} from '../../core/util.js';
import {openModal,closeModal} from '../../ui/modal.js';
import {render} from '../../ui/shell.js';

async function scan(){
  if(!rt.handle)throw Error('请先连接仓库');
  const root=await rt.handle.getDirectoryHandle(obsModuleRoot());
  const changes=[];
  for(const name of ['错题','课时','收件箱']){
    let dir;
    try{dir=await root.getDirectoryHandle(name);}catch(e){if(e.name==='NotFoundError')continue;throw e;}
    for await(const file of dir.values()){
      if(file.kind!=='file'||!file.name.endsWith('.md'))continue;
      const data=await file.getFile();if(data.size>1000000)continue;
      const text=await data.text(),note=structuredNote(name==='收件箱'?text:obsParseFile(text).prefix);
      if(name==='收件箱'){
        if(note.type!=='学习打卡/错题')continue;
        const source='Obsidian · 收件箱/'+file.name;
        if(state.mistakes.some(m=>m.source===source))continue;
        changes.push({title:note.title||file.name.slice(0,-3),source,statement:note.statement||text.replace(/^---[\s\S]*?\n---\s*/,''),answer:note.answer,analysis:note.analysis,note:note.note,tags:note.tags?.split(/[,，]\s*/)});
      }else{
        const parsed=obsParseFile(text);
        if(!note.source_id||note.type!=='学习打卡/'+name||!parsed.marked)continue;
        const tail=parsed.after.trim(),item=target(name,note.source_id);
        if(!tail||!item||item.note?.includes(tail))continue;
        changes.push({name,id:item.id,title:item.title,tail,before:item.note||''});
      }
    }
  }
  if(!changes.length)return toast('没有可合并的手写补充');
  openModal({title:'核对手写补充',body:changes.map((v,i)=>'<details open><summary>'+esc(v.title)+'</summary><label><input type="checkbox" checked data-pull="'+i+'">'+(v.tail?'追加笔记':'新增错题')+'</label><p>'+esc(v.before)+'</p><pre style="white-space:pre-wrap">'+esc(v.tail||v.statement)+'</pre></details>').join(''),okText:'合并所选',onOk(){
    const selected=[...document.querySelectorAll('[data-pull]:checked')].map(x=>changes[x.dataset.pull]);
    if(selected.some(v=>v.tail?((target(v.name,v.id)?.note??'')!==v.before||!target(v.name,v.id)):state.mistakes.some(m=>m.source===v.source))){
      toast('数据已变化，请重新预览','err');return false;
    }
    for(const v of selected){
      if(v.tail){
        const item=target(v.name,v.id);
        if(!item.note?.includes(v.tail))item.note=[item.note,v.tail].filter(Boolean).join('\n\n');
      }else upsertMistake(state,{...v,nextReviewAt:Date.now()});
    }
    if(!save())return false;
    closeModal();render();toast('已合并 '+selected.length+' 条','ok');
  }});
}
function target(name,id){
  return (name==='课时'?state.courses.flatMap(c=>c.episodes):state.mistakes).find(x=>x.id===id);
}
document.getElementById('view-obsidian').addEventListener('click',e=>{
  if(e.target.closest('#obsPull'))scan().catch(e=>toast(e.message,'err'));
});
