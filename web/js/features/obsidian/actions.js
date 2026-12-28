/* =========================================================
 * Obsidian 同步 · 动作与设置变更
 *   事件层（events.js）只认这里导出的两个入口，不碰内部状态
 * =======================================================*/
import { $, toast } from '../../core/util.js';
import { obs, saveObs } from './state.js';
import { obsName } from './format.js';
import { obsPickVault, obsRunSync, obsForget, obsForgetOk, obsApplyPlan, obsCancelPreview } from './write.js';
import { obsDownloadZip } from './zip.js';
import { renderObsidian } from './view.js';

function obsSaveConfig() {
  var box = $('#obsFolder');
  if (box) {
    var v = String(box.value || '').trim();
    obs.folder = obsName(v, '学习打卡');
    if (v !== obs.folder) box.value = obs.folder;
  }
  if (!saveObs()) return;
  renderObsidian();
  toast('设置已保存', 'ok');
}

function handleObsAction(act) {
  if (act === 'obs-pick') { obsPickVault(); return true; }
  if (act === 'obs-sync') { obsRunSync(); return true; }
  if (act === 'obs-preview-apply') { obsApplyPlan(); return true; }
  if (act === 'obs-preview-cancel') { obsCancelPreview(); return true; }
  if (act === 'obs-forget-ok') { obsForgetOk(); return true; }
  if (act === 'obs-download') { obsDownloadZip(); return true; }
  if (act === 'obs-forget') { obsForget(); return true; }
  if (act === 'obs-save') { obsSaveConfig(); return true; }
  return false;
}

function handleObsChange(el) {
  if (el && el.classList && el.classList.contains('obs-scope')) {
    var key = el.getAttribute('data-key');
    obs.scope[key] = !!el.checked;
    saveObs();
    return true;
  }
  if (el && el.id === 'obsFolder') {
    obs.folder = obsName(el.value, '学习打卡');
    el.value = obs.folder;
    saveObs();
    return true;
  }
  return false;
}

export { obsSaveConfig, handleObsAction, handleObsChange };
