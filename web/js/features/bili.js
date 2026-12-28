import { biliPagesFromData } from '../core/catalog.js';
/* =========================================================
 * 从 B 站链接识别分 P 选集并导入课时
 * 由 legacy/split.mjs 从原 app.js 按行切分而来，函数体未改写
 * =======================================================*/
import { $, esc, toast } from '../core/util.js';
import { save } from '../core/store.js';
import { normalizeEpisodes, parseEpText } from './episodes.js';
import { openModal, closeModal } from '../ui/modal.js';
import { render } from '../ui/shell.js';

/* ---------------- B 站选集识别 ---------------- */
function parseBiliUrl(text) {
  var raw = String(text || '').trim();
  if (!raw) return null;
  var m = raw.match(/(BV[0-9A-Za-z]{10})(?![0-9A-Za-z])/i);
  var av = raw.match(/av(\d{1,18})(?!\d)/i);
  var p = raw.match(/[?&#]p=(\d{1,4})/);
  if (!m && !av) return null;
  var id = m ? 'BV' + m[1].slice(2) : ('av' + av[1]);
  return {
    id: id,
    page: p ? Math.max(1, Number(p[1])) : 1,
    raw: raw
  };
}

// 双击版在每次识别时重读本地工具生成的缓存，不需要常驻服务或迁移学习数据。
function localBiliCatalog(id) {
  if (location.protocol !== 'file:') return Promise.resolve(null);
  return new Promise(function (resolve) {
    var script = document.createElement('script');
    script.src = 'local-bili/catalog.js?t=' + Date.now();
    script.onload = function () {
      try {
        var bytes = Uint8Array.from(atob(window.__studyCatalogs), function (ch) { return ch.charCodeAt(0); });
        var list = JSON.parse(new TextDecoder().decode(bytes));
        var match = list.find(function (item) { return item.bvid === id || 'av' + item.aid === id; });
        resolve(biliPagesFromData(match, id));
      } catch (_e) { resolve(null); }
      finally { delete window.__studyCatalogs; script.remove(); }
    };
    script.onerror = function () { script.remove(); resolve(null); };
    document.body.appendChild(script);
  });
}

function readBiliFile(input) {
  var file = input.files[0];
  if (!file || !modalBili) return;
  input.value = '';
  clearBiliPreview();
  var request = modalBili.request;
  var info = parseBiliUrl($('#biliUrl').value);
  if (file.size > 8 * 1024 * 1024) {
    biliRenderPreview(null, '文件过大，请选择小于 8 MB 的选集 JSON 文件。');
    return;
  }
  file.text().then(function (text) {
    if (!modalBili || request !== modalBili.request) return;
    var raw = JSON.parse(text);
    var parsed = biliPagesFromData(raw);
    if (!parsed) throw new Error('format');
    if (info && !biliPagesFromData(raw, info.id)) {
      biliRenderPreview(null, '文件中的视频编号与输入框不一致，请核对链接或清空输入框后重新选择。');
      return;
    }
    $('#biliUrl').value = 'https://www.bilibili.com/video/' + parsed.bvid;
    biliRenderPreview(parsed, null, '目录文件');
  }).catch(function () {
    if (modalBili && request === modalBili.request) biliRenderPreview(null, '无法读取选集，请选择 B 站目录 JSON 文件，不能使用打卡备份。');
  });
}

function openBiliImport(course) {
  openModal({
    title: '从 B 站导入选集 · ' + course.title,
    body:
      '<div class="bili-box">' +
        '<div class="help" style="font-size:12px">输入 B 站视频链接、BV 号或 av 号。b23.tv 短链请先打开并复制完整链接。</div>' +
        '<div class="bili-row"><input id="biliUrl" placeholder="https://www.bilibili.com/video/BV1xx411c7mD?p=1"></div>' +
        '<div class="row bili-actions">' +
          '<button class="btn primary" data-act="bili-fetch">识别选集</button>' +
          '<label class="btn file-btn">选择目录文件<input id="biliFile" type="file" accept=".json,application/json"></label>' +
          '<button class="btn" data-act="bili-paste">粘贴目录文字</button>' +
        '</div>' +
        '<div id="biliResult" aria-live="polite"></div>' +
      '</div>',
    foot: '<button class="btn ghost" data-act="close-modal">取消</button>' +
      '<button class="btn primary" data-act="bili-confirm" disabled>导入选中（0 节）</button>',
    onOk: function () { return false; } // 交给 bili-confirm 处理
  });
  modalBili = { course: course, items: [], selected: [], filter: '' };
  $('#biliUrl').value = parseBiliUrl(course.url) ? course.url : '';
}

var modalBili = null;

function biliUpdateConfirmLabel() {
  if (!modalBili) return;
  var n = modalBili.selected.filter(Boolean).length;
  var total = modalBili.items.length;
  var btn = $('[data-act="bili-confirm"]');
  if (btn) btn.disabled = n === 0;
  if (btn) btn.textContent = '导入选中（' + n + ' 节）';
  var info = $('#biliSelInfo');
  if (info) info.innerHTML = '已选 <b>' + n + '</b> / ' + total + ' 节';
}

// 只重绘列表（保留滚动位置），单项勾选不重绘
function biliRenderList() {
  var box = $('#biliList');
  if (!box || !modalBili) return;
  var sc = box.scrollTop;
  var q = (modalBili.filter || '').toLowerCase();
  var rows = modalBili.items.map(function (p, i) { return { p: p, i: i }; })
    .filter(function (r) { return !q || String(r.p.title || '').toLowerCase().indexOf(q) >= 0; });
  box.innerHTML = rows.length ? rows.map(function (r) {
    return '<label class="bili-item">' +
      '<input type="checkbox" class="chk bili-chk" data-i="' + r.i + '"' + (modalBili.selected[r.i] ? ' checked' : '') + '>' +
      '<span class="bi-n">' + (r.i + 1) + '</span>' +
      '<span class="bi-t" title="' + esc(r.p.title) + '">' + esc(r.p.title) + '</span>' +
      '</label>';
  }).join('') : '<div class="help" style="padding:8px">没有匹配的课时，换个关键词试试</div>';
  box.scrollTop = sc;
  biliUpdateConfirmLabel();
}

function biliRenderPreview(data, err, source) {
  var box = $('#biliResult');
  if (!box) return;
  if (err) {
    box.innerHTML = '<div class="bili-err">' + esc(err) + '</div>' +
      (source === 'online' ? '<div class="help bili-help">' +
        (location.protocol === 'file:' ? '双击项目里的 <b>获取B站选集.bat</b>，粘贴链接并按回车。完成后回到这里，再点「识别选集」。' :
          '可以选择本机目录工具生成的 JSON 文件，或点「粘贴目录文字」。') + '</div>' : '');
    return;
  }
  if (!data || !data.pages.length) {
    box.innerHTML = '<div class="bili-err">没识别到分 P 列表，可能这是单集视频。可以只导入这一集，或改用「粘贴目录文字导入」。</div>';
    return;
  }
  modalBili.items = data.pages;
  modalBili.selected = data.pages.map(function () { return true; }); // 默认全选
  modalBili.filter = '';
  var total = data.pages.length;
  box.innerHTML =
    '<div class="bili-sum">' + esc(source || '在线目录') + ' · 共 <b>' + total + '</b> 节' +
      (data.title ? '：' + esc(data.title) : '') +
      '<span class="bili-tip">默认全选，可按需取消 / 只导入一部分</span></div>' +
    '<div class="bili-tools">' +
      '<div class="bili-tools-row">' +
        '<input id="biliFilter" placeholder="筛选标题关键词，如：基础篇 / 安装">' +
        '<button class="btn sm" data-act="bili-all">全选</button>' +
        '<button class="btn sm" data-act="bili-none">清空</button>' +
        '<button class="btn sm" data-act="bili-invert">反选</button>' +
        '<button class="btn sm" data-act="bili-visible">只选筛选结果</button>' +
      '</div>' +
      '<div class="bili-tools-row">' +
        '<span class="bili-range-l">按范围</span>' +
        '<input id="biliFrom" type="number" min="1" max="' + total + '" placeholder="起">' +
        '<span class="bili-range-l">–</span>' +
        '<input id="biliTo" type="number" min="1" max="' + total + '" placeholder="止">' +
        '<button class="btn sm" data-act="bili-range">只选该范围</button>' +
        '<span id="biliSelInfo" class="bili-selinfo"></span>' +
      '</div>' +
    '</div>' +
    '<div class="bili-preview" id="biliList"></div>';
  biliRenderList();
}

function biliConfirmImport() {
  if (!modalBili) return;
  var items = modalBili.items.filter(function (_p, i) { return modalBili.selected[i]; });
  if (!items.length) { toast('请先识别选集并勾选课时', 'err'); return; }
  var course = modalBili.course;
  var before = (course.episodes || []).length;
  var existing = new Set((course.episodes || []).map(function (ep) { return ep.url; }));
  var selected = items.length;
  items = items.filter(function (p) { return !existing.has(p.url); });
  if (!items.length) { toast('这些分集已在本课程中，无需重复导入'); return; }
  course.episodes = (course.episodes || []).concat(normalizeEpisodes(items, []));
  if (!save()) return false;
  closeModal();
  toast('已导入 ' + (course.episodes.length - before) + ' 节课时' + (selected > items.length ? '，跳过重复 ' + (selected - items.length) + ' 节' : ''), 'ok');
  render();
}

function openBiliPaste(course) {
  openModal({
    title: '粘贴目录文字 · ' + course.title,
    body: '<div class="form-grid">' +
      '<label class="field"><b>每行一节</b><textarea id="biliPaste" rows="9" placeholder="直接粘贴 B 站右侧的选集列表，例如：&#10;01 课程介绍&#10;02 环境准备&#10;03 第一个程序"></textarea></label>' +
      '<div class="help">会自动去掉行首序号并重新编号；已有的课时会保留完成状态，新加的课时默认未完成。</div>' +
      '</div>',
    okText: '导入并追加',
    onOk: function () {
      var parsed = parseEpText($('#biliPaste').value || '');
      if (!parsed.length) { toast('内容为空', 'err'); return false; }
      var before = (course.episodes || []).length;
      course.episodes = (course.episodes || []).concat(normalizeEpisodes(parsed, []));
      if (!save()) return false;
      closeModal();
      toast('已追加 ' + (course.episodes.length - before) + ' 节课时', 'ok');
      render();
      return true;
    }
  });
}
function handleBiliAction(act, t) {
  if (act === 'bili-fetch') {
    var url = ($('#biliUrl') && $('#biliUrl').value) || '';
    if (!modalBili) return;
    clearBiliPreview();
    var request = modalBili.request;
    var info = parseBiliUrl(url);
    if (!info) {
      biliRenderPreview(null, /b23\.tv/i.test(url) ? '请先打开短链，再复制带 BV / av 号的完整链接' : '没有识别到 BV / av 号，请检查链接');
      return true;
    }
    var btn = t;
    btn.disabled = true;
    btn.textContent = '识别中…';
    function current() { return modalBili && request === modalBili.request; }
    localBiliCatalog(info.id).then(function (local) {
      if (!current()) return;
      if (local) {
        biliRenderPreview(local, null, '本地目录');
        return;
      }
      if(location.protocol==='file:')throw Error('local');
      return fetch('/api/bili?id='+encodeURIComponent(info.id),{credentials:'same-origin',cache:'no-store'})
        .then(r=>r.json()).then(function (data) {
        if (!current()) return;
        var parsed = data?.pages?.length && data;
        if (parsed) biliRenderPreview(parsed);
        else biliRenderPreview(null, (data && data.message && data.code !== 0) ? 'B 站返回：' + data.message : '未取得匹配的分 P 目录。', 'online');
      });
    }).catch(function (e) {
      if (!current()) return;
      var reason = e.message === 'timeout' ? '请求超时。' : '浏览器未能读取 B 站选集。';
      biliRenderPreview(null, '已识别 ' + info.id + '，' + reason, 'online');
    }).finally(function () {
      if (!current()) return;
      btn.disabled = false;
      btn.textContent = '识别选集';
    });
    return true;
  }
  if (act === 'bili-paste') {
    var tgt = modalBili;
    if (!tgt) return true;
    resetBili();
    openBiliPaste(tgt.course);
    return true;
  }
  if (act === 'bili-all') {
    if (!modalBili) return true;
    modalBili.selected = modalBili.items.map(function () { return true; });
    biliRenderList();
    return true;
  }
  if (act === 'bili-none') {
    if (!modalBili) return true;
    modalBili.selected = modalBili.items.map(function () { return false; });
    biliRenderList();
    return true;
  }
  if (act === 'bili-invert') {
    if (!modalBili) return true;
    modalBili.selected = modalBili.selected.map(function (v) { return !v; });
    biliRenderList();
    return true;
  }
  if (act === 'bili-visible') {
    if (!modalBili) return true;
    var bq = (modalBili.filter || '').toLowerCase();
    // 替换式选择：只保留当前筛选结果，避免和默认全选叠加
    modalBili.selected = modalBili.items.map(function (p) {
      return !bq || String(p.title || '').toLowerCase().indexOf(bq) >= 0;
    });
    biliRenderList();
    toast('只保留筛选出的 ' + modalBili.selected.filter(Boolean).length + ' 节', 'ok');
    return true;
  }
  if (act === 'bili-range') {
    if (!modalBili) return true;
    var bTotal = modalBili.items.length;
    var bFrom = Math.max(1, Math.min(bTotal, Number(($('#biliFrom') || {}).value) || 1));
    var bTo = Math.max(1, Math.min(bTotal, Number(($('#biliTo') || {}).value) || bTotal));
    if (bFrom > bTo) { var bSwap = bFrom; bFrom = bTo; bTo = bSwap; }
    // 替换式选择：清空其它，只选中该范围（避免与默认全选叠加）
    modalBili.selected = modalBili.items.map(function (_p, bi) { return bi >= bFrom - 1 && bi < bTo; });
    biliRenderList();
    toast('只选中第 ' + bFrom + '–' + bTo + ' 节，共 ' + (bTo - bFrom + 1) + ' 节', 'ok');
    return true;
  }
  if (act === 'bili-confirm') { biliConfirmImport(); return true; }
  return false;
}

function handleBiliCheckChange(el) {
  if (modalBili) {
    modalBili.selected[Number(el.getAttribute('data-i'))] = el.checked;
    biliUpdateConfirmLabel();
  }
}

function clearBiliPreview() {
  modalBili.items = [];
  modalBili.selected = [];
  modalBili.request = {};
  $('#biliResult').textContent = '';
  var btn = $('[data-act="bili-fetch"]');
  btn.disabled = false;
  btn.textContent = '识别选集';
  biliUpdateConfirmLabel();
}

function handleBiliFilterInput(el) {
  if (modalBili && el.id === 'biliUrl') { clearBiliPreview(); return; }
  if (modalBili) {
    modalBili.filter = el.value;
    biliRenderList();
  }
}

function resetBili() { modalBili = null; }

export {
  readBiliFile, parseBiliUrl, biliPagesFromData,
  openBiliImport, openBiliPaste, biliConfirmImport, biliRenderList,
  biliUpdateConfirmLabel, biliRenderPreview, handleBiliAction, handleBiliCheckChange,
  handleBiliFilterInput, resetBili
};
