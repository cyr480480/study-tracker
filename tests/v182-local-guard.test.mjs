// V18.2 P0-01 / P0-04 前端保护规则与账号隔离键（纯模块可在 Node 运行）。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { studyRestoreGuard, canApplyRemoteStudy } from '../web/js/core/backup/local-guard.js';
import {
  scopeAccount, safetyDbName, safetyRecordId, searchRecentKey, searchIndexMetaKey,
  syncLeaderKey, syncCachePrefix
} from '../web/js/core/account-scope.js';
import { createSyncCoordinator } from '../web/js/core/sync/leader.js';

test('V18.2 P0-01 本机保护规则：12 项场景（仅其他模块/未同步/预览后变化/用户选择/恢复期变化）', () => {
  // 1. 仅恢复健康/Anki 时完全不检查、不拦截本机学习数据。
  assert.deepEqual(studyRestoreGuard({ hasStudy: false, localPending: true, localChanged: true }), { blocked: false, action: 'skip', reason: 'module-isolated' });
  // 2. 仅其他模块且本机有未同步修改，也直接跳过保护。
  assert.equal(studyRestoreGuard({ hasStudy: false, localPending: true, forceChoice: null }).blocked, false);
  // 3. 恢复 study + 本机未同步修改 → 暂停并询问。
  assert.deepEqual(studyRestoreGuard({ hasStudy: true, localPending: true, localChanged: false }), { blocked: true, action: 'ask', reason: 'pending-local-changes' });
  // 4. 恢复 study + 预览后本机又被其他标签页修改 → 暂停并询问。
  assert.deepEqual(studyRestoreGuard({ hasStudy: true, localPending: false, localChanged: true }), { blocked: true, action: 'ask', reason: 'local-changed-after-preview' });
  // 5. 同时未同步且预览后变化 → 仍暂停。
  assert.equal(studyRestoreGuard({ hasStudy: true, localPending: true, localChanged: true }).blocked, true);
  // 6. 本机干净 → 直接继续。
  assert.deepEqual(studyRestoreGuard({ hasStudy: true, localPending: false, localChanged: false }), { blocked: false, action: 'proceed', reason: 'clean' });
  // 7. 用户选择“先同步”并完成同步 → 允许继续。
  assert.deepEqual(studyRestoreGuard({ hasStudy: true, localPending: false, localChanged: false, forceChoice: 'synced' }), { blocked: false, action: 'synced', reason: 'user-choice' });
  // 8. 用户选择“保留本机继续” → 允许继续但后续不回写本机。
  assert.equal(studyRestoreGuard({ hasStudy: true, localPending: true, localChanged: true, forceChoice: 'keep' }).action, 'keep');
  assert.equal(canApplyRemoteStudy({ localChoice: 'keep', beforeRestoreRaw: '{"a":1}', latestRaw: '{"a":1}' }).apply, false);
  // 9. 用户选择“保留本机”：即便本机未变也不覆盖。
  assert.equal(canApplyRemoteStudy({ localChoice: 'keep', beforeRestoreRaw: null, latestRaw: null }).reason, 'kept-local');
  // 10. 恢复前本机为空、恢复后仍为空 → 无本机状态可覆盖，可应用远端结果。
  assert.deepEqual(canApplyRemoteStudy({ beforeRestoreRaw: null, latestRaw: null }), { apply: true, reason: 'no-local-state' });
  // 11. 恢复期间本机被修改 → 不应用远端结果，保留本机待下次同步合并。
  assert.deepEqual(canApplyRemoteStudy({ beforeRestoreRaw: '{"v":1}', latestRaw: '{"v":2}' }), { apply: false, reason: 'local-changed-during-restore' });
  // 12. 恢复期间本机未变 → 回读云端覆盖本机；仅有单侧快照缺失时保守不覆盖。
  assert.deepEqual(canApplyRemoteStudy({ beforeRestoreRaw: '{"v":1}', latestRaw: '{"v":1}' }), { apply: true, reason: 'unchanged' });
  assert.equal(canApplyRemoteStudy({ beforeRestoreRaw: '{"v":1}', latestRaw: null }).apply, false);
  assert.equal(canApplyRemoteStudy({ beforeRestoreRaw: null, latestRaw: '{"v":2}' }).apply, false);
});

test('V18.2 P0-01 前端恢复向导已接入本机保护、预览绑定与请求幂等（源码接线核对）', () => {
  const src = ['export','restore-wizard','preview','codec'].map(name=>fs.readFileSync('web/js/features/backup/'+name+'.js','utf8')).join('\n');
  assert.match(src, /studyRestoreGuard\(\{hasStudy:true/);
  assert.match(src, /localSyncInfo\(\)/);
  assert.match(src, /canApplyRemoteStudy\(\{localChoice,beforeRestoreRaw:rawBeforeRestore,latestRaw:latest\}\)/);
  assert.match(src, /needStudy\?readRaw\(\):null/);
  assert.match(src, /if\(needStudy\)\{[\s\S]{0,120}else/);
  assert.match(src, /previewId:currentPreview\.previewId/);
  assert.match(src, /safetySnapshot:safetyId/);
  assert.match(src, /restoreRequestId=makeRequestId\(\)/);
  // 仅恢复健康/Anki 时不得调用 save(...remote.state)。
  const block = src.slice(src.indexOf('let localMode='), src.indexOf('closeModal();render();'));
  assert.match(block, /if\(needStudy\)\{/);
  assert.ok(!/else\s*\{[^}]*save\(/.test(block));
  // 先同步入口确实走 syncNow，并复查是否仍有未同步修改。
  assert.match(src, /await syncNow\(\)/);
  assert.match(src, /if\(after\.pending\|\|after\.unknown\)/);
});

test('V18.2 P0-04 本机缓存键按账号隔离且稳定、不会互相覆盖', () => {
  assert.equal(scopeAccount('alice@example.com'), scopeAccount('alice@example.com'));
  assert.notEqual(scopeAccount('alice@example.com'), scopeAccount('bob@example.com'));
  assert.notEqual(scopeAccount('a/b'), scopeAccount('a_b'));
  assert.equal(scopeAccount(''), 'anonymous');
  assert.equal(scopeAccount(null), 'anonymous');
  assert.equal(scopeAccount('x'.repeat(300)).length <= 120, true);
  assert.notEqual(safetyDbName('alice'), safetyDbName('bob'));
  assert.match(safetyDbName('alice'), /^study-tracker-safety-/);
  assert.notEqual(safetyRecordId('alice', 'id1'), safetyRecordId('bob', 'id1'));
  assert.notEqual(searchRecentKey('alice'), searchRecentKey('bob'));
  assert.notEqual(searchIndexMetaKey('alice'), searchIndexMetaKey('bob'));
  assert.notEqual(syncLeaderKey('alice'), syncLeaderKey('bob'));
  assert.notEqual(syncCachePrefix('alice', 'k'), syncCachePrefix('bob', 'k'));
  // 中文/特殊字符账号也能生成安全键，不包含原始路径分隔符。
  for (const acc of ['张三', 'a/b?c#d', 'user+tag@example.com']) {
    assert.ok(!/[?#/\\]/.test(safetyDbName(acc)));
    assert.match(safetyDbName(acc), /^[A-Za-z0-9._~%-]+$/);
  }
});

test('V18.2 P0-04 多标签同步租约按账号隔离：不同账号互不抢占同一租约键', () => {
  const store = new Map();
  const storage = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
  const now = () => 1700000000000;
  const a1 = createSyncCoordinator('alice', { storage, now, id: 'tab-a1', BroadcastChannel: null });
  const a2 = createSyncCoordinator('alice', { storage, now, id: 'tab-a2', BroadcastChannel: null });
  const b1 = createSyncCoordinator('bob', { storage, now, id: 'tab-b1', BroadcastChannel: null });
  a1.start(); a2.start(); b1.start();
  assert.equal(a1.isLeader(), true);
  assert.equal(a2.isLeader(), false, '同账号第二标签页不能成为租约持有者');
  assert.equal(b1.isLeader(), true, '不同账号租约互不影响');
  assert.notEqual(syncLeaderKey('alice'), syncLeaderKey('bob'));
  assert.equal(a2.acquire(), false);
  assert.equal(b1.acquire(), true);
  store.set(syncLeaderKey('alice'), JSON.stringify({ id: 'tab-a2', expires: now() + 20000 }));
  assert.equal(a1.isLeader(), false);
  assert.equal(b1.isLeader(), true);
  a1.stop(); a2.stop(); b1.stop();
});

test('V18.2 P0-04 搜索与安全快照源码使用账号隔离键，账号切换使旧索引失效', () => {
  const search = fs.readFileSync('web/js/features/search.js', 'utf8');
  assert.match(search, /searchRecentKey\(searchAccount\(\)\)/);
  assert.match(search, /indexAccount/);
  assert.match(search, /ensureAccountScope\(\)/);
  assert.match(search, /builtFor!==searchAccount\(\)/);
  assert.match(search, /study-account-changed/);
  const backup = ['export','restore-wizard','preview','codec'].map(name=>fs.readFileSync('web/js/features/backup/'+name+'.js','utf8')).join('\n');
  assert.match(backup, /indexedDB\.open\(safetyDbName\(account\),1\)/);
  assert.match(backup, /rec\.account!==account/);
  assert.match(backup, /storeSafetySnapshot\(safety\.bytes,safetySha,ac\)/);
  assert.match(backup, /verifySafetySnapshot\(safetyId,safetySha,safety\.bytes\.length,ac\)/);
  const leader = fs.readFileSync('web/js/core/sync/leader.js', 'utf8');
  assert.match(leader, /syncLeaderKey\(account/);
  const sync = fs.readFileSync('web/js/features/sync.js', 'utf8');
  assert.match(sync, /'\/sync-v1\/' \+ account/);
  assert.match(sync, /navigator\.locks\.request\('study\/' \+ account/);
});
