import {normalize,save,storageStatus} from '../core/store.js';
import {toast,esc,dstr,hhmm} from '../core/util.js';
import {openModal,closeModal} from '../ui/modal.js';
import {render} from '../ui/shell.js';
import {download} from './backup.js';

async function historyData(revision='') {
  const response=await fetch('/api/study?history='+revision,{cache:'no-store',
    headers:{'X-Study-Account':document.documentElement.dataset.account}});
  if(!response.ok)throw Error();
  return response.json();
}
async function browse() {
  const rows=await historyData();
  openModal({title:'云端历史版本',body:'<p>保留最近 30 个被替换的版本。恢复前可下载备份，文件本体不包含在内。</p>'+
    (rows.map(row=>'<p><button class="btn" data-version="'+row.revision+'">第 '+row.revision+' 版 · '+
      esc(dstr(row.updated_at) + ' ' + hhmm(row.updated_at))+'　查看</button></p>').join('')||'<p>暂无旧版本。下次云端更新后，当前版本会自动保留。</p>'),
    foot:'<button class="btn" data-act="close-modal">关闭</button>'});
  document.querySelectorAll('[data-version]').forEach(btn=>{btn.onclick=async()=>{
    try {
      const rev=btn.dataset.version, data=normalize(await historyData(rev));
      if(!btn.isConnected)return;
      const original=storageStatus.snapshot;
      openModal({title:'恢复第 '+rev+' 版？',body:'<p>'+data.courses.length+' 门课程 · '+Object.keys(data.days).length+
        ' 天记录 · '+data.algo.problems.length+' 道题 · '+data.tasks.length+' 项任务</p>'+
        '<p>确认会替换当前账号的学习数据并同步到其他设备。原版本将保留在云端历史中。</p>'+
        '<button class="btn" id="historyDownload">下载此版 JSON</button>',okText:'确认恢复并同步',onOk(){
          if(original!==storageStatus.snapshot || document.querySelector('#cloudPanel').dataset.status!=='ok'){
            toast('数据有变化或同步还未完成，请同步后重新打开','err');return false;
          }
          if(!save(data))return false;
          closeModal();render();toast('已恢复，请等待顶部显示已同步','ok');
        }});
      document.getElementById('historyDownload').onclick=()=>download('学习记录-v'+rev+'.json',JSON.stringify(data,null,2),'application/json');
    } catch {toast('该版本暂时无法读取，请刷新列表重试','err');}
  };});
}
document.addEventListener('click',e=>{
  if(e.target.id==='historyList')browse().catch(()=>toast('读取历史失败，请检查网络或重新登录','err'));
});
