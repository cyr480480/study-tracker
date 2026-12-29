import {KEY} from '../core/config.js';
import {ui,state} from '../core/store.js';
import {todayStr,esc,toast} from '../core/util.js';
import {findEpisode} from '../core/stats.js';
import {openModal,closeModal,askConfirm} from '../ui/modal.js';
import {render} from '../ui/shell.js';

const key = KEY+'/drafts-v1';
let drafts = {}, failed=false;
try { drafts=JSON.parse(localStorage.getItem(key)||'{}') || {}; } catch { failed=true; }
const fieldKey = (name,id) => id ? 'ep/'+id : todayStr()+'/'+name;
function current(name,id) {
  if (id) return findEpisode(id)?.ep.note || '';
  return state.days[todayStr()]?.[name] ?? (name==='minutes'?0:'');
}
const fresh=new Set();
export function hasFreshDraft(){return fresh.size>0;}
export function draftHints(){
  for(const b of document.querySelectorAll('[data-act="save-note"],[data-act="save-ep-note"]')){
    let hint=b.nextElementSibling;
    if(!hint?.matches('.draft-hint')){
      hint=document.createElement('small');
      hint.className='draft-hint';
      hint.textContent='有未保存修改 · Ctrl+Enter 保存';
      b.after(hint);
    }
    hint.hidden=!drafts[fieldKey('note',b.dataset.id)];
  }
}
function indicator() {
  draftHints();
  const label=document.getElementById('draftStatus');
  label.hidden=!Object.keys(drafts).length && !failed;
  label.textContent=failed?'草稿未能写入本机，请复制内容后备份':'本机草稿 '+Object.keys(drafts).length+' 条 · 未同步';
}
function persist() {
  try { localStorage.setItem(key,JSON.stringify(drafts)); failed=false; }
  catch {failed=true;}
  indicator();
}
export function restoreDrafts() {
  ui.todayDraft={date:todayStr()};
  ui.noteDrafts=Object.create(null);
  for(const [k,d] of Object.entries(drafts)) {
    if(typeof d?.text!=='string'&&typeof d?.text!=='number')continue;
    if(k.startsWith('ep/')) ui.noteDrafts[k.slice(3)]=d.text;
    else if(k.startsWith(todayStr()+'/')) ui.todayDraft[k.split('/')[1]]=d.text;
  }
  indicator();
}
export function remember(name,text,id) {
  const k=fieldKey(name,id);
  const base=drafts[k]?.base ?? current(name,id);
  if(String(text)===String(current(name,id))) delete drafts[k];
  else drafts[k]={base,text};
  if(drafts[k])fresh.add(k);else fresh.delete(k);
  persist();
}
function remove(k) {
  fresh.delete(k);
  delete drafts[k];
  if(k.startsWith('ep/')) delete ui.noteDrafts[k.slice(3)];
  else if(k.startsWith(todayStr()+'/')) delete ui.todayDraft[k.split('/')[1]];
  persist();
}
export function commitDraft(name,id,commit) {
  const k=fieldKey(name,id), draft=drafts[k], latest=current(name,id);
  const finish=()=>{if(commit()!==false) remove(k);};
  if(!draft || String(draft.base)===String(latest)) return finish();
  openModal({title:'保存前核对更新',body:'<p>这条记录在写草稿后有更新。确认后将用草稿替换最新内容。</p><b>最新记录</b><pre class="draft-copy">'+
    esc(String(latest))+'</pre><b>本机草稿</b><pre class="draft-copy">'+esc(String(draft.text))+'</pre>'+
    '<button class="btn" id="dropDraft">保留最新记录并放弃草稿</button>',okText:'使用草稿',onOk(){closeModal();finish();render();}});
  document.getElementById('dropDraft').onclick=()=>{remove(k);closeModal();render();};
}
export function showDrafts() {
  const keys=Object.keys(drafts);
  openModal({title:'本机草稿',body:'<p>返回对应页面保存即可同步。跨日草稿可复制后到学习记录补记。</p>'+
    keys.map((k,i)=>'<b>'+esc(k.startsWith('ep/')?(findEpisode(k.slice(3))?.ep.title||'课时笔记'):k.replace('/minutes',' 时长').replace('/note',' 笔记'))+
    '</b><pre class="draft-copy">'+esc(String(drafts[k].text))+'</pre><button class="btn sm" data-drop="'+i+'">放弃此草稿</button><hr>').join(''),
    foot:'<button class="btn" data-act="close-modal">关闭</button>'});
  document.querySelectorAll('#modalBody [data-drop]').forEach(b=>{b.onclick=()=>{
    askConfirm('放弃草稿？','本机未保存的修改将被删除。',()=>{
    remove(keys[b.dataset.drop]);closeModal();render();toast('已放弃草稿');});
  };});
}
