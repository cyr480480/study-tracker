import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import { fixture } from './db.mjs';

const root = 'https://tracker.test';
const st = (extra = {}) => ({ schema: 2, settings: { dailyGoal: 3 }, courses: [], days: {}, resources: [], examLogs: [], tasks: [], mistakes: [], studyPlan: { done: {}, order: {}, locks: [] }, algo: { problems: [], history: [] }, ...extra });
const call = (env, path, method = 'GET', body) => worker.fetch(new Request(root + path, { method, headers: { 'oai-authenticated-user-id': 'u','X-Study-Account':encodeURIComponent('u'), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }), env);
const snap = (collected, cards, answers, ms) => { const r = Math.floor(answers / 4); return { collected, decks: [{ path: ['算法'], counts: [cards, 0, 0, 0, 0, 0], days: [['2026-12-26', answers, ms, r, r, r, answers - 3 * r]] }] }; };
const current = snap(5000, 7107, 53, 639);
const older = snap(4000, 7000, 30, 400);
const newer = snap(6000, 7200, 60, 700);
const req = (extra = {}) => ({ requestId: 'anki-' + Math.random().toString(36).slice(2), expectedRevision: 1, modules: ['anki'], mode: 'merge', backupStatus: { anki: { status: 'complete' } }, data: { anki: { collected: older.collected, payload: older } }, ...extra });

async function setup(withCurrent = true) {
  const env = fixture();
  assert.equal((await worker.fetch(new Request(root + '/api/study', { method: 'PUT', headers: { 'oai-authenticated-user-id': 'u', 'X-Study-Account': 'u', 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: 0, state: st() }) }), env)).status, 200);
  if (withCurrent) env.sql.prepare('INSERT INTO anki_stats VALUES(?,?,?)').run('u', current.collected, JSON.stringify(current));
  return env;
}
const cloudAnki = async env => (await (await call(env, '/api/backup')).json()).modules.anki;

test('V18.1 P0 Anki 快照：7107 卡/53 次作答不被 7000 卡/30 次旧快照覆盖', async () => {
  const env = await setup();
  const r = await call(env, '/api/backup/restore', 'POST', req({ requestId: 'a-old' }));
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.counts.anki.action, 'skip');
  assert.equal(j.skipped.anki, 'current_newer');
  const after = await cloudAnki(env);
  assert.equal(after.collected, 5000);
  assert.equal(after.payload.decks[0].counts[0], 7107);
  assert.equal(after.payload.decks[0].days[0][1], 53);
});

test('V18.1 P0 Anki 快照：相同时间戳不同内容需人工选择，合法输入拒绝', async () => {
  const env = await setup();
  const sameTime = snap(5000, 7000, 30, 400);
  const conflict = await call(env, '/api/backup/restore', 'POST', req({ requestId: 'a-conflict', data: { anki: { collected: 5000, payload: sameTime } } }));
  assert.equal(conflict.status, 409);
  assert.equal((await conflict.json()).error, 'anki_conflict');
  const pv = await (await call(env, '/api/backup/preview', 'POST', { modules: ['anki'], mode: 'merge', data: { anki: { collected: 5000, payload: sameTime } } })).json();
  assert.equal(pv.anki.action, 'conflict');
  assert.equal(pv.anki.currentSummary.answers, 53);
  assert.equal(pv.anki.backupSummary.answers, 30);
  const keep = await call(env, '/api/backup/restore', 'POST', req({ requestId: 'a-keep', ankiChoice: 'current', data: { anki: { collected: 5000, payload: sameTime } } }));
  assert.equal(keep.status, 200);
  assert.equal((await keep.json()).skipped.anki, 'conflict_keep_current');
  assert.equal((await cloudAnki(env)).payload.decks[0].counts[0], 7107);
  const take = await call(env, '/api/backup/restore', 'POST', req({ requestId: 'a-take', expectedRevision: 2, ankiChoice: 'backup', data: { anki: { collected: 5000, payload: sameTime } } }));
  assert.equal(take.status, 200);
  assert.equal((await take.json()).counts.anki.applied, true);
  assert.equal((await cloudAnki(env)).payload.decks[0].counts[0], 7000);
  // 非法时间戳与损坏快照
  for (const [bad, code] of [
    [{ collected: 'bad', payload: { collected: 'bad', decks: [] } }, 'anki_timestamp_invalid'],
    [{ collected: Date.now() + 99999999, payload: snap(Date.now() + 99999999, 1, 1, 1) }, 'anki_timestamp_invalid'],
    [{ collected: 4000, payload: { collected: 4000, decks: [], extra: 1 } }, 'anki_format'],
    [{ collected: 4000, payload: { collected: 4000, decks: [{ path: ['A'], counts: [1], days: [] }] } }, 'anki_format']
  ]) {
    const r = await call(env, '/api/backup/restore', 'POST', req({ requestId: 'a-bad-' + Math.random(), data: { anki: bad } }));
    assert.equal(r.status, 400);
    assert.equal((await r.json()).error, code);
  }
});

test('V18.1 P0 Anki 快照：当前无快照可导入；覆盖降级需明确确认并显示差异', async () => {
  const env = await setup(false);
  const first = await call(env, '/api/backup/restore', 'POST', req({ requestId: 'a-insert' }));
  assert.equal(first.status, 200);
  assert.equal((await first.json()).counts.anki.action, 'insert');
  assert.equal((await cloudAnki(env)).collected, 4000);
  // 换成当前较新快照
  env.sql.prepare('UPDATE anki_stats SET collected=?,payload=? WHERE account=?').run(newer.collected, JSON.stringify(newer), 'u');
  const down = await call(env, '/api/backup/restore', 'POST', req({ requestId: 'a-down', expectedRevision: 2, mode: 'overwrite', confirm: true, data: { anki: { collected: older.collected, payload: older } } }));
  assert.equal(down.status, 409);
  const dj = await down.json();
  assert.equal(dj.error, 'downgrade_requires_confirmation');
  assert.equal(dj.currentSummary.cards, 7200);
  assert.equal(dj.backupSummary.cards, 7000);
  const ok = await call(env, '/api/backup/restore', 'POST', req({ requestId: 'a-down-ok', expectedRevision: 2, mode: 'overwrite', confirm: true, confirmDowngrade: true, data: { anki: { collected: older.collected, payload: older } } }));
  assert.equal(ok.status, 200);
  assert.equal((await cloudAnki(env)).collected, 4000);
});

test('V18.1 P0 Anki 快照：恢复过程中新的自动同步到达不得被旧备份回退覆盖', async () => {
  const env = await setup();
  const orig = env.DB.batch;
  let release;
  const gate = new Promise(r => { release = r; });
  env.DB.batch = async items => { await gate; return orig.call(env.DB, items); };
  const pending = call(env, '/api/backup/restore', 'POST', req({ requestId: 'a-sync', data: { anki: { collected: 6000, payload: newer } } }));
  // 模拟 Windows Anki 自动同步在恢复提交前写入更新的快照
  await new Promise(r => setTimeout(r, 20));
  env.sql.prepare('UPDATE anki_stats SET collected=?,payload=? WHERE account=? AND collected<=?').run(7000, JSON.stringify(snap(7000, 7300, 70, 800)), 'u', 7000);
  release();
  const res = await pending;
  assert.equal(res.status, 200);
  const j = await res.json();
  assert.equal(j.counts.anki.applied, false);
  assert.equal(j.skipped.anki, 'newer_snapshot_arrived');
  assert.equal((await cloudAnki(env)).collected, 7000, '新到达的同步快照未被回退');
  env.DB.batch = orig;
  // 重复恢复同一份 ZIP（同一 requestId）幂等
  const again = await (await call(env, '/api/backup/restore', 'POST', req({ requestId: 'a-sync', data: { anki: { collected: 6000, payload: newer } } }))).json();
  assert.equal(again.ok, true);
  assert.equal((await cloudAnki(env)).collected, 7000);
});
