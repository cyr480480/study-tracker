import { s, readingStamp, loadSnapshot } from './api.js';
import { esc, dstr, $ } from '../../core/util.js';
import { icon } from '../../core/icons.js';
import { batchProgressHtml } from './batch.js';

function readingDuration(seconds) {
  if (seconds == null) return '—';
  if (seconds > 0 && seconds < 60) return '不足 1 分钟';
  var minutes = Math.floor(seconds / 60);
  return (minutes >= 60 ? Math.floor(minutes / 60) + ' 小时 ' : '') + (minutes % 60) + ' 分钟';
}

function readingIntro() {
  var expired = s.authExpired;
  return `<div class="card wr-setup">
    <div><h3>${expired ? '重新连接微信读书' : '连接你的书架'}</h3>
      <p class="help">${expired ? '上次的授权已失效，重新粘贴新的 API Key 即可恢复。' : '只需粘贴一次 API Key：之后打开页面就能直接看到书架、本月阅读时长和单书进度，不用再运行电脑脚本或手动配对。'}</p>
      <ol>
        <li>打开 <a href="https://weread.qq.com/r/weread-skills" target="_blank" rel="noopener noreferrer">微信读书官方授权页 ↗</a>，复制 API Key（以 <code>wrk-</code> 开头）。</li>
        <li>粘贴到右侧输入框，点击「${expired ? '重新连接' : '连接书架'}」。</li>
        <li>之后书架由本站云端读取并缓存；单书进度在打开详情时更新。</li>
      </ol>
    </div>
    <div class="wr-pair">
      <label for="wrKey">微信读书 API Key</label>
      <input id="wrKey" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="200" placeholder="wrk-…" ${s.loading ? 'disabled' : ''}>
      <button class="btn primary" data-act="wr-connect" ${s.loading ? 'disabled' : ''}>${s.loading ? '正在读取书架…' : expired ? '重新连接' : '连接书架'}</button>
      ${s.connectError ? '<p class="wr-error-line" role="alert">' + esc(s.connectError) + '</p>' : ''}
      <p class="help">API Key 只发送到本站云端，用于代你只读拉取微信读书数据，保存在你的账号下；不会出现在页面上，也不写入学习备份。</p>
    </div>
  </div>`;
}

function readingSwitch(s) {
  return `<div class="wr-switch" role="group" aria-label="书架显示方式">
    <button data-act="wr-mode" data-mode="shelf" aria-pressed="${!s.list}">${icon('shelf')}仿真书架</button>
    <button data-act="wr-mode" data-mode="list" aria-pressed="${!!s.list}">${icon('list')}列表</button>
  </div>`;
}

// 封面缺失时用书名和原创插画排版，预览也只使用这些本地素材。
var readingArt = [
  '<circle cx="65" cy="32" r="16" fill="#ffad64"/><path fill="#7a9b93" d="M0 56 29 24 46 45 82 35 100 16V90H0Z"/><path fill="#316766" d="M0 34 25 49 48 40 80 62 100 45V90H0Z"/><path fill="#123e41" d="M0 74 42 52 61 66 100 51V90H0Z"/><path fill="#cdddc7" d="M54 57Q91 62 63 68T83 84H36Q29 75 53 69T54 57"/>',
  '<g fill="none" stroke="#f0bb69" stroke-width=".7" transform="rotate(-28 51 43)"><ellipse cx="51" cy="43" rx="46" ry="17"/><ellipse cx="51" cy="43" rx="32" ry="28"/><ellipse cx="51" cy="43" rx="16" ry="38"/></g><circle cx="51" cy="43" r="13" fill="#e49a58"/><circle cx="85" cy="19" r="4" fill="#ffe8a7"/><path d="M14 21h8m-4-4v8m51 40h9m-4-4v9" stroke="#fff3b9"/>',
  '<path fill="#f6d9aa" d="M17 84V40a33 33 0 0 1 66 0v44Z"/><path fill="#ad593c" d="M32 85V41a23 23 0 0 1 46 0v44Z"/><path fill="#432d35" d="M44 85V41a17 17 0 0 1 34 0v44Z"/><path d="M5 85v-9h11v-8h11v-8h11v-8h11v-8h40v49" fill="#eda854"/><path d="m34 85 26-49h40v49" fill="#8e392a"/>',
  '<circle cx="42" cy="35" r="24" fill="#f5cf82"/><path fill="#598aac" d="M0 46Q25 34 51 44T100 42V86H0Z"/><path fill="#183c66" d="M0 56Q23 65 52 50T100 48V86H0Z"/><path d="M0 60Q23 68 52 54T100 52M0 65Q23 73 52 59T100 57M0 70Q23 78 52 64T100 62M0 75Q23 83 52 69T100 67" fill="none" stroke="#c8dfeb" stroke-width=".6"/>',
  '<g fill="#e8bb7d"><path d="M50 86Q39 44 23 22Q46 37 47 57Q42 26 66 6Q68 38 51 52Q68 32 87 35Q70 59 51 58V86"/><path d="M50 81Q56 63 82 60Q74 79 50 81M48 70Q20 68 12 41Q32 44 48 70"/></g><circle cx="22" cy="22" r="10" fill="#da866b"/>',
  '<path fill="#e6ab47" d="M9 80V12H90V80Z"/><path fill="#724533" d="M18 19H81V80H18Z"/><path fill="#fcdf9f" d="M26 26H73V80H26Z"/><path fill="#9c4434" d="M34 33H65V80H34Z"/><path fill="#382e32" d="M42 40H57V80H42Z"/><path fill="#d78444" d="M0 80 49 46 100 80Z"/>'
];

function readingCover(b, i) {
  var theme = i % readingArt.length;
  var image = /^https:\/\/(?:[\w-]+\.)*(?:weread\.qq\.com|qpic\.cn|yuewen\.com|wfqqreader-1252317822\.(?:image|picgz)\.myqcloud\.com)\//i.test(b.cover)
    ? '<img loading="lazy" decoding="async" referrerpolicy="no-referrer" alt="" src="' + esc(b.cover) + '">' : '';
  return `<span class="wr-volume" aria-hidden="true">
    <span class="wr-face wr-art-${theme}">
      <svg viewBox="0 0 100 80">${readingArt[theme]}</svg>
      <strong>${esc(b.title || '未命名')}</strong><small>${esc(b.author || '')}</small>${image}
    </span>
  </span>`;
}

function readingCaption(b) {
  var amount = Number.isFinite(b.progress?.percent) ? b.progress.percent : null;
  return b.audio ? '有声书' : b.finished ? '已读完' : amount != null ? amount + '%' : b.last ? '在读' : '电子书';
}

function readingSlot(b, i, order) {
  var name = esc(b.title || '未命名');
  return `<button class="wr-slot" data-act="wr-book" data-index="${i}" aria-haspopup="dialog"
    title="${name} · ${esc(b.author || '')}" style="--delay:${Math.min(order, 9) * 48}ms">
    ${readingCover(b, i)}
    <span class="wr-caption"><span>${name}</span><b>${readingCaption(b)}</b></span>
  </button>`;
}

function readingPreview() {
  var samples = ['山海行记','星辰的轨迹','光与建筑','潮汐之间','植物手札','城市漫步'];
  return `<div class="wr-preview">
    <div class="wr-case"><div class="wr-wood">${samples.map(function (title, i) {
      return '<div class="wr-slot" style="--delay:' + (i * 65) + 'ms">' + readingCover({title: title}, i) + '</div>';
    }).join('')}</div></div>
    <div class="help">示例书架 · 连接后显示你的书籍</div>
  </div>`;
}

function readingStats(s) {
  var st = s.stats;
  if (!st) return '';
  var cells = [['本周', st.week], ['本月', st.month], ['今年', st.year], ['累计', st.all]].map(function (item) {
    var v = item[1] || {};
    return '<div class="wr-stat"><span>' + item[0] + '</span><b>' + readingDuration(v.seconds) + '</b><em>' +
      (v.days == null ? '—' : esc(v.days) + ' 天') + '</em></div>';
  }).join('');
  return '<div class="card wr-stats-card"><div class="card-h"><h3>阅读统计</h3><span class="hint">含听书时长 · 自然周期</span></div>' +
    '<div class="wr-stats">' + cells + '</div></div>';
}

function readingSummary(s) {
  var m = s.month || {}, books = s.books;
  var audio = books.filter(function (b) { return b.audio; }).length;
  var parts = (books.length - audio) + ' 本电子书 · ' + audio + ' 部有声书' + (s.articles ? ' · 1 个收藏夹' : '');
  return `<div class="stat-grid">
    <div class="stat"><div class="k">书架条目</div><div class="v">${books.length + Number(!!s.articles)}</div><div class="s">${parts}</div></div>
    <div class="stat green"><div class="k">本月阅读时长</div><div class="v wr-duration">${readingDuration(m.seconds)}</div><div class="s">含收听时长</div></div>
    <div class="stat"><div class="k">本月阅读天数</div><div class="v">${esc(m.days ?? '—')}<small>天</small></div><div class="s">按微信读书统计</div></div>
    <div class="stat gold"><div class="k">本月读完</div><div class="v">${esc(m.finished ?? '—')}<small>部</small></div><div class="s">电子书与有声内容</div></div>
  </div>
  <div class="card"><div class="card-h"><h3>我的书架</h3><span class="hint">最近阅读优先</span></div>
    <div class="wr-tools">
      <div class="search"><input id="wrSearch" aria-label="搜索书名或作者" placeholder="搜索书名或作者" value="${esc(s.query)}"></div>
      <div class="algo-chips">${['全部','在读','已读完','有声书'].map(function (f) {
        return '<button class="algo-chip ' + (s.filter === f ? 'on' : '') + '" data-act="wr-filter" data-filter="' + f + '">' + f + '</button>';
      }).join('')}</div>
    </div>
    <div id="wrList"></div>
  </div>
  ${readingStats(s)}`;
}

function readingBook(b, i) {
  var title = esc(b.title || '未命名'), p = b.progress, percent = p?.percent;
  var status = b.audio ? '有声书' : b.finished ? '已读完' : (b.last || percent) ? '在读' : '电子书';
  var date = b.last ? (b.audio ? '最近收听 ' : '最近阅读 ') + dstr(new Date(b.last * 1000)) : '';
  var link = /^https:\/\/(?:[\w-]+\.)*weread\.qq\.com\//i.test(b.link) ?
    '<a class="wr-link" target="_blank" rel="noopener noreferrer" href="' + esc(b.link) + '">微信读书 ↗</a>' : '';
  return `<div class="wr-row" data-index="${i}">
    <span class="wr-index">${i + 1}</span>
    <div class="wr-title"><b>${title}</b><span class="tag blue">${status}</span>
      <div>${esc([b.author, date].filter(Boolean).join(' · '))} ${link}</div>
    </div>
    ${p ? `<div class="wr-progress">
      <div><b>${percent == null ? '暂无进度' : esc(percent) + '%'}</b> 累计 ${readingDuration(p.seconds)}${p.days == null ? '' : ' · ' + esc(p.days) + ' 天'}</div>
      ${percent == null ? '' : '<div class="pill-bar"><i style="width:' + Math.min(100, Math.max(0, percent)) + '%"></i></div>'}
    </div>` : ''}
    ${b.error ? '<small role="alert">' + esc(b.error) + '</small>' : ''}
    ${b.id && !p ? `<button class="btn sm blue" data-act="wr-progress" data-index="${i}" ${b.loading ? 'disabled' : ''}>${b.loading ? '读取中…' : b.error ? '重试' : '查看进度'}</button>` : ''}
  </div>`;
}

function updateReadingList(s) {
  var list = $('#wrList');
  if (!list || !s.books) return;
  var q = s.query.trim().toLowerCase(), rows = [], count = 0;
  s.books.forEach(function (b, i) {
    if (q && !(b.title + ' ' + b.author).toLowerCase().includes(q)) return;
    if (s.filter === '在读' && (b.audio || b.finished || !(b.last || b.progress?.percent))) return;
    if (s.filter === '已读完' && !b.finished) return;
    if (s.filter === '有声书' && !b.audio) return;
    if (++count <= s.limit) rows.push(s.list ? readingBook(b, i) : readingSlot(b, i, count - 1));
  });
  if (!s.list && rows.length) {
    rows = ['<div class="wr-case"><div class="wr-wood">' + rows.join('') + '</div></div>'];
  }
  if (s.articles && !q && s.filter === '全部') rows.push('<div class="wr-row help">文章收藏 · 微信读书仅返回收藏夹入口</div>');
  if (count > s.limit) rows.push('<button class="btn sm" data-act="wr-more">查看更多（剩余 ' + (count - s.limit) + '）</button>');
  list.innerHTML = rows.join('') || '<div class="empty">没有匹配的书籍</div>';
}

function paintWeRead() {
  var root = $('#view-weread');
  if (!root) return;
  var connected = !!(s.connected && s.books);
  var head = `<div class="page-head"><div><div class="wr-heading"><h1>微信读书</h1>${connected ? readingSwitch(s) : ''}</div>
    <div class="sub">${connected ? '上次同步 ' + readingStamp(s.refreshedAt) + (s.keyHint ? ' · ' + esc(s.keyHint) : '') + ' · 阅读时长单独统计' : '查看书架、本月阅读时长和单书进度'}</div></div>
    <div class="head-actions">
      <a class="btn" href="https://weread.qq.com/" target="_blank" rel="noopener noreferrer">打开微信读书 ↗</a>
      ${connected && !s.authExpired ? '<button class="btn" data-act="wr-batch-md" ' + (s.batch && s.batch.running ? 'disabled' : '') + '>批量导出 Markdown</button>' : ''}
      ${connected && !s.authExpired ? '<button class="btn" data-act="wr-batch-inc" ' + (s.batch && s.batch.running ? 'disabled' : '') + '>增量导出</button>' : ''}
      ${connected && !s.authExpired ? '<button class="btn" data-act="wr-batch-obs" ' + (s.batch && s.batch.running ? 'disabled' : '') + '>批量写入 Obsidian</button>' : ''}
      ${connected && !s.authExpired ? '<button class="btn ghost" data-act="wr-disconnect">断开连接</button>' : ''}
      ${connected && !s.authExpired ? '<button class="btn primary" data-act="wr-refresh" ' + (s.loading ? 'disabled' : '') + '>' + (s.loading ? '更新中…' : '刷新书架') + '</button>' : ''}
    </div></div>`;
  var body = '';
  if (!s.loaded) {
    body = '<div class="card">正在读取书架…</div>';
  } else if (!connected) {
    body = (s.error ? '<div role="alert" class="wr-error">' + esc(s.error) + ' <button class="btn sm" data-act="wr-retry">重试</button></div>' : '') +
      (location.protocol === 'file:' ? '<div class="card">微信读书已改为云端同步，请打开云端站点使用。</div>' : readingPreview() + readingIntro());
  } else {
    if (s.error) body += '<div role="alert" class="wr-error">' + esc(s.error) + ' <button class="btn sm" data-act="wr-retry">重试</button></div>';
    if (s.authExpired) {
      body += '<div role="alert" class="wr-error">' + esc(s.serverError || '微信读书授权已失效，请重新获取 API Key 后连接。') + '</div>' + readingIntro();
    } else if (s.stale) {
      body += '<div role="note" class="wr-error">' + esc(s.serverError || '暂时无法更新，当前显示上次同步的数据。') + '</div>';
    }
    body += readingSummary(s);
    if (s.batch) body += batchProgressHtml(s.batch);
  }
  root.innerHTML = head + body +
    '<p class="help wr-privacy">书架与阅读数据保存在你的账号下：API Key 仅用于本站云端只读拉取书架、时长与进度，不会显示在页面或写入学习备份，可随时「断开连接」清除。</p>';
  if (connected) updateReadingList(s);
}

function renderWeRead() {
  if (!s.loaded) {
    if (!s.loading) loadSnapshot();
  } else if (!s.loading && Date.now() - s.loadedAt > 60000) {
    loadSnapshot(true);
  }
  paintWeRead();
}

export { paintWeRead, readingCover, readingBook, readingCaption, updateReadingList, readingPreview, renderWeRead };
