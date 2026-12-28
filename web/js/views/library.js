import {diskButtons} from '../features/baidu-course.js';
import {splitShare} from '../core/baidu-share.js';
/* =========================================================
 * 资源库页面 + 资源编辑弹窗
 * 由 legacy/split.mjs 从原 app.js 按行切分而来，函数体未改写
 * =======================================================*/
import { RES_CATS, RES_CAT_MAP } from '../core/config.js';
import { $, esc, uid, toast, isUrl } from '../core/util.js';
import { icon } from '../core/icons.js';
import { state, ui, save } from '../core/store.js';
import { libraryStats, filteredResources, isLocalRes, resourceHost } from '../features/library-data.js';
import { fmtSize, idbPut, idbDel } from '../features/local-files.js';
import { openModal, closeModal } from '../ui/modal.js';

var pendingResFile = null;
var pendingResDir = null;


function renderLibrary(filterOnly = false) {
  var st = libraryStats();
  var list = filteredResources();
  var catsHtml = '<button class="lib-cat ' + (ui.libCat === 'all' ? 'on' : '') + '" data-act="lib-cat" data-cat="all">全部 <span class="n">' + st.total + '</span></button>' +
    RES_CATS.map(function (c) {
      return '<button class="lib-cat ' + (ui.libCat === c.v ? 'on' : '') + '" data-act="lib-cat" data-cat="' + c.v + '">' +
        icon(c.icon, 'chip-ico') + ' ' + c.label + ' <span class="n">' + (st.by[c.v] || 0) + '</span></button>';
    }).join('');

  var cards = list.map(function (r) {
    var cat = RES_CAT_MAP[r.cat] || RES_CAT_MAP.other;
    var local = isLocalRes(r);
    var host = local ? '' : resourceHost(r.url);
    var subtitle;
    if (local) {
      if (r.folderName) {
        subtitle = '文件夹 · ' + (r.fileCount || 0) + ' 个文件 · ' + fmtSize(r.fileSize);
      } else {
        subtitle = r.fileName
          ? '本地文件 · ' + fmtSize(r.fileSize)
          : '本地文件 · 未选择文件';
      }
    } else if (r.url) {
      subtitle = host;
    } else {
      subtitle = '本地收藏 · 无链接';
    }
    var canOpen = !!r.url || local;
    return '<div class="lib-card' + (local ? ' lib-local' : '') + '"' +
      (canOpen ? ' data-act="lib-open" data-id="' + esc(r.id) + '" title="点击打开"' : '') + '>' +
      '<div class="lc-top">' +
        '<span class="lib-ico">' + icon(cat.icon) + '</span>' +
        '<div class="lc-main">' +
          '<span class="lc-t">' + esc(r.title) + '</span>' +
          '<div class="lc-u" title="' + esc(local ? (r.folderName || r.fileName || '') : r.url) + '">' + esc(subtitle) + '</div>' +
        '</div>' +
        (canOpen ? '<span class="lc-open-hint">↗</span>' : '') +
      '</div>' +
      (r.note ? '<div class="lc-note">' + esc(r.note) + '</div>' : '<div class="lc-empty">还没有备注</div>') +
      diskButtons(r)+'<div class="lc-foot">' +
        '<span class="lib-tag">' + cat.label + '</span>' +
        (local ? '<span class="lib-tag local-tag">仅本机</span>' : '') +
        '<span class="lc-acts">' +
          ((r.url || local) ? '<button class="icon-btn" data-act="lib-open" data-id="' + esc(r.id) + '" title="' + (local ? '打开本地文件' : '打开链接') + '">↗</button>' : '') +
          '<button class="icon-btn" data-act="lib-edit" data-id="' + esc(r.id) + '" title="编辑">✎</button>' +
          '<button class="icon-btn" data-act="lib-del" data-id="' + esc(r.id) + '" title="删除">✕</button>' +
        '</span>' +
      '</div>' +
      '</div>';
  }).join('');

  var empty = '<div class="empty"><span class="big">' + icon('bookmark') + '</span>' +
    (st.total ? '这个分类下还没有资源，换个分类或添加一个吧' : '还没有收藏任何资源。<br>把常看的学习网站、文档、书单、工具都存在这里，随时一键打开') +
    '</div>';

  if (filterOnly === true && $('#libGrid')) {
    $('#libGrid').innerHTML = list.length ? cards : empty;
    $('#libCount').textContent = ui.libQuery.trim() ? '匹配 ' + list.length + ' 项' : '';
    return;
  }
  $('#view-library').innerHTML =
    '<div class="page-head"><div><h1>资源库</h1>' +
      '<div class="sub">把学习网站、文档手册、书单和工具收在一处，换个设备也不丢（记得备份）</div></div>' +
      '<div class="head-actions"><button class="btn primary" data-act="lib-add">+ 添加资源</button><button class="btn" data-disk="mount">挂载网盘资料</button></div></div>' +

    '<div class="lib-head">' +
      '<div class="lib-stats">' +
        '<div class="lib-stat">已收藏 <b>' + st.total + '</b> 项</div>' +
        '<div class="lib-stat">学习网站 <b>' + (st.by.site || 0) + '</b></div>' +
        '<div class="lib-stat">文档手册 <b>' + (st.by.doc || 0) + '</b></div>' +
        '<div class="lib-stat">书单资料 <b>' + (st.by.book || 0) + '</b></div>' +
        '<div class="lib-stat">本地文件 <b>' + (st.by.local || 0) + '</b></div>' +
      '</div>' +
      '<div class="lib-cats">' + catsHtml + '</div>' +
      '<div class="toolbar" style="margin-bottom:0">' +
        '<div class="search"><input id="libSearch" placeholder="搜索资源标题 / 备注 / 网址…" value="' + esc(ui.libQuery) + '"></div>' +
        '<span id="libCount" class="hint dim" style="font-size:12px">' + (ui.libQuery.trim() ? '匹配 ' + list.length + ' 项' : '') + '</span>' +
      '</div>' +
    '</div>' +
    '<div class="lib-grid" id="libGrid">' + (list.length ? cards : empty) + '</div>';
}

function refreshLibraryGrid() {
  var box = $('#libGrid');
  if (box) renderLibrary();
}

function resourceFormHtml(r) {
  var cats = RES_CATS.map(function (c) {
    return '<option value="' + c.v + '"' + (r.cat === c.v ? ' selected' : '') + '>' + c.label + '</option>';
  }).join('');
  var isLocal = r.cat === 'local';
  return '<div class="form-grid">' +
    '<label class="field"><b>标题 *</b><input id="rTitle" value="' + esc(r.title || '') + '" placeholder="例如：MDN Web 文档 / 我的 Java 笔记.pdf"></label>' +
    '<div class="row">' +
      '<label class="field"><b>分类</b><select id="rCat">' + cats + '</select></label>' +
      '<button class="btn" data-disk="mount" id="diskPick" '+(r.cat==='baidu'?'':'hidden')+'>选择网盘文件或目录</button>'+
      '<label class="field" id="rUrlWrap" style="display:' + (isLocal ? 'none' : '') + '"><b>网址（可选）</b><input id="rUrl" value="' + esc(r.url || '') + '" placeholder="https://…"></label>' +
    '</div>' +
    '<div class="field" id="rLocalWrap" style="display:' + (isLocal ? '' : 'none') + '">' +
      '<b>本地文件 / 文件夹</b>' +
      '<div class="file-pick">' +
        '<label class="btn file-btn">选择文件<input type="file" id="rFile"></label>' +
        '<label class="btn file-btn">选择文件夹<input type="file" id="rDir" webkitdirectory directory multiple></label>' +
        '<span class="file-name" id="rFileName">' + (r.folderName ? '文件夹：' + esc(r.folderName) + '（' + (r.fileCount || 0) + ' 个文件 · ' + fmtSize(r.fileSize) + '）' : (r.fileName ? esc(r.fileName) + '（' + fmtSize(r.fileSize) + '）' : '未选择')) + '</span>' +
      '</div>' +
      '<div class="help">文件或整个文件夹都会保存在本机浏览器（IndexedDB），不会上传服务器。文件夹最多 300 个文件 / 300MB；支持 PDF、图片、文本、音视频等浏览器能预览的格式。<b>不随 JSON 备份迁移</b>，换设备需重新选择。</div>' +
    '</div>' +
    '<label class="field"><b>备注（可选）</b><textarea id="rNote" rows="3" placeholder="为什么收藏它？怎么用？">' + esc(r.note || '') + '</textarea></label>' +
    '<div class="help">网址类资源不填网址也可以，用来记书单或线下资料；本地内容选“本地文件”分类后点「选择文件」或「选择文件夹」。</div>' +
    '</div>';
}

function openResourceEditor(r, isNew) {
  var data = r || { title: '', url: '', cat: 'site', note: '' };
  pendingResFile = null;
  pendingResDir = null;
  openModal({
    title: isNew ? '添加资源' : '编辑资源',
    body: resourceFormHtml(data),
    okText: isNew ? '添加' : '保存',
    onOk: function () {
      var title = $('#rTitle').value.trim();
      if (!title) { toast('请填写标题', 'err'); return false; }
      var cat = $('#rCat').value;
      var url = ($('#rUrl') && $('#rUrl').value || '').trim();
      const share=splitShare(url);url=share.url;
      var local = cat === 'local';
      if (!local && url && !isUrl(url)) { toast('网址需要以 http(s):// 开头', 'err'); return false; }

      var newFolder = local && pendingResDir && pendingResDir.length ? pendingResDir : null;
      var newFile = local && pendingResFile ? pendingResFile : null;
      if (local && isNew && !newFolder && !newFile) { toast('请选择本地文件或文件夹', 'err'); return false; }
      if (local && !isNew && !newFolder && !newFile && !r.fileName && !r.folderName) { toast('请选择本地文件或文件夹', 'err'); return false; }

      var id = isNew ? uid('r') : r.id;
      var note = $('#rNote').value.trim();
      var originalKey = !isNew && r.cat === 'local' ? r.fileKey || id : '';
      var fileKey = newFile || newFolder ? uid('file') : originalKey;
      var list = state.resources;
      var previousKey = r && r.fileKey || '';

      // 保存元数据（文件已写入 / 写入中）
      function finish(meta) {
        if (meta && (list !== state.resources || (!isNew && (!list.includes(r) || (r.fileKey || '') !== previousKey)))) {
          idbDel(fileKey);
          toast('资源列表已更改，请重新选择文件', 'err');
          return false;
        }
        var fileMeta = meta && !meta.folder ? meta : null;
        var folderMeta = meta && meta.folder ? meta : null;
        if (isNew) {
          state.resources.unshift({
            ...share,id: id, fileKey: fileKey, title: title, url: local ? '' : url, cat: cat, note: note,
            createdAt: Date.now(),
            fileName: fileMeta ? fileMeta.name : '',
            folderName: folderMeta ? folderMeta.name : '',
            fileCount: folderMeta ? folderMeta.count : 0,
            fileSize: meta ? meta.size : 0,
            fileType: fileMeta ? fileMeta.type : ''
          });
        } else {
          if(r.url!==url||cat!=='baidu'){delete r.baiduPath;delete r.baiduFsId;delete r.baiduIsDir;}
          if(r.url!==url)delete r.shareCode;
          if(share.shareCode)r.shareCode=share.shareCode;
          r.title = title;
          r.cat = cat;
          r.fileKey = local ? fileKey : '';
          r.note = note;
          r.url = local ? '' : url;
          if (meta) {
            r.fileName = fileMeta ? fileMeta.name : '';
            r.folderName = folderMeta ? folderMeta.name : '';
            r.fileCount = folderMeta ? folderMeta.count : 0;
            r.fileSize = meta.size;
            r.fileType = fileMeta ? fileMeta.type : '';
          } else if (!local&&!r.baiduFsId) {
            r.fileName = ''; r.folderName = ''; r.fileCount = 0; r.fileSize = 0; r.fileType = '';
          }
        }
        if (originalKey && !local) {
          state.courses.forEach(function (c) { c.localRes = (c.localRes || []).filter(function (v) { return v !== id; }); });
        }
        if (!save()) {
          if (meta) idbDel(fileKey);
          return false;
        }
        if (originalKey && (!local || originalKey !== fileKey)) idbDel(originalKey);
        if (!meta) closeModal();
        renderLibrary();
        return true;
      }

      // 文件夹：读取所有文件写入 IndexedDB
      if (newFolder) {
        var files = newFolder.map(function (f) {
          return { path: f.webkitRelativePath || f.name, blob: f, size: f.size, type: f.type };
        }).filter(function (f) { return f.size > 0 || f.blob; });
        var total = files.reduce(function (sum, f) { return sum + (f.size || 0); }, 0);
        if (files.length > 300) { toast('文件太多（' + files.length + ' 个），请选择不超过 300 个文件的文件夹', 'err'); return false; }
        if (total > 300 * 1024 * 1024) { toast('文件夹太大（' + fmtSize(total) + '），请控制在 300MB 以内', 'err'); return false; }
        var folderName = ((files[0] && files[0].path) || '文件夹').split('/')[0] || '文件夹';
        closeModal();
        toast('正在保存文件夹（' + files.length + ' 个文件）…');
        idbPut(fileKey, { kind: 'folder', name: folderName, files: files, size: total }).then(function () {
          if (!finish({ name: folderName, size: total, folder: true, count: files.length })) return;
          toast('文件夹已保存（' + files.length + ' 个文件），点卡片上的 ↗ 浏览', 'ok');
        }).catch(function (e) {
          toast('保存失败：' + (e && e.message ? e.message : '浏览器存储空间不足'), 'err');
        });
        return true;
      }

      // 单个文件
      if (newFile) {
        closeModal();
        toast('正在保存本地文件…');
        idbPut(fileKey, { kind: 'file', blob: newFile, name: newFile.name, type: newFile.type, size: newFile.size }).then(function () {
          if (!finish({ name: newFile.name, size: newFile.size, type: newFile.type })) return;
          toast('本地文件已保存，点卡片上的 ↗ 打开', 'ok');
        }).catch(function (e) {
          toast('保存失败：' + (e && e.message ? e.message : '浏览器存储空间不足'), 'err');
        });
        return true;
      }

      if (!finish(null)) return false;
      toast(isNew ? '资源已添加' : '已保存', 'ok');
      return true;
    }
  });
}
function handleResourceFormChange(el) {
  if (el && el.id === 'rFile') {
    pendingResFile = el.files && el.files[0] ? el.files[0] : null;
    pendingResDir = null;
    var fnBox = $('#rFileName');
    if (fnBox) {
      fnBox.textContent = pendingResFile
        ? pendingResFile.name + '（' + fmtSize(pendingResFile.size) + '）'
        : '未选择';
    }
    return true;
  }
  if (el && el.id === 'rDir') {
    pendingResDir = el.files ? Array.prototype.slice.call(el.files) : [];
    pendingResFile = null;
    var dirBox = $('#rFileName');
    if (dirBox) {
      if (pendingResDir.length) {
        var total = pendingResDir.reduce(function (s, f) { return s + (f.size || 0); }, 0);
        var folderName = String((pendingResDir[0].webkitRelativePath || '').split('/')[0] || '文件夹');
        dirBox.textContent = '文件夹：' + folderName + '（' + pendingResDir.length + ' 个文件 · ' + fmtSize(total) + '）';
      } else {
        dirBox.textContent = '未选择';
      }
    }
    return true;
  }
  if (el && el.id === 'rCat') {
    $('#diskPick').hidden=el.value!=='baidu';
    var isL = el.value === 'local';
    var lw = $('#rLocalWrap'); if (lw) lw.style.display = isL ? '' : 'none';
    var uw = $('#rUrlWrap'); if (uw) uw.style.display = isL ? 'none' : '';
    return true;
  }
  return false;
}

export {
  renderLibrary, refreshLibraryGrid, openResourceEditor, handleResourceFormChange
};
