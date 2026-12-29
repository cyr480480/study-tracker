import {esc} from '../core/util.js';
import {invalidate} from '../core/remote-cache.js';

export function githubSync({channel,repo,stamp,refresh,failed,update}){
  const garmin=channel==='health',id=garmin?'garminConfig':'ankiSyncDialog';
  const title=garmin?'配置佳明手动采集':'AnkiWeb 同步设置';
  let collecting=false,notice='';
  const paint=()=>update(collecting,notice);
  async function requestCollection(action,token){
    const response=await fetch('/api/'+channel+'/collect',{method:'POST',signal:AbortSignal.timeout(22000),
      headers:{'Content-Type':'application/json',[garmin?'X-Garmin-Request':'X-Anki-Request']:'1'},body:JSON.stringify({action,token})});
    const data=await response.json();
    if(!response.ok)throw new Error(data.error);
    return data.state;
  }
  function configureCollection(){
    if(collecting||document.getElementById(id))return;
    const dialog=document.createElement('dialog');
    dialog.id=id;
    dialog.setAttribute('aria-label',title);dialog.className='card';
    dialog.innerHTML=`<form method="dialog" autocomplete="off">
      <h3>${title}</h3>
      <p>在 GitHub <a target="_blank" rel="noopener noreferrer" href="https://github.com/settings/personal-access-tokens/new?name=${garmin?"Garmin":"AnkiWeb"}%20sync&amp;target_name=${esc(repo().split("/")[0])}&amp;actions=write">创建细粒度令牌 ↗</a>，只选择 <strong>${esc(repo()||(garmin?"garmin-health-daily":"Anki 云任务"))}</strong> 仓库，授予 Actions 读写权限。</p>
      <label>GitHub 细粒度令牌<input type="password" autocomplete="new-password" required maxlength="261" placeholder="github_pat_…"></label>
      <p class="help">首次同步请求获准后，令牌将加密保存在站点后台。移除配置不会影响每日定时任务。</p>
      <div class="head-actions"><button class="btn primary" value="save">保存并${garmin?"采集":"同步"}</button>
      <button class="btn" value="cancel" formnovalidate>取消</button>
      <button class="btn ghost" value="remove" formnovalidate>移除配置</button></div></form>`;
    document.body.append(dialog);
    dialog.onclose=()=>{
      const input=dialog.querySelector('input'),value=input.value.trim();
      input.value='';dialog.remove();
      if(dialog.returnValue==='save'&&value)startCollection(value);
      if(dialog.returnValue==='remove')removeCollection();
    };
    dialog.showModal();
  }
  async function removeCollection(){
    collecting=true;
    notice='正在移除配置…';paint();
    try{
      await requestCollection('remove');
      notice='已移除手动同步配置，定时同步不受影响。';
    }catch{notice='移除失败，请稍后重试。';}
    finally{collecting=false;paint();}
  }
  async function startCollection(token){
    if(collecting)return;
    const account=document.documentElement.dataset.account;
    const previous=stamp();
    collecting=true;notice='正在提交同步请求…';paint();
    try{
      let status=await requestCollection('start',token);
      token='';
      notice=garmin?'已提交，请确保手表已同步到 Garmin Connect。':'已提交云端同步，请确保手机端已点击 Anki 同步。';paint();
      const delay=garmin?10000:6000;
      for(let i=0;i<(garmin?40:30);i++){
        await new Promise(resolve=>setTimeout(resolve,delay));
        if(account!==document.documentElement.dataset.account)return;
      if(status==='pending')status=await requestCollection('status');
        if(status==='pending')continue;
        invalidate(channel);
        await refresh();
        if(status==='failed'){notice='同步失败，请查看 GitHub Actions 日志。';return;}
        if(failed()){notice='暂时无法读取同步结果，请稍后刷新云端。';return;}
        if(stamp()>previous){
          notice=garmin?'已更新今日数据。':'已从官方 AnkiWeb 更新最新数据。';return;
        }
        if(status==='success'){
          notice=garmin?'采集完成，尚未读到新的今日记录，请稍后刷新云端。':'同步完成，未发现更新的 AnkiWeb 记录，请确认手机端已点击同步。';return;
        }
      }
      notice='尚未确认同步结果，请查看任务日志，稍后刷新云端。';
    }catch(err){
      if(err.message==='setup'){collecting=false;notice='';configureCollection();return;}
      notice=({token:'令牌无效或权限不足，请在同步设置中重新配置。',busy:'请求过于频繁，请稍后再试。',config:'同步尚未配置完成，请联系站点管理员。',account:'仅站点唯一所有者可同步。',signin:'请重新登录后再试。'})[err.message]||'同步请求失败，请稍后重试。';
    }finally{collecting=false;paint();}
  }

  return {startCollection,configureCollection};
}
