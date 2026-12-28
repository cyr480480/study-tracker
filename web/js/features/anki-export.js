/* 算法错题导出到 Anki：浏览器内生成卡片 HTML 与 JSON，配套 genanki 脚本转成 .apkg。
   选项：无个人解析时可按需补充 Hot 100 内置题解；可关闭 Java 代码 / 错因；导出前可预览卡片。 */
import { $, esc, todayStr, toast } from '../core/util.js';
import { state } from '../core/store.js';
import { ALGO_PLATFORM_MAP, DIFF_MAP } from '../core/config.js';
import { hotForProblem, stripJavaCode } from '../core/anki-utils.js';
import { renderMarkdown } from '../core/markdown.js';
import { loadLessons, lessonDocs } from '../views/hot-lesson.js';
import { due } from './training.js';
import { openModal, closeModal } from '../ui/modal.js';
import { download } from './backup.js';
const RECENT_KEY='study-tracker/anki-recent-exports';
function recentExports(){try{return JSON.parse(localStorage.getItem(RECENT_KEY)||'[]').filter(x=>x&&typeof x==='object').slice(0,5);}catch{return [];}}
function pushExport(rec){try{localStorage.setItem(RECENT_KEY,JSON.stringify([rec,...recentExports()].slice(0,5)));}catch{/* 忽略 */}}
function recentHtml(){const list=recentExports();return list.length?'<div class="anki-recent"><b>最近导出记录</b>'+list.map(r=>`<span>${esc(r.date||'')} · ${Number(r.count)||0} 张 · ${esc(r.name||'')} · ${((Number(r.size)||0)/1024).toFixed(1)} KB</span>`).join('')+'</div>':'';}

const MAX_TRAINING = 6;
const SAFE_URL = /^https?:\/\//i;

function hasWrong(p) {
  return (p.training || []).some(t => t && t.result && t.result !== '独立完成');
}
function hintRun(p) {
  return (p.training || []).some(t => t && t.result === '看提示');
}
// 与练习页一致：错题与待复习包含「自动到期」和「手动标记待复习」，已掌握的历史错题不再长期混进来。
function isWeak(p) {
  return (hasWrong(p) && p.status !== 'mastered') || due(p);
}

function wrongRuns(p) {
  return (p.training || []).filter(t => t && t.result && t.result !== '独立完成')
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}

function weakReason(p) {
  const wrong = wrongRuns(p);
  const parts = [];
  if (wrong.length) parts.push((wrong[0].result || '未通过') + (wrong.length > 1 ? ' ×' + wrong.length : ''));
  if (due(p)) parts.push(p.status === 'review' ? '待复习' : '今日到期');
  return parts.join(' · ');
}

function platformName(p) { return (ALGO_PLATFORM_MAP[p.platform] || ALGO_PLATFORM_MAP.other).label; }
function difficultyName(p) { return (DIFF_MAP[p.difficulty] || DIFF_MAP.medium).label; }

function recentDate(p) {
  const dates = (p.training || []).map(t => t && t.date).filter(Boolean).sort();
  return dates.length ? dates[dates.length - 1] : (p.lastAt || '');
}

function sortForExport(a, b) {
  const rank = p => (due(p) ? 4 : 0) + (isWeak(p) ? 2 : 0) + (hasWrong(p) ? 1 : 0);
  return (rank(b) - rank(a)) ||
    recentDate(b).localeCompare(recentDate(a)) ||
    String(a.title || '').localeCompare(String(b.title || ''), 'zh-CN');
}

const SCOPES = [
  {key: 'weak', label: '错题与待复习', filter: p => isWeak(p)},
  {key: 'due', label: '今日待复习', filter: p => due(p)},
  {key: 'hint', label: '看提示完成', filter: p => hintRun(p)},
  {key: 'history', label: '历史错题', filter: p => hasWrong(p)},
  {key: 'all', label: '全部题目', filter: () => true}
];
function scopeDef(key) { return SCOPES.find(s => s.key === key) || SCOPES[0]; }
function scopeList(scope) {
  const def = scopeDef(scope);
  return state.algo.problems.filter(def.filter).sort(sortForExport);
}
function selectable(scope) { return scopeList(scope); }

const hotFor = hotForProblem;
// 按需加载 Hot 100 内置题解（动态 chunk），只为选中的、需要补充的题目准备。
async function prepareHotDocs(problems) {
  const out = {};
  const list = (problems || []).filter(p => hotFor(p));
  if (!list.length) return out;
  await loadLessons();
  for (const p of list) {
    const h = hotFor(p);
    if (h) out[p.id] = lessonDocs(h);
  }
  return out;
}

function ankiTags(p) {
  const tags = ['学习打卡', '算法错题', platformName(p), difficultyName(p)]
    .concat(p.tags || [], hasWrong(p) || p.status === 'review' ? ['错题'] : []);
  if (due(p) && !hasWrong(p)) tags.push('待复习');
  const seen = new Set();
  for (const raw of tags) {
    const tag = String(raw || '').replace(/\s+/g, '_').replace(/[#^]/g, '').slice(0, 40);
    if (tag) seen.add(tag);
  }
  return Array.from(seen).slice(0, 10);
}

function cardFront(p, opts, docs) {
  const meta = [platformName(p), difficultyName(p)].concat(p.tags || []).filter(Boolean).map(esc).join(' · ');
  const title = SAFE_URL.test(p.url || '')
    ? '<a href="' + esc(p.url) + '">' + esc(p.title) + '</a>'
    : esc(p.title);
  const parts = ['<div class="card-title">' + title + '</div>'];
  if (meta) parts.push('<div class="card-meta">' + meta + '</div>');
  const statement = (p.statement || (docs ? docs.statement : '') || '').trim();
  const shown = statement && opts.code === false ? stripJavaCode(statement) : statement;
  if (shown) parts.push('<div class="card-statement">' + renderMarkdown(shown) + '</div>');
  return parts.join('\n');
}

function cardBack(p, opts, docs) {
  const personal = (p.analysis || '').trim();
  const builtin = !personal && docs ? (docs.analysis || '').trim() : '';
  let analysis = personal || builtin;
  if (analysis && opts.code === false) analysis = stripJavaCode(analysis);
  const label = builtin ? '解析（Hot 100 内置）' : '解析';
  const parts = ['<div class="card-section"><div class="card-label">' + label + '</div>' +
    (analysis ? '<div class="card-analysis">' + renderMarkdown(analysis) + '</div>'
      : '<p class="muted">还没有填写解析。</p>') + '</div>'];
  if (opts.wrong !== false) {
    const wrong = wrongRuns(p).slice(0, MAX_TRAINING);
    if (wrong.length) {
      parts.push('<div class="card-section"><div class="card-label">错因与练习</div>' + wrong.map(t =>
        '<div class="mistake"><div class="mistake-meta">' +
        esc([t.date, t.result, Number.isFinite(t.minutes) ? t.minutes + ' 分钟' : ''].filter(Boolean).join(' · ')) + '</div>' +
        (t.reason ? '<p>' + esc(t.reason) + '</p>' : '') +
        (t.code && opts.code !== false ? '<pre><code>' + esc(t.code) + '</code></pre>' : '') + '</div>').join('') + '</div>');
    }
  }
  const notes = [];
  if (p.note) notes.push('<div class="thought"><div class="thought-meta">题目笔记</div><p>' + esc(p.note) + '</p></div>');
  for (const n of (p.practiceNotes || [])) {
    if (!n || !n.note) continue;
    notes.push('<div class="thought"><div class="thought-meta">' +
      esc('第 ' + n.round + ' 次' + (n.date ? ' · ' + n.date : '')) + '</div><p>' + esc(n.note) + '</p></div>');
  }
  if (notes.length) parts.push('<div class="card-section"><div class="card-label">我的心得</div>' + notes.join('') + '</div>');
  if (SAFE_URL.test(p.url || '')) parts.push('<p class="src"><a href="' + esc(p.url) + '">打开原题 ↗</a></p>');
  return parts.join('\n');
}

export function buildAnkiExport(problems, options, hotDocs) {
  const opts = Object.assign({builtin: false, code: true, wrong: true}, options || {});
  const docsMap = hotDocs || {};
  return {
    version: 1,
    app: 'study-tracker',
    exportedAt: new Date().toISOString(),
    deck: '学习打卡::算法错题',
    model: '学习打卡错题',
    problems: problems.map(p => {
      const docs = opts.builtin && hotFor(p) ? docsMap[p.id] : null;
      return {
        id: String(p.id || ''),
        title: p.title || '未命名题目',
        url: SAFE_URL.test(p.url || '') ? p.url : '',
        tags: ankiTags(p),
        front: cardFront(p, opts, docs),
        back: cardBack(p, opts, docs)
      };
    })
  };
}

export function openAnkiExport() {
  const all = state.algo.problems.slice();
  if (!all.length) {
    toast('题库里还没有题目，先把错题加入题库再导出', 'err');
    return;
  }
  const countOf = key => scopeList(key).length;
  let scope = countOf('weak') ? 'weak' : (countOf('due') ? 'due' : 'all');
  // V13-03 科目/标签导出：按题目标签或平台筛选导出范围，可与其他范围组合。
  let subjectFilter = 'all';
  const subjectOptions = Array.from(new Set(all.flatMap(p => [...(p.tags || []), platformName(p)]).filter(Boolean)));
  const curList = () => selectable(scope).filter(p => subjectFilter === 'all' || (p.tags || []).includes(subjectFilter) || platformName(p) === subjectFilter);
  let chosen = new Set(curList().map(p => p.id));
  let previewToken = 0;

  function body() {
    const list = curList();
    const rows = list.map(p => {
      const meta = [weakReason(p), p.analysis ? '有解析' : (hotFor(p) ? '有内置题解' : '无解析'), p.statement ? '有题目' : ''].filter(Boolean).join(' · ');
      const dueTag = due(p) ? ' · 今日待复习' : '';
      return '<label class="anki-item"><input type="checkbox" data-anki-id="' + esc(p.id) + '"' + (chosen.has(p.id) ? ' checked' : '') + '>' +
        '<span class="anki-item-txt"><b>' + esc(p.title) + '</b><em>' + esc(meta + dueTag || '暂无错因记录') + '</em></span></label>';
    }).join('');
    const chips = SCOPES.map(s => {
      const n = countOf(s.key);
      return '<button type="button" class="algo-chip' + (scope === s.key ? ' on' : '') + '" data-anki-scope="' + s.key + '">' +
        esc(s.label) + ' ' + n + '</button>';
    }).join('');
    return '<div class="anki-export" id="ankiExport">' +
      '<p class="help">把题目整理成 Anki 卡片：正面是题面与题目描述，背面是解析、错因与练习心得。同一道题重复导入会更新原卡片，不会重复。</p>' +
      '<div class="algo-chips anki-scope">' + chips + '</div>' +
      '<div class="anki-opts">' +
        '<label class="anki-opt">科目 / 标签筛选 <select id="ankiSubject" aria-label="按科目或标签筛选导出">' +
          '<option value="all"' + (subjectFilter === 'all' ? ' selected' : '') + '>全部科目/标签</option>' +
          subjectOptions.map(t => '<option value="' + esc(t) + '"' + (subjectFilter === t ? ' selected' : '') + '>' + esc(t) + '</option>').join('') +
        '</select></label>' +
        '<label class="anki-opt"><input type="checkbox" id="ankiBuiltin"><span>没有个人解析时，补充 Hot 100 内置题解</span></label>' +
        '<label class="anki-opt"><input type="checkbox" id="ankiCode" checked><span>包含 Java 代码</span></label>' +
        '<label class="anki-opt"><input type="checkbox" id="ankiWrong" checked><span>包含错因与练习记录</span></label>' +
      '</div>' +
      '<div class="anki-list-head"><label><input type="checkbox" id="ankiAll"> 全选</label><span class="hint" id="ankiCount"></span></div>' +
      (rows ? '<div class="anki-list" id="ankiList">' + rows + '</div>' : '<div class="empty">没有可导出的题目</div>') +
      '<div class="anki-preview" id="ankiPreview"></div>' +
      '<div class="anki-direct card" id="ankiDirect">' +
        '<div class="card-h"><h3>浏览器直接生成 .apkg</h3><span class="hint" id="ankiEstimate">预计 ' + curList().filter(p => chosen.has(p.id)).length + ' 张卡片</span></div>' +
        '<div class="plan-actions"><button type="button" class="btn primary" id="ankiApkgBtn">直接下载 APKG</button><button type="button" class="btn" id="ankiJsonBtn">下载备用 JSON</button><button type="button" class="btn ghost" id="ankiCancelBtn" hidden>取消导出</button></div>' +
        '<div id="ankiProgress" hidden><div class="pill-bar"><i id="ankiProgressBar" style="width:0%"></i></div><span class="hint" id="ankiProgressText"></span></div>' +
        '<div id="ankiError" class="wr-error-line" role="alert" hidden></div>' +
        '<div id="ankiRecent">' + recentHtml() + '</div>' +
        '<p class="help">浏览器本地生成与 Python genanki 相同 DECK_ID / MODEL_ID / GUID 的卡包，不发送题目到第三方服务器；手机和电脑都可直接下载。重复导入同一道题会更新原卡片，保留已有复习间隔与作答历史。没有网络时仍可用备用 JSON + genanki 脚本。</p>' +
      '</div>' +
      '<ol class="help anki-steps">' +
        '<li>点「下载错题 JSON」，保存到本机（默认在「下载」文件夹）。</li>' +
        '<li>双击 <code>配套工具\\Anki同步\\导出错题到Anki.bat</code>，用 genanki 生成 <code>学习打卡错题-日期.apkg</code>；也可以把 JSON 拖到 bat 上。</li>' +
        '<li>在 Anki 里选「文件 → 导入」选中 .apkg。重复导入会按题目更新卡片。</li>' +
      '</ol>' +
    '</div>';
  }

  function readOptions() {
    return {
      builtin: !!($('#ankiBuiltin') && $('#ankiBuiltin').checked),
      code: !($('#ankiCode') && !$('#ankiCode').checked),
      wrong: !($('#ankiWrong') && !$('#ankiWrong').checked)
    };
  }

  function firstPicked() {
    const list = curList().filter(p => chosen.has(p.id));
    return list[0] || null;
  }

  async function renderPreview() {
    const token = ++previewToken;
    const box = $('#ankiPreview');
    if (!box) return;
    const first = firstPicked();
    if (!first) { box.innerHTML = '<p class="help">勾选题目后可在这里预览卡片。</p>'; return; }
    const opts = readOptions();
    let hotDocs = {};
    if (opts.builtin && hotFor(first) && (!first.analysis || !first.statement)) {
      box.innerHTML = '<p class="help">正在加载 Hot 100 内置题解预览…</p>';
      try { hotDocs = await prepareHotDocs([first]); }
      catch (_e) {
        if (token === previewToken) box.innerHTML = '<p class="wr-error-line" role="alert">内置题解加载失败，请检查网络后重试。</p>';
        return;
      }
      if (token !== previewToken) return;
    }
    const card = buildAnkiExport([first], opts, hotDocs).problems[0];
    const target = $('#ankiPreview');
    if (!target || token !== previewToken) return;
    const usedBuiltin = opts.builtin && hotFor(first) && (!first.analysis || !first.statement);
    target.innerHTML = '<div class="card-h"><h3>卡片预览</h3><span class="hint">' + esc(card.title) + ' · 正面' + (usedBuiltin ? ' · 未填写的部分用内置题解补充' : '') + '</span></div>' +
      '<div class="anki-card-front">' + card.front + '</div>' +
      '<div class="card-h"><h3>背面</h3><span class="hint">解析、错因与心得</span></div>' +
      '<div class="anki-card-back">' + card.back + '</div>';
  }

  function syncCount() {
    const list = curList();
    const picked = list.filter(p => chosen.has(p.id)).length;
    const countEl = $('#ankiCount'), allBox = $('#ankiAll');
    if (countEl) countEl.textContent = '已选 ' + picked + ' / ' + list.length + ' 题';
    if (allBox) {
      allBox.checked = picked > 0 && picked === list.length;
      allBox.indeterminate = picked > 0 && picked < list.length;
    }
  }

  function bind() {
    const root = $('#ankiExport');
    if (!root) return;
    const list = curList();
    root.querySelectorAll('[data-anki-scope]').forEach(btn => {
      btn.onclick = () => {
        const next = btn.dataset.ankiScope;
        if (next === scope) return;
        scope = next;
        chosen = new Set(curList().map(p => p.id));
        $('#modalBody').innerHTML = body();
        bind();
      };
    });
    root.querySelectorAll('[data-anki-id]').forEach(cb => {
      cb.onchange = () => {
        if (cb.checked) chosen.add(cb.dataset.ankiId);
        else chosen.delete(cb.dataset.ankiId);
        syncCount();
        renderPreview();
      };
    });
    const allBox = $('#ankiAll');
    if (allBox) {
      allBox.onchange = () => {
        list.forEach(p => {
          if (allBox.checked) chosen.add(p.id);
          else chosen.delete(p.id);
        });
        root.querySelectorAll('[data-anki-id]').forEach(cb => { cb.checked = allBox.checked; });
        syncCount();
        renderPreview();
      };
    }
    const subjectSel = $('#ankiSubject');
    if (subjectSel) subjectSel.onchange = () => {
      subjectFilter = subjectSel.value || 'all';
      chosen = new Set(curList().map(p => p.id));
      $('#modalBody').innerHTML = body();
      bind();
    };
    ['ankiBuiltin', 'ankiCode', 'ankiWrong'].forEach(id => {
      const box = $('#' + id);
      if (box) box.onchange = renderPreview;
    });
    syncCount();
    renderPreview();
    const preparePayload = async () => {
      const picked = curList().filter(p => chosen.has(p.id));
      if (!picked.length) { toast('请至少选择一道题', 'err'); return null; }
      const opts = readOptions();
      let hotDocs = {};
      if (opts.builtin) {
        try { hotDocs = await prepareHotDocs(picked); }
        catch (_e) { toast('内置题解加载失败，请检查网络后重试', 'err'); return null; }
      }
      return { picked, payload: buildAnkiExport(picked, opts, hotDocs) };
    };
    const runJson = async () => {
      const ready = await preparePayload();
      if (!ready) return;
      if (!download('学习打卡-错题-' + todayStr() + '.json', JSON.stringify(ready.payload, null, 2), 'application/json')) return;
      toast('已下载 ' + ready.picked.length + ' 道题的备用 JSON；可运行「导出错题到Anki.bat」生成卡包', 'ok');
    };
    const apkgBtn = $('#ankiApkgBtn'), jsonBtn = $('#ankiJsonBtn'), cancelBtn = $('#ankiCancelBtn');
    let cancelFlag = false;
    if (cancelBtn) cancelBtn.onclick = () => { cancelFlag = true; toast('正在取消导出…'); };
    if (jsonBtn) jsonBtn.onclick = runJson;
    if (apkgBtn) apkgBtn.onclick = async () => {
      if (apkgBtn.disabled) return;
      const ready = await preparePayload();
      if (!ready) return;
      const prog = $('#ankiProgress'), bar = $('#ankiProgressBar'), txt = $('#ankiProgressText'), err = $('#ankiError'), recent = $('#ankiRecent');
      cancelFlag = false;
      if (err) { err.hidden = true; err.textContent = ''; }
      apkgBtn.disabled = true; apkgBtn.textContent = '正在生成…'; if (cancelBtn) cancelBtn.hidden = false; if (prog) prog.hidden = false;
      try {
        const { buildApkg } = await import('./anki-package/builder.js');
        const out = await buildApkg(ready.payload.problems, {
          onProgress: ({ done, total }) => { if (bar) bar.style.width = Math.round(done * 100 / total) + '%'; if (txt) txt.textContent = '已生成 ' + done + ' / ' + total + ' 张卡片'; },
          shouldCancel: () => cancelFlag
        });
        const filename = '学习打卡-算法错题-' + todayStr() + '.apkg';
        const bytes = out.bytes instanceof Uint8Array ? out.bytes : new Uint8Array(out.bytes);
        if (!download(filename, new Blob([bytes], { type: 'application/zip' }), 'application/zip')) throw new Error('无法发起下载');
        pushExport({ date: todayStr(), count: out.count, name: filename, size: bytes.length });
        if (bar) bar.style.width = '100%'; if (txt) txt.textContent = '';
        if (recent) recent.innerHTML = recentHtml();
        toast('已生成 ' + out.count + ' 张卡片（跳过 ' + out.skipped + ' 条无效题目） · ' + (bytes.length / 1024).toFixed(1) + ' KB', 'ok');
        apkgBtn.textContent = '直接下载 APKG';
      } catch (e) {
        if (e && e.cancelled) { toast('已取消导出'); apkgBtn.textContent = '直接下载 APKG'; }
        else {
          if (err) { err.hidden = false; err.textContent = '导出失败：' + (e.message || e.name) + '。请点击重试，或使用备用 JSON。'; }
          apkgBtn.textContent = '重试下载 APKG';
          toast('导出失败：' + (e.message || e.name), 'err');
        }
      } finally {
        apkgBtn.disabled = false; if (cancelBtn) cancelBtn.hidden = true; if (prog) prog.hidden = true;
      }
    };

  }

  openModal({
    title: '导出错题到 Anki',
    body: body(),
    okText: '下载错题 JSON',
    onOk: function () {
      const picked = curList().filter(p => chosen.has(p.id));
      if (!picked.length) {
        toast('请至少选择一道题', 'err');
        return false;
      }
      const opts = readOptions();
      (async () => {
        let hotDocs = {};
        if (opts.builtin) {
          try { hotDocs = await prepareHotDocs(picked); }
          catch (_e) { toast('内置题解加载失败，请检查网络后重试', 'err'); return; }
        }
        const payload = buildAnkiExport(picked, opts, hotDocs);
        if (!download('学习打卡-错题-' + todayStr() + '.json', JSON.stringify(payload, null, 2), 'application/json')) return;
        const builtinUsed = picked.filter(p => opts.builtin && hotFor(p) && (!p.analysis || !p.statement)).length;
        toast('已下载 ' + picked.length + ' 道题' + (builtinUsed ? '（' + builtinUsed + ' 道补充了内置题解）' : '') + '；运行「导出错题到Anki.bat」生成卡包', 'ok');
        closeModal();
      })();
      return false;
    }
  });
  bind();
}
