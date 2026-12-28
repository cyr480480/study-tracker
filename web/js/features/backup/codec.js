

const enc=new TextEncoder(),dec=new TextDecoder();
const currentAccount=()=>document.documentElement.dataset.account||'';
function accountHeaders(extra={}){
  const ac=currentAccount();
  return ac?{...extra,'X-Study-Account':ac}:extra;
}
let fflatePromise=null;
async function loadFflate(){
  if(fflatePromise)return fflatePromise;
  fflatePromise=new Promise((resolve,reject)=>{
    if(globalThis.fflate)return resolve(globalThis.fflate);
    const s=document.createElement('script');s.src='/vendor/fflate.js';s.onload=()=>{s.remove();globalThis.fflate?resolve(globalThis.fflate):reject(new Error('压缩组件不可用'));};s.onerror=()=>{s.remove();reject(new Error('无法加载本地压缩组件'));};document.head.appendChild(s);
  });
  try{return await fflatePromise;}catch(e){fflatePromise=null;throw e;}
}
function wereadFromFiles(read){
  const shelf=read('weread/bookshelf.json',{connected:false})||{connected:false};
  const progress=read('weread/progress.json',[]);
  return {binding:shelf.binding,connected:!!shelf.connected,refreshedAt:Number(shelf.refreshedAt)||0,shelf:shelf.shelf??null,progress:Array.isArray(progress)?progress:[],notes:[],chunks:[]};
}
function collectWereadNoteFiles(read){
  const names=read.names||[];
  const notes=[],chunks=[];
  for(const n of names){
    if(!n.startsWith('weread/notes/')||!n.endsWith('.json'))continue;
    const f=read(n,{});
    if(f&&f.note&&typeof f.note==='object'){notes.push(f.note);if(Array.isArray(f.chunks))chunks.push(...f.chunks);}
  }
  return {notes,chunks};
}

export { wereadFromFiles, collectWereadNoteFiles, loadFflate, enc, dec, accountHeaders, currentAccount };
