/* =========================================================
 * Obsidian 同步 · 生成区标记与冲突判定（纯函数，可单独测试）
 *   网站只维护 START/END 标记之间的内容；标记后的手写内容原样保留。
 *   旧版没有标记的文件：只有与当前生成内容完全一致时才升级写入，
 *   其余一律视为冲突，必须由用户选择跳过 / 另存副本 / 覆盖。
 * =======================================================*/
var OBS_START = '<!-- STUDY-TRACKER:START -->';
var OBS_END = '<!-- STUDY-TRACKER:END -->';

function obsSplitHeader(raw) {
  var m = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.exec(raw);
  if (!m) return { header: '', body: raw };
  return { header: m[0], body: raw.slice(m[0].length) };
}

// Markdown 的 Front Matter 必须留在文件最前面，所以只把正文包进生成区标记。
function obsWrapGenerated(raw) {
  raw = String(raw == null ? '' : raw);
  var parts = obsSplitHeader(raw);
  var body = parts.body;
  if (body.charAt(0) === '\n') body = body.slice(1);
  var out = parts.header + OBS_START + '\n' + body;
  if (body && body.charAt(body.length - 1) !== '\n') out += '\n';
  out += OBS_END + '\n';
  return out;
}

function obsParseFile(text) {
  text = String(text == null ? '' : text);
  var start = text.indexOf(OBS_START);
  var end = text.lastIndexOf(OBS_END);
  if (start < 0 || end < 0 || end < start) return { marked: false, generated: text, prefix: '', inner: '', after: '' };
  var endAt = end + OBS_END.length;
  return {
    marked: true,
    prefix: text.slice(0, start),
    inner: text.slice(start + OBS_START.length, end),
    generated: text.slice(0, endAt),
    after: text.slice(endAt)
  };
}

// 同步基线只存短哈希，不把整篇生成内容塞进 localStorage。
function obsHashText(text) {
  var s = String(text == null ? '' : text), h = 2166136261 >>> 0;
  for (var i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16) + '-' + s.length;
}

/*
 * raw          网站本次生成的内容（未加标记）
 * existing     磁盘上已有内容（不存在为 null）
 * baselineHash 上次由网站写入的生成区哈希（没有记录时为 ''）
 *
 * 返回 { action: 'write' | 'none' | 'conflict', kind, status, write, hash, reason }
 *   write    —— 可以安全写入的最终内容（已保留手写尾部）
 *   conflict —— 需用户选择；write 是“确认覆盖”时写入的内容
 */
function obsPlanFile(raw, existing, baselineHash) {
  var wrapped = obsWrapGenerated(raw);
  var parsedNew = obsParseFile(wrapped);
  var newHash = obsHashText(parsedNew.generated);
  if (existing == null) {
    return { action: 'write', kind: 'new', status: '新增', write: wrapped, hash: newHash, reason: '' };
  }
  existing = String(existing);
  var current = obsParseFile(existing);
  if (!current.marked) {
    var normExisting = existing.replace(/\r\n/g, '\n').replace(/\s+$/, '');
    var normRaw = String(raw).replace(/\r\n/g, '\n').replace(/\s+$/, '');
    var normWrapped = wrapped.replace(/\r\n/g, '\n').replace(/\s+$/, '');
    if (normExisting === normRaw || normExisting === normWrapped) {
      return { action: 'write', kind: 'update', status: '更新', write: wrapped, hash: newHash, reason: '' };
    }
    return {
      action: 'conflict', kind: 'conflict', status: '冲突', reason: 'non-generated',
      write: wrapped, hash: newHash,
      legacy: true
    };
  }
  if (current.generated === parsedNew.generated) {
    return { action: 'none', kind: 'same', status: '未变', write: existing, hash: newHash, reason: '' };
  }
  if (baselineHash && obsHashText(current.generated) === baselineHash) {
    return { action: 'write', kind: 'update', status: '更新', write: parsedNew.generated + current.after, hash: newHash, reason: '' };
  }
  // 生成区被手动改过（或缺少基线）：不能直接推翻，保留手写尾部作为覆盖时的合并结果。
  return {
    action: 'conflict', kind: 'conflict', status: '冲突', reason: 'edited-generated',
    write: parsedNew.generated + current.after, hash: newHash,
    legacy: false
  };
}

function obsCopyPath(path) {
  var s = String(path || '').replace(/\\/g, '/');
  var i = s.lastIndexOf('/');
  var dir = i >= 0 ? s.slice(0, i + 1) : '';
  var name = i >= 0 ? s.slice(i + 1) : s;
  return dir + name.replace(/(\.md)?$/i, function (ext) { return ' (同步副本)' + (ext || '.md'); });
}

// 同步基线按「账号 + 仓库 + 模块根目录 + 相对路径」隔离，切换账号或仓库不会复用旧哈希。
function obsBaselineScope(account, vaultId, root) {
  return JSON.stringify([String(account || ''), String(vaultId || ''), String(root || '')]);
}
function obsBaselineMap(baseline, scopeKey) {
  var scopes = baseline && baseline.scopes && typeof baseline.scopes === 'object' && !Array.isArray(baseline.scopes) ? baseline.scopes : null;
  var map = scopes ? scopes[scopeKey] : null;
  return map && typeof map === 'object' && !Array.isArray(map) ? map : {};
}
function obsBaselineWith(baseline, scopeKey, map) {
  var current = baseline && baseline.scopes && typeof baseline.scopes === 'object' && !Array.isArray(baseline.scopes) ? baseline.scopes : {};
  var scopes = {};
  Object.keys(current).forEach(function (k) { scopes[k] = current[k]; });
  scopes[scopeKey] = map || {};
  return {scopes: scopes};
}

export {
  OBS_START, OBS_END, obsSplitHeader, obsWrapGenerated, obsParseFile,
  obsHashText, obsPlanFile, obsCopyPath,
  obsBaselineScope, obsBaselineMap, obsBaselineWith
};
