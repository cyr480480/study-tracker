import { ui, save, state } from '../../core/store.js';
import { esc, $, toast, isUrl, $$, uid, nowMs } from '../../core/util.js';
import { renderMarkdown } from '../../core/markdown.js';
import { details } from '../../features/training.js';
import { findProblem, renderAlgo } from './bank.js';
import { openModal, closeModal } from '../../ui/modal.js';
import { ALGO_PLATFORMS, DIFFS, ALGO_STATUS, ALGO_TAGS } from '../../core/config.js';
import { loadLessons, lessonDocs } from '../hot-lesson.js';
import { hot100Item } from '../../core/algo-hot100.js';
import { hotMatch, addHotProblem } from './hot100.js';

function docBlockHtml(p, doc, label, emptyText) {
  var text = p[doc] || '';
  var editing = !!(ui.algoDocEdit && ui.algoDocEdit.id === p.id && ui.algoDocEdit.doc === doc);
  if (editing) {
    return '<section class="ar-doc ar-doc-' + doc + ' is-editing">' +
      '<div class="ar-doc-head"><b>' + label + '</b><span class="hint">支持 Markdown · 直接粘贴 ChatGPT 生成的内容</span></div>' +
      '<textarea class="doc-input" id="arDocInput" data-doc="' + doc + '" rows="' + (doc === 'analysis' ? 12 : 5) + '" ' +
        'placeholder="' + (doc === 'analysis' ? '把 ChatGPT 生成的解析粘贴到这里：标题、列表、代码块、表格都会自动排版' : '粘贴题目描述、示例与提示…') + '">' +
        esc(ui.algoDocDraft[doc] || '') + '</textarea>' +
      '<div class="ar-doc-foot">' +
        '<button type="button" class="btn sm primary" data-act="algo-doc-save" data-doc="' + doc + '">保存' + label + '</button>' +
        '<button type="button" class="btn sm ghost" data-act="algo-doc-cancel">取消</button>' +
        '<span class="hint">Ctrl+Enter 保存，保存后自动按 Markdown 排版</span>' +
      '</div>' +
    '</section>';
  }
  return '<section class="ar-doc ar-doc-' + doc + '">' +
    '<div class="ar-doc-head"><b>' + label + '</b><span class="hint">支持 Markdown</span>' +
      '<button type="button" class="btn sm ' + (text ? 'ghost' : 'blue') + '" data-act="algo-doc" data-id="' + esc(p.id) +
        '" data-doc="' + doc + '">' + (text ? '编辑' : '填写') + '</button></div>' +
    (text ? '<div class="md ar-doc-body">' + renderMarkdown(text) + '</div>'
          : '<div class="help">' + emptyText + '</div>') +
  '</section>';
}

function practicePanel(p) {
  function editButton(round, text) {
    return '<button class="btn sm blue" data-act="algo-write" data-id="' + esc(p.id) +
      '" data-round="' + round + '">' + text + '</button>';
  }
  var current = p.attempts;
  var hasCurrent = current && p.practiceNotes.some(function (n) { return n.round === current; });
  return '<div class="ar-history">' +
    '<div class="ar-doc-split">' +
      docBlockHtml(p, 'statement', '题目', '还没有题目描述，点「填写」粘贴题面、示例与提示。') +
      docBlockHtml(p, 'analysis', '解析', '把解析粘贴到这里，支持标题、列表、代码块和表格。') +
    '</div>' +
    '<div class="ar-notes">' +
      '<div class="ar-history-head"><b>本题心得</b>' +
        (current && !hasCurrent ? editButton(current, '写第 ' + current + ' 次心得') :
         !p.note ? editButton(0, '写题目笔记') : '') +
        '<button type="button" class="btn sm ghost ar-collapse" data-act="algo-collapse">收起心得</button>' +
      '</div>' +
      (p.note ? '<div class="ar-entry"><div><b>题目笔记</b>' + editButton(0, '编辑') +
        '</div><p>' + esc(p.note) + '</p></div>' : '') +
      details(p) + p.practiceNotes.map(function (n) {
        return '<div class="ar-entry"><div><b>第 ' + n.round + ' 次</b>' +
          (n.date ? '<time>' + esc(n.date) + '</time>' : '') + editButton(n.round, '编辑') +
          '</div><p>' + esc(n.note) + '</p></div>';
      }).join('') +
      (!p.note && !p.practiceNotes.length ? '<div class="help">还没有心得，可以记下解题思路、易错点或下次要复习的地方。</div>' : '') +
    '</div>' +
    '</div>';
}

function togglePractice(t) {
  var row = t.closest('.algo-row, .review-item');
  var toggleEl = $('[data-act="algo-toggle"]', row);
  var key = toggleEl.dataset.key;
  var button = $('.ar-count', row);
  if (ui.algoOpen.has(key)) {
    ui.algoOpen.delete(key);
    if (ui.algoDocEdit && !ui.algoDocEdit.seq && ui.algoDocEdit.id === toggleEl.dataset.id) ui.algoDocEdit = null;
    $('.ar-history', row).remove();
    if (t.dataset.act === 'algo-collapse') button.focus({ preventScroll: true });
  } else {
    ui.algoOpen.add(key);
    row.insertAdjacentHTML('beforeend', practicePanel(findProblem(t.dataset.id)));
  }
  button.setAttribute('aria-expanded', String(ui.algoOpen.has(key)));
}

function editPracticeNote(id, round) {
  var p = findProblem(id);
  if (!p) return;
  var entry = p.practiceNotes.find(function (n) { return n.round === round; });
  if (round && !entry && round !== p.attempts) return;
  var value = round ? (entry ? entry.note : '') : p.note;
  openModal({
    title: (round ? '第 ' + round + ' 次心得' : '题目笔记') + ' · ' + p.title,
    body: '<label class="field"><b>思路 / 心得</b><textarea id="practiceNote" rows="6" ' +
      'placeholder="这次用了什么方法？哪里容易出错？">' + esc(value) + '</textarea></label>',
    okText: '保存心得',
    onOk: function () {
      var note = $('#practiceNote').value.trim();
      if (!note) { toast('请填写心得', 'err'); return false; }
      if (!round) p.note = note;
      else if (entry) entry.note = note;
      else p.practiceNotes.unshift({ round: round, date: p.lastAt, note: note });
      if (!save()) return false;
      closeModal();
      renderAlgo();
      toast('心得已保存', 'ok');
      return true;
    }
  });
}

function problemFormHtml(p) {
  var tags = (p.tags || []);
  return '<div class="form-grid">' +
    '<label class="field"><b>题目名称 *</b><input id="pTitle" value="' + esc(p.title || '') + '" placeholder="例如：两数之和 / 最长回文子串"></label>' +
    '<div class="row">' +
      '<label class="field"><b>平台</b><select id="pPlatform">' +
        ALGO_PLATFORMS.map(function (x) {
          return '<option value="' + x.v + '"' + (p.platform === x.v ? ' selected' : '') + '>' + x.label + '</option>';
        }).join('') +
      '</select></label>' +
      '<label class="field"><b>难度</b><select id="pDiff">' +
        DIFFS.map(function (x) {
          return '<option value="' + x.v + '"' + (p.difficulty === x.v ? ' selected' : '') + '>' + x.label + '</option>';
        }).join('') +
      '</select></label>' +
      '<label class="field"><b>状态</b><select id="pStatus">' +
        ALGO_STATUS.map(function (x) {
          return '<option value="' + x.v + '"' + (p.status === x.v ? ' selected' : '') + '>' + x.label + '</option>';
        }).join('') +
      '</select></label>' +
    '</div>' +
    '<label class="field"><b>题目链接（可选）</b><input id="pUrl" value="' + esc(p.url || '') + '" placeholder="https://leetcode.cn/problems/two-sum/"></label>' +
    '<label class="field"><b>题目描述（可选，支持 Markdown）</b><textarea id="pStatement" rows="4" placeholder="粘贴题目描述、示例与提示…">' + esc(p.statement || '') + '</textarea></label>' +
    '<label class="field"><b>解析（可选，支持 Markdown）</b><textarea id="pAnalysis" rows="6" placeholder="把 ChatGPT 生成的解析粘贴到这里：标题、列表、代码块、表格都会自动排版">' + esc(p.analysis || '') + '</textarea></label>' +
    '<div class="field"><b>标签</b><div class="algo-tagpicks">' +
      ALGO_TAGS.map(function (t) {
        return '<button type="button" class="algo-tagpick' + (tags.indexOf(t) >= 0 ? ' on' : '') + '" data-act="algo-pick-tag" data-tag="' + esc(t) + '">' + t + '</button>';
      }).join('') +
    '</div></div>' +
    '<label class="field"><b>其他标签（用逗号分隔，可选）</b><input id="pTags" value="' + esc((p._extraTags || '')) + '" placeholder="例如：矩阵, 单调栈"></label>' +
    '<label class="field"><b>题目笔记（通用思路 / 心得）</b><textarea id="pNote" rows="4" placeholder="核心思路、易错点、复杂度…">' + esc(p.note || '') + '</textarea></label>' +
    '</div>';
}

function openProblemEditor(p, isNew) {
  var data = p || { title: '', platform: 'leetcode', difficulty: 'medium', status: 'todo', url: '', tags: [], note: '', statement: '', analysis: '' };
  openModal({
    title: isNew ? '添加算法题' : '编辑题目',
    body: problemFormHtml(data),
    okText: isNew ? '添加' : '保存',
    onOk: function () {
      var title = $('#pTitle').value.trim();
      if (!title) { toast('请填写题目名称', 'err'); return false; }
      var url = $('#pUrl').value.trim();
      if (url && !isUrl(url)) { toast('题目链接需要以 http(s):// 开头', 'err'); return false; }
      var picked = $$('.algo-tagpick.on').map(function (b) { return b.getAttribute('data-tag'); });
      var extra = ($('#pTags').value || '').split(/[,，\s]+/).filter(Boolean);
      var tags = [];
      picked.concat(extra).forEach(function (t) { if (tags.indexOf(t) < 0) tags.push(t); });
      var payload = {
        title: title,
        platform: $('#pPlatform').value,
        difficulty: $('#pDiff').value,
        status: $('#pStatus').value,
        url: url,
        tags: tags,
        statement: $('#pStatement').value.trim(),
        analysis: $('#pAnalysis').value.trim(),
        note: $('#pNote').value.trim()
      };
      if (isNew) {
        state.algo.problems.unshift(Object.assign({
          id: uid('p'), attempts: 0, practiceNotes: [], firstDone: '', lastAt: '', createdAt: nowMs()
        }, payload));
      } else {
        Object.assign(p, payload);
      }
      if (!save()) return false;
      toast(isNew ? '题目已添加' : '已保存', 'ok');
      closeModal();
      renderAlgo();
      return true;
    }
  });
}

function docEditorFocus() {
  setTimeout(function () {
    var el = $('#hotDocAnalysis') || $('#arDocInput');
    if (!el) return;
    el.focus();
    try { el.setSelectionRange(el.value.length, el.value.length); } catch (_e) { /* 忽略 */ }
  }, 40);
}

function algoDocResetState() {
  ui.algoDocEdit = null;
  ui.algoDocDraft = { statement: '', analysis: '' };
}

function algoDocStart(id, doc) {
  var p = findProblem(id);
  if (!p) return;
  doc = doc === 'statement' ? 'statement' : 'analysis';
  if (ui.algoDocEdit && ui.algoDocEdit.id === id && ui.algoDocEdit.doc === doc) { algoDocCancel(); return; }
  ui.algoDocEdit = { id: id, doc: doc };
  ui.algoDocDraft = { statement: p.statement || '', analysis: p.analysis || '' };
  renderAlgo();
  docEditorFocus();
}

function algoDocSave(doc) {
  var edit = ui.algoDocEdit;
  if (!edit || !edit.id) return;
  var p = findProblem(edit.id);
  if (!p) { algoDocCancel(); return; }
  var el = $('.ar-doc.is-editing .doc-input');
  var val = (el ? el.value : (ui.algoDocDraft[doc] || '')).trim();
  p[doc] = val;
  if (!save()) return;
  algoDocResetState();
  renderAlgo();
  toast(doc === 'analysis' ? '解析已保存' : '题目描述已保存', 'ok');
}

function algoDocCancel() {
  if (!ui.algoDocEdit) return;
  algoDocResetState();
  renderAlgo();
}

function hotDocEditorHtml(h, p) {
  var st = ui.algoDocDraft.statement || '';
  var an = ui.algoDocDraft.analysis || '';
  return '<div class="hot-doc-editor">' +
    '<div class="hot-doc-grid">' +
      '<label class="field"><b>题目描述（可选）</b><textarea class="doc-input" id="hotDocStatement" data-doc="statement" rows="4" ' +
        'placeholder="粘贴题目描述、示例与提示…">' + esc(st) + '</textarea></label>' +
      '<label class="field"><b>解析（可选，支持 Markdown）</b><textarea class="doc-input" id="hotDocAnalysis" data-doc="analysis" rows="9" ' +
        'placeholder="把 ChatGPT 生成的解析粘贴到这里：标题、列表、代码块、表格都会自动排版">' + esc(an) + '</textarea></label>' +
    '</div>' +
    '<div class="ar-doc-foot">' +
      '<button type="button" class="btn sm primary" data-act="hot-doc-save" data-seq="' + h.seq + '">保存' + (p ? '' : '并加入题库') + '</button>' +
      '<button type="button" class="btn sm ghost" data-act="hot-doc-cancel">取消</button>' +
      '<span class="hint">' + (p ? '保存后自动排版展示，不改动练习次数' : '还没入库的题保存时会自动加入「我的题库」，不计练习次数') + '</span>' +
    '</div>' +
  '</div>';
}

let lastLessonRequest=0;
async function hotDocToggle(seq, editing) {
  const request=++lastLessonRequest;
  try { await loadLessons(); }
  catch {toast('题解加载失败，请检查网络后重试','err');return;}
  if(request!==lastLessonRequest || ui.view!=='algo' || ui.algoSet!=='hot100')return;
  var n = Number(seq);
  var h = hot100Item(n);
  if (!h) return;
  if (!editing && ui.algoDocEdit && ui.algoDocEdit.seq === n) { algoDocCancel(); return; }
  var p = hotMatch(h);
  var docs = lessonDocs(h);
  ui.algoDocEdit = { seq: n, editing: !!editing };
  ui.algoDocDraft = {
    statement: (p && p.statement) || docs.statement,
    analysis: (p && p.analysis) || docs.analysis
  };
  renderAlgo();
  if (editing) docEditorFocus();
}

function hotDocSave(seq) {
  var n = Number(seq);
  var h = hot100Item(n);
  if (!h) return;
  var stEl = $('#hotDocStatement'), anEl = $('#hotDocAnalysis');
  var statement = (stEl ? stEl.value : (ui.algoDocDraft.statement || '')).trim();
  var analysis = (anEl ? anEl.value : (ui.algoDocDraft.analysis || '')).trim();
  var p = hotMatch(h);
  var created = false;
  if (!p) {
    if (!statement && !analysis) { toast('请至少填写题目描述或解析', 'err'); return; }
    p = addHotProblem(h, { statement: statement, analysis: analysis });
    if (!p) return;
    created = true;
  } else {
    p.statement = statement;
    p.analysis = analysis;
    if (!save()) return;
  }
  algoDocResetState();
  renderAlgo();
  toast(created ? '已保存并加入我的题库' : '题目与解析已保存', 'ok');
}

export { hotDocEditorHtml, practicePanel, algoDocResetState, openProblemEditor, algoDocStart, algoDocSave, algoDocCancel, hotDocToggle, hotDocSave, togglePractice, editPracticeNote };
