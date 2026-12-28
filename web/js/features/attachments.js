import {toast} from '../core/util.js';
import {KEY} from '../core/config.js';
const account=document.documentElement.dataset.account,headers={'X-Study-Account':account};
const targets='#logNote,#mfStatement,#mfAnswer,#mfMyAnswer,#mfNote,#mfAnalysis,#arDocInput,#pStatement,#pAnalysis,.ep-note-input,#practiceNote';
let db;
async function queue(action){
  db??=await new Promise((ok,fail)=>{
    const req=indexedDB.open(KEY+'/pending-attachments',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('images');
    req.onsuccess=()=>ok(req.result);
    req.onerror=()=>fail(req.error);
  });
  return new Promise((ok,fail)=>{
    const tx=db.transaction('images','readwrite'),r=action(tx.objectStore('images'));
    tx.oncomplete=()=>ok(r.result);tx.onabort=()=>fail(tx.error);
  });
}
async function compress(file){
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>25000000)throw Error('请选择 25 MB 以内的 PNG、JPEG 或 WebP 图片');
  const img=await createImageBitmap(file),canvas=document.createElement('canvas');
  try{
    for(let w=Math.min(1280,img.width);w>0;w=Math.floor(w*.7)){
      canvas.width=w;canvas.height=Math.max(1,Math.round(img.height*w/img.width));
      if(canvas.height>8192)continue;
      canvas.getContext('2d').drawImage(img,0,0,w,canvas.height);
      for(const q of [.82,.68,.5]){
        const blob=await new Promise(ok=>canvas.toBlob(ok,'image/webp',q));
        if(blob?.type==='image/webp'&&blob.size<=280*1024)return blob;
      }
    }
    throw Error('图片压缩失败');
  }finally{img.close();}
}
async function upload(id,blob){
  const res=await fetch('/api/attachments',{method:'POST',headers,body:blob});
  if(!res.ok||(await res.json()).id!==id)throw Error('附件已暂存，联网后重试，请检查容量');
}
async function retry(){
  if(!account||!navigator.onLine)return;
  try{
    for(const id of await queue(s=>s.getAllKeys())){
      const blob=await queue(s=>s.get(id));
      if(blob){await upload(id,blob);await queue(s=>s.delete(id));}
    }
  }catch{/* 保留队列 */}
}
window.addEventListener('online',retry);
retry();
async function insert(el,file){
  try{
    const blob=await compress(file);
    const hash=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
    const id='att_'+Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
    await queue(s=>s.put(blob,id));
    if(!el.isConnected)return;
    el.setRangeText('![图片](att://'+id+')',el.selectionStart,el.selectionEnd,'end');
    el.dispatchEvent(new Event('input',{bubbles:true}));
    if(navigator.onLine){await upload(id,blob);await queue(s=>s.delete(id));}
    else toast('图片保存在本机，联网后自动上传');
  }catch(e){toast(e.message,'err');}
}
for(const type of ['paste','dragover','drop'])document.addEventListener(type,e=>{
  if(!e.target.matches?.(targets))return;
  const transfer=e.clipboardData||e.dataTransfer;
  if(type==='dragover'&&transfer.types.includes('Files')){e.preventDefault();return;}
  const file=transfer.files[0];
  if(file){e.preventDefault();insert(e.target,file);}
});
export async function attachmentBlob(id){
  const pending=await queue(s=>s.get(id)).catch(()=>null);
  if(pending)return pending;
  const r=await fetch('/api/attachments/'+id,{headers});
  if(!r.ok)throw Error('附件暂不可用');
  return r.blob();
}
async function hydrate(img){
  img.dataset.loaded='1';
  try{
    const blob=await attachmentBlob(img.dataset.attachment);
    if(img.isConnected)img.src=URL.createObjectURL(blob);
  }catch{img.alt='附件暂不可用';delete img.dataset.loaded;}
}
function scan(root){
  for(const el of root.querySelectorAll('.md:has(.cloze):not(:has([data-cloze-all]))')){
    if(el.closest('.ms-detail'))continue;
    const b=document.createElement('button');b.type='button';b.className='btn sm';b.dataset.clozeAll='1';
    b.textContent='隐藏 / 显示全部挖空';el.prepend(b);
  }
  for(const el of root.querySelectorAll(targets)){
    if(el.dataset.attachReady)continue;
    el.dataset.attachReady='1';
    const button=document.createElement('button');
    button.type='button';button.className='btn sm';button.dataset.insertImage='';button.textContent='插入图片';
    button.onclick=e=>{
      e.preventDefault();
      const input=document.createElement('input');
      input.type='file';input.accept='image/webp,image/png,image/jpeg';
      input.onchange=()=>{if(input.files[0])insert(el,input.files[0]);};
      input.click();
    };
    if(el.previousElementSibling?.classList.contains('md-tools'))el.previousElementSibling.append(button);
    else el.after(button);
  }
  for(const img of root.querySelectorAll('img[data-attachment]:not([data-loaded])'))hydrate(img);
}
new MutationObserver(records=>{
  for(const record of records){
    for(const el of record.removedNodes){
      if(el.nodeType!==1||el.isConnected)continue;
      for(const img of el.querySelectorAll('img[data-attachment]'))if(img.src)URL.revokeObjectURL(img.src);
    }
    if([...record.addedNodes].some(n=>n.nodeType===1))scan(record.target);
  }
}).observe(document.body,{childList:true,subtree:true});
window.addEventListener('online',()=>scan(document));
document.addEventListener('click',e=>{
  const img=e.target.closest('img[data-attachment]');
  if(!img?.src)return;
  const dialog=document.createElement('dialog');
  dialog.className='image-viewer';
  const copy=new Image();copy.src=img.src;copy.alt=img.alt;
  dialog.append(copy);document.body.append(dialog);
  dialog.onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();dialog.showModal();
});

document.addEventListener('click',event=>{
  const b=event.target.closest('.cloze');
  if(b){event.preventDefault();event.stopPropagation();b.setAttribute('aria-expanded',String(b.getAttribute('aria-expanded')!=='true'));}
  const all=event.target.closest('[data-cloze-all]');
  if(all){
    const list=all.parentNode.querySelectorAll('.cloze');
    const show=[...list].some(el=>el.getAttribute('aria-expanded')==='false');
    for(const el of list)el.setAttribute('aria-expanded',String(show));
  }
},true);
