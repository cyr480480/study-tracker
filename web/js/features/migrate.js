import { newState, normalize, save, storageStatus } from '../core/store.js';
import { openModal, closeModal } from '../ui/modal.js';
import { render } from '../ui/shell.js';
import { esc } from '../core/util.js';
import { mergeRecords } from './sync-merge.js';

function inform(text) {
  const el = document.getElementById('migrationNotice');
  el.hidden = false;
  el.textContent = text;
}

function summary(data) {
  return data.courses.length + ' 门课程，' + data.algo.problems.length + ' 道题，' +
    Object.keys(data.days).length + ' 天记录，' + data.tasks.length + ' 项任务，' + data.examLogs.length + ' 条考研记录，' + data.resources.length + ' 项资源';
}

function preview(input) {
  try {
    if (storageStatus.failed) throw Error('本机数据尚未修复，请先在设置里备份原始数据');
    if (!document.getElementById('cloudChoices').hidden) throw Error('请先处理同步冲突，再重新发起迁移');
    if (document.getElementById('modal').classList.contains('on')) throw Error('请先关闭当前编辑窗口，再重新发起迁移');
    const data = normalize(input);
    if (!(data.courses.length || data.resources.length || Object.keys(data.days).length ||
        data.algo.problems.length || data.algo.history.length || data.examLogs.length || data.tasks.length)) throw Error('这份备份里没有学习记录');
    const original = storageStatus.snapshot;
    const current = normalize(JSON.parse(original));
    const empty = newState();
    const compare = prefer => mergeRecords(empty, data, current, prefer);
    const result = compare('remote');
    const conflicts = result.conflicts;
    const describe = value => esc(JSON.stringify(value)?.slice(0,120) || '空');
    let options = '';
    if (conflicts.length) {
      options = '<div class="help">有 ' + conflicts.length + ' 处内容不同，请选择冲突时保留的版本。两端独有的记录都会加入。</div>' +
        '<div style="max-height:200px;overflow:auto;overflow-wrap:anywhere">' +
        conflicts.map(c => '<p>' + esc(c.path.join(' / ')) + '<br>本站　' + describe(c.remote) +
          '<br>导入　' + describe(c.local) + '</p>').join('') + '</div>' +
        '<label class="field">遇到冲突时<select id="migrationPreference"><option value="remote">保留本站内容</option>' +
        '<option value="local">使用导入内容</option></select></label>';
    }
    openModal({
      title:'合并本地学习记录',
      body:'<div class="form-grid"><b>待导入　' + summary(data) + '</b><div>本站已有　' + summary(current) +
        '</div><div>合并后　' + summary(result.state) + '</div>' + options +
        '<div class="help">按记录编号合并。原文件和本地版本会保留，文件本体不上传。合并后请等顶部显示「已同步」。</div></div>',
      okText:'确认合并',
      onOk() {
        if (storageStatus.snapshot !== original) {
          closeModal();
          preview(data);
          return false;
        }
        try {
          const chosen = document.getElementById('migrationPreference')?.value || 'remote';
          const merged = normalize(compare(chosen).state);
          if (!save(merged)) return false;
          closeModal();
          render();
          inform('已合并到本站。请查看上方同步状态，显示「已同步」后再切换设备。');
        } catch { inform('合并校验失败，原记录未更改，请检查备份。'); }
        return true;
      }
    });
    inform('已读取本地记录，请核对后确认合并。');
  } catch (err) {
    inform('暂未导入。' + err.message);
  }
}

export function startMigration(initialSync) {
  document.addEventListener('change',async event => {
    const el = event.target;
    if (el.id !== 'mergeFile' || !el.files.length) return;
    const file = el.files[0];
    el.value = '';
    try {
      await initialSync;
      preview(JSON.parse(await file.text()));
    } catch { inform('无法读取备份，请选择学习打卡导出的 JSON 文件。'); }
  });
  const nonce = new URLSearchParams(location.hash.split('?')[1]).get('transfer');
  if (!nonce || !/^[a-f0-9-]{36}$/.test(nonce)) return;
  history.replaceState(null,'',location.pathname+'#/settings');
  const opener = window.opener;
  const fallback = '没有收到双击版记录。请在原页面点「备份数据」，再在下方选择「合并本地备份」。';
  if (!opener) return inform(fallback);
  inform('正在接收原页面的学习记录…');
  const timer = setTimeout(() => {
    window.removeEventListener('message',receive);
    inform(fallback);
  },8000);
  async function receive(e) {
    if (e.source !== opener || e.origin !== 'null' || e.data?.type !== 'study-copy' || e.data.nonce !== nonce) return;
    window.removeEventListener('message',receive);
    clearTimeout(timer);
    opener.postMessage({type:'study-received',nonce},'*');
    await initialSync;
    preview(e.data.state);
  }
  window.addEventListener('message',receive);
  // file: 窗口没有可指定的 HTTPS 源。只发握手编号，不回传账号、记录或凭据。
  opener.postMessage({type:'study-ready',nonce},'*');
}
