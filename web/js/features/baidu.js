import {state} from '../core/store.js';
import {esc,toast} from '../core/util.js';
import {protect,uploadBlocks} from '../core/baidu-backup.js';
import {openModal,closeModal,askConfirm} from '../ui/modal.js';
import {fetchCloudBackup,createBackupZip,showRestorePreview,parseAndVerifyBackup} from './backup/index.js';

export async function netdisk(path,body,signal){
  const binary=body instanceof Uint8Array;
  const headers={'X-Study-Account':document.documentElement.dataset.account||''};
  if(body&&!binary)headers['Content-Type']='application/json';
  let res;
  try{res=await fetch('/api/baidu/'+path,{headers,method:body?'POST':'GET',body:binary?body:JSON.stringify(body),signal});}
  catch(err){
    if(err.name==='AbortError')throw err;
    throw Error('网盘连接中断，请检查网络后重试');
  }
  if(res.ok&&path.startsWith('download?'))return new Uint8Array(await res.arrayBuffer());
  const data=await res.json().catch(()=>{throw Error('网盘暂时没有响应，请稍后重试');});
  if(!res.ok)throw Error(({baidu_auth_expired:'请到设置重新授权百度网盘',baidu_key_missing:'网盘尚未启用，请联系管理员完成配置'})[data.error]||'网盘请求失败，请检查目录、权限或网络');
  return data;
}
export async function diskPages(route){
  const rows=[];
  for(let start=0;;start+=200){
    const batch=await netdisk(route+(route.includes('?')?'&':'?')+'start='+start);
    rows.push(...batch);
    if(batch.length<200)return rows;
    if(start>0&&batch[0].fsId===rows[0].fsId)throw Error('网盘返回了重复文件，请稍后重新加载目录');
  }
}
export function scopeText(s){
  return s.mode==='full'?'全盘模式，可访问 /':'应用沙箱模式，请将课程和资料移至 '+s.root+'/';
}
const field=id=>document.getElementById(id);
async function settings(){
  const s=await netdisk('status');
  const quota=s.connected?await netdisk('status?quota=1').catch(()=>null):null;
  const usage=quota?.total?' · 已用 '+(quota.used/1073741824).toFixed(1)+' / '+(quota.total/1073741824).toFixed(1)+' GiB':'';
  const auth=(s.managed?'使用服务端配置':'<p>个人应用授权需要以下三项信息。网页授权请在百度应用后台设置回调地址 <code>'+esc(location.origin+'/api/baidu/callback')+'</code>。也可以选择手动授权。</p>'+
    '<label>AppKey<input id="diskClient" required maxlength="511" autocomplete="off"></label><label>SecretKey<input id="diskSecret" required maxlength="511" type="password" autocomplete="new-password"></label><label>应用目录名<input id="diskApp" required maxlength="99" placeholder="只填名称，不含 /apps/"></label><div id="diskError" role="alert"></div>')+
    '<div class="row"><button class="btn" data-bd="web">网页授权</button><button class="btn" data-bd="oob">手动授权</button></div>';
  openModal({title:'百度网盘',body:'<div class="diskForm">'+(s.connected?'<p>'+esc(s.name)+usage+' · '+esc(scopeText(s))+'</p><button class="btn" data-bd="disconnect">断开连接</button>':'')+
    (s.configured?auth:'网盘连接尚未启用，请联系站点管理员完成加密配置')+'</div>',foot:'<button class="btn" data-act="close-modal">关闭</button>'});
}
let ctrl;
async function run(action,b){
  if(action==='settings')return settings();
  if(action==='disconnect')return askConfirm('断开百度网盘？','保留课程、进度与挂载记录。',()=>{netdisk('disconnect',{}).then(settings).catch(e=>toast(e.message,'err'));});
  if(action==='web'||action==='oob'){
    const data={clientId:field('diskClient')?.value.trim(),clientSecret:field('diskSecret')?.value,appName:field('diskApp')?.value.trim()};
    const personal=field('diskClient');
    if(personal){
      const invalid=!data.clientId?['diskClient','请填写百度应用的 AppKey']:
        !data.clientSecret.trim()?['diskSecret','请填写百度应用的 SecretKey']:
        !data.appName||/[\\/]/.test(data.appName)||data.appName.includes('..')?['diskApp','请填写应用目录名，不要输入路径']:null;
      field('diskError').textContent=invalid?invalid[1]:'';
      if(invalid){field(invalid[0]).focus();return;}
      data.clientSecret=data.clientSecret.trim();
      field('diskSecret').value='';
    }
    const buttons=b.parentElement.querySelectorAll('button');
    for(const button of buttons)button.disabled=true;
    let r;
    try{r=await netdisk('auth-url?mode='+action,personal?data:undefined,AbortSignal.timeout(20000));}
    finally{for(const button of buttons)button.disabled=false;}
    if(!b.closest('#modal.on'))return;
    if(action==='web'){location.assign(r.url);return;}
    openModal({title:'手动授权',body:'<a target="_blank" rel="noopener noreferrer" href="'+esc(r.url)+'">打开百度授权页</a><label class="field">10 分钟内粘贴授权码<input id="diskCode" type="password"></label>',
      foot:'<button class="btn primary" data-bd="exchange" data-state="'+esc(r.state)+'">连接</button>'});
    return;
  }
  if(action==='exchange'){await netdisk('exchange',{state:b.dataset.state,code:field('diskCode').value.trim()});return settings();}
  if(action==='cancel'){ctrl?.abort();return closeModal();}
  if(action==='upload'){
    const s=await netdisk('status');if(!s.connected)return settings();
    openModal({title:'完整 ZIP 同步至百度网盘',body:'<label class="field">本地加密口令（留空将明文上传，包含健康与学习记录）<input id="diskPass" type="password" autocomplete="new-password"></label><progress id="diskProgress" value="0" max="1"></progress>',
      foot:'<button class="btn" data-bd="cancel">取消</button><button class="btn primary" data-bd="start" data-root="'+esc(s.root)+'">开始上传</button>'});return;
  }
  if(action==='start'){
    const pass=field('diskPass').value,progress=field('diskProgress');
    field('diskPass').value='';b.disabled=true;
    ctrl=new AbortController();
    const signal=ctrl.signal,cloud=await fetchCloudBackup();
    if(!cloud.complete)throw Error('云端数据不完整，已停止上传');
    const {bytes}=await createBackupZip(state,cloud);
    const stamp=new Date(Date.now()+28800000).toISOString().slice(0,19).replace(/[-:]/g,'').replace('T','-');
    const path=b.dataset.root+'/学习打卡备份/study-backup-'+stamp+'.zip'+(pass?'.enc':'');
    await uploadBlocks(pass?await protect(bytes,pass):bytes,path,netdisk,x=>{progress.value=x;},signal);
    if(progress.isConnected)closeModal();toast('备份已上传','ok');return;
  }
  if(action==='history'){
    if(!(await netdisk('status')).connected)return settings();
    const rows=(await diskPages('backup/list')).sort((a,c)=>c.name.localeCompare(a.name));
    openModal({title:'网盘备份历史',body:rows.map((r,i)=>'<p>'+esc(r.name)+' · '+Math.ceil(r.size/1024)+' KB <button class="btn" data-bd="pull" data-index="'+i+'">拉取并恢复</button></p>').join('')||'暂无备份',
      foot:rows.length>10?'<button class="btn" data-bd="prune">仅保留最近 10 份</button>':undefined});
    document.querySelectorAll('[data-bd="pull"],[data-bd="prune"]').forEach(x=>{x.filesList=rows;});return;
  }
  if(action==='prune'){
    const ids=b.filesList.slice(10).map(r=>r.fsId);
    return askConfirm('删除 '+ids.length+' 份旧备份？','仅保留最近 10 份。',()=>{
      (async()=>{while(ids.length)await netdisk('backup/delete',{fsIds:ids.splice(0,100)});await run('history');})().catch(e=>toast(e.message,'err'));
    });
  }
  if(action==='pull'||action==='decrypt'){
    const r=b.record||b.filesList[b.dataset.index];
    if(r.encrypted&&action==='pull'){
      openModal({title:'本地解密',body:'<label>口令<input type="password" id="diskUnlock"></label>',foot:'<button class="btn" data-bd="decrypt">校验备份</button>'});
      document.querySelector('[data-bd="decrypt"]').record=r;return;
    }
    const pass=field('diskUnlock')?.value;
    const bytes=await netdisk('download?fsId='+r.fsId);
    showRestorePreview(await parseAndVerifyBackup(r.encrypted?await protect(bytes,pass,true):bytes),r.name);
  }
}
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-bd]');
  if(b)run(b.dataset.bd,b).catch(err=>{b.disabled=false;toast(err.name==='AbortError'?'已取消':err.message,'err');});
});
