import {netdisk,diskPages,scopeText} from './baidu.js';
import {naturalSort,appendFiles} from '../core/natural-sort.js';
import {diskUrl} from '../core/baidu-share.js';
import {state,save} from '../core/store.js';
import {COLORS} from '../core/config.js';
import {esc,uid,toast,copyText} from '../core/util.js';
import {openModal,closeModal} from '../ui/modal.js';
import {render} from '../ui/shell.js';
import {download} from './backup.js';
const video=/\.(mp4|mkv|flv|mov|avi|webm)$/i;
const parent=path=>path.slice(0,path.lastIndexOf('/'))||'/';
export function diskButtons(r){
  return (r.shareCode?'<button class="btn sm" data-share="'+esc(r.id)+'">复制提取码并打开链接</button>':'')+
    (r.baiduPath&&!r.baiduIsDir&&r.fileSize<=20971520&&/\.(md|pdf|txt|png|webp|jpe?g)$/i.test(r.baiduPath)?'<button class="btn sm" data-download="'+esc(r.id)+'">经本站代理下载</button>':'');
}
function mount(file,course){
  let r=state.resources.find(x=>x.baiduFsId===file.fsId);
  if(!r){
    r={id:uid('r'),title:file.name,cat:'baidu',url:diskUrl(file.isDir?file.path:parent(file.path)),createdAt:Date.now(),note:'',
      baiduPath:file.path,baiduFsId:file.fsId,baiduIsDir:file.isDir,fileSize:file.size};
    state.resources.unshift(r);
  }
  if(course&&!course.localRes.includes(r.id))course.localRes.push(r.id);
  if(save()){closeModal();render();toast('已挂载 '+r.title,'ok');}
}
async function add(files,course,dir,rootId){
  if(!files.length)return toast('没有可导入的文件');
  for(let i=0;i<files.length;i+=100){
    const batch=files.slice(i,i+100),meta=await netdisk('metas',{fsIds:batch.map(f=>f.fsId)});
    for(const f of batch)f.durationSec=meta.find(m=>m.fsId===f.fsId)?.durationSec;
  }
  if(course&&!state.courses.includes(course))throw Error('课程已变化，请重新选择');
  const c=course||{id:uid('c'),title:dir.split('/').pop()||'百度网盘',platform:'baidu',url:diskUrl(dir),color:COLORS[state.courses.length%COLORS.length],createdAt:Date.now(),localRes:[],episodes:[],archived:false,note:'',lastStudied:'',completedAt:'',examSubject:''};
  c.baiduDir=dir;if(rootId)c.baiduRootFsId=rootId;else delete c.baiduRootFsId;
  const count=appendFiles(c,files,()=>uid('ep'));
  if(!course)state.courses.push(c);
  if(save()){closeModal();render();toast('新增 '+count+' 讲 · 已有课时保持不变','ok');}
}
const list=(dir,recursive)=>diskPages('list?'+new URLSearchParams({dir,recursive:recursive?'1':'0'}));
function failure(e){toast(e.message,'err');}
async function browse(mode,course){
  const status=await netdisk('status');
  if(!status.connected)throw Error('请先在设置授权，或直接粘贴网盘分享链接');
  const root=status.mode==='full'?'/':status.root;
  if(mode==='sync'){
    const files=(await list(course.baiduDir,true)).filter(f=>!f.isDir&&video.test(f.name)).sort((a,b)=>naturalSort(a.path,b.path));
    return add(files,course,course.baiduDir,course.baiduRootFsId);
  }
  const resource=mode==='mount';
  openModal({title:resource?'挂载网盘资料':'从百度网盘导入目录',body:'<p>'+esc(scopeText(status))+'</p><div class="diskForm"><nav id="diskCrumbs"></nav><input id="diskSearch" placeholder="筛选文件名">'+
    (resource?'':'<label><input type="checkbox" id="videoOnly" checked> 仅视频</label><label><input type="checkbox" id="recursive"> 包含子目录</label>')+'<div id="diskRows"></div></div>',
    foot:'<button class="btn ghost" data-act="close-modal">取消</button>'+(resource?'':'<button class="btn primary" id="diskImport">导入所选</button>')});
  const el=id=>document.getElementById(id),rows=el('diskRows'),query=el('diskSearch'),recursive=el('recursive'),only=el('videoOnly'),submit=el('diskImport');
  let dir=root,rootId,items=[],seq=0;
  function visible(f){return (!only?.checked||f.isDir||video.test(f.name))&&f.name.toLowerCase().includes(query.value.toLowerCase());}
  function draw(){
    rows.innerHTML=items.map((f,i)=>!visible(f)?'':'<div class="row">'+(f.isDir?'<button class="btn" data-enter="'+i+'">进入</button>':resource?'':'<input type="checkbox" aria-label="导入" data-pick="'+i+'" '+(f.off?'':'checked')+'>')+
      '<span>'+esc(f.path.slice(dir==='/'?1:dir.length+1))+'</span>'+(resource?'<button class="btn sm" data-mount="'+i+'">挂载</button>':f.isDir?'':'<button class="btn sm" data-up="'+i+'">↑</button><button class="btn sm" data-down="'+i+'">↓</button>')+'</div>').join('')||'当前目录没有匹配项';
  }
  async function load(path,id){
    const n=++seq;
    if(submit)submit.disabled=true;
    rows.textContent='正在读取…';query.value='';items=[];
    const data=await list(path,recursive?.checked);
    if(!rows.isConnected||n!==seq)return;
    dir=path;rootId=id;
    const crumbs=[root];let part=root==='/'?'':root;
    for(const bit of path.slice(root.length).split('/').filter(Boolean)){part+='/'+bit;crumbs.push(part);}
    el('diskCrumbs').innerHTML=crumbs.map(p=>'<button class="btn sm" data-dir="'+esc(p)+'">'+esc(p.split('/').pop()||'/')+'</button>').join(' / ');
    items=data.sort((a,b)=>naturalSort(a.path,b.path));draw();if(submit)submit.disabled=false;
  }
  rows.onchange=e=>{items[e.target.dataset.pick].off=!e.target.checked;};
  rows.onclick=e=>{
    const d=e.target.dataset;
    if(d.enter){const f=items[d.enter];load(f.path,f.fsId).catch(failure);}
    if(d.mount)mount(items[d.mount],course);
    if(d.up||d.down){
      const i=Number(d.up||d.down),delta=d.up?-1:1;
      let j=i+delta;while(items[j]&&(items[j].isDir||!visible(items[j])))j+=delta;
      if(items[j]){[items[i],items[j]]=[items[j],items[i]];draw();}
    }
  };
  el('diskCrumbs').onclick=e=>{if(e.target.dataset.dir)load(e.target.dataset.dir).catch(failure);};
  query.oninput=draw;
  if(submit){
    only.onchange=draw;recursive.onchange=()=>load(dir,rootId).catch(failure);
    submit.onclick=()=>{submit.disabled=true;add(items.filter(f=>!f.isDir&&!f.off&&visible(f)),course,dir,rootId).catch(failure).finally(()=>{submit.disabled=false;});};
  }
  await load(root);
}
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-disk],[data-share],[data-download]');
  if(!b)return;
  const {disk,share,download:id,cid}=b.dataset;
  if(disk)return browse(disk,state.courses.find(c=>c.id===cid)).catch(failure);
  const r=[...state.resources,...state.courses].find(x=>x.id===(share||id));
  if(share&&/^https?:\/\/pan\.baidu\.com\/s\//i.test(r.url)){copyText(r.shareCode);window.open(r.url,'_blank','noopener');}
  if(id)netdisk('download?fsId='+r.baiduFsId).then(bytes=>download(r.baiduPath.split('/').pop(),bytes,'application/octet-stream')).catch(failure);
},true);
