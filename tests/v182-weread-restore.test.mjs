import { openSecret } from '../server/crypto.js';
// V18.2 P1-03 / P1-04：微信读书 4 类缓存（书架、进度、笔记元数据、笔记分块）备份与恢复；禁止恢复 API Key。
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { fixture } from './db.mjs';
import { client, baseState } from './v182-helpers.mjs';

const state = () => baseState();
const sha = async v => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');

function seedWeread(env, account, key, connId, refreshedAt, shelf, progress, notes, chunks) {
  env.sql.prepare('INSERT INTO weread_accounts(account,api_key,conn_id,refreshed_at,payload) VALUES(?,?,?,?,?)')
    .run(account, key, connId, refreshedAt, JSON.stringify(shelf));
  for (const p of progress) {
    env.sql.prepare('INSERT INTO weread_progress(account,book_id,conn_id,auth,fetched_at,payload) VALUES(?,?,?,?,?,?)')
      .run(account, p.bookId, connId, 'auth-' + account, p.fetchedAt, JSON.stringify(p.value));
  }
  for (const n of notes) {
    env.sql.prepare('INSERT INTO weread_notes(account,book_id,auth,conn_id,fetched_at,payload) VALUES(?,?,?,?,?,?)')
      .run(account, n.bookId, 'auth-' + account, connId, n.fetchedAt, JSON.stringify(n.meta));
  }
  env.sql.prepare('DELETE FROM weread_note_chunks WHERE account=?').run(account);
  for (const c of chunks) {
    env.sql.prepare('INSERT INTO weread_note_chunks(account,book_id,kind,chunk_no,auth,conn_id,fetched_at,payload) VALUES(?,?,?,?,?,?,?,?)')
      .run(account, c.bookId, c.kind, c.chunkNo, 'auth-' + account, connId, c.fetchedAt, c.payload);
  }
  env.sql.prepare('INSERT INTO weread_request_versions(account,conn_id,kind,book_id,seq) VALUES(?,?,?,?,?)')
    .run(account, connId, 'progress', '', 3);
}
const shelfA = { books: [{ id: 'b1', title: '书一', author: '作者' }], articles: false, month: null };
const shelfA2 = { books: [{ id: 'b1', title: '书一新', author: '作者' }, { id: 'b2', title: '书二' }], articles: true, month: '2026-12' };
const progressA = [{ bookId: 'b1', fetchedAt: 5000, value: { percent: 42, note: '进度' } }];
const notesA = [{ bookId: 'b1', fetchedAt: 5000, meta: { version: 2, snapshot: 's1', counts: { bookmarks: 1, reviews: 0 }, chapters: [] } }];
const chunksA = [
  { bookId: 'b1', kind: 'bookmark', chunkNo: 0, fetchedAt: 5000, payload: JSON.stringify([{ id: 'm1', text: '划线' }]) },
  { bookId: 'b1', kind: 'review', chunkNo: 0, fetchedAt: 5000, payload: JSON.stringify([{ id: 'r1', text: '想法' }]) }
];
function setupA() {
  const env = fixture();
  const c = client(env);
  return (async () => {
    await c.putStudy('a', state());
    seedWeread(env, 'a', 'wrk-secret-key-a', 'conn-a', 4000, shelfA, progressA, notesA, chunksA);
    return { env, c };
  })();
}
async function connectB(env, shelf = { books: [{ id: 'bx', title: '旧目标书架' }] }, refreshedAt = 3000) {
  env.sql.prepare('INSERT INTO weread_accounts(account,api_key,conn_id,refreshed_at,payload) VALUES(?,?,?,?,?)')
    .run('b', 'wrk-own-key-b', 'conn-b', refreshedAt, JSON.stringify(shelf));
  env.sql.prepare('INSERT INTO weread_request_versions(account,conn_id,kind,book_id,seq) VALUES(?,?,?,?,?)')
    .run('b', 'conn-b', 'progress', '', 7);
}

test('V18.2 微信读书 4 类缓存导出完整且不泄露 API Key，账号隔离', async () => {
  const { env, c } = await setupA();
  await c.putStudy('b', state());
  const exp = (await c.exportBackup('a')).body;
  assert.equal(exp.moduleStatus.weread.status, 'complete');
  assert.equal(exp.modules.weread.connected, true);
  assert.deepEqual(exp.modules.weread.shelf, shelfA);
  assert.equal(exp.modules.weread.progress.length, 1);
  assert.equal(exp.modules.weread.notes.length, 1);
  assert.equal(exp.modules.weread.chunks.length, 2);
  assert.ok(!JSON.stringify(exp).includes('wrk-secret-key-a'), '备份不得包含 API Key');
  const other = (await c.exportBackup('b')).body;
  assert.equal(other.modules.weread.connected, false);
  assert.equal(other.moduleStatus.weread.status, 'empty');
  void env;
});

test('V18.2 微信读书恢复必须已连接同一账号：未连接 409 weread_not_connected，且不泄露 Key', async () => {
  const { env, c } = await setupA();
  await c.putStudy('b', state());
  const exp = (await c.exportBackup('a')).body;
  const rev = (await c.exportBackup('b')).body.modules.study.revision;
  const res = await c.restore('b', { requestId: 'wr-noconn', expectedRevision: rev, modules: ['weread'], mode: 'overwrite', confirm: true, backupStatus: { weread: exp.moduleStatus.weread }, data: { weread: exp.modules.weread } });
  assert.equal(res.status, 409);
  const j = await res.json();
  assert.equal(j.error, 'weread_not_connected');
  const row = env.sql.prepare('SELECT * FROM weread_accounts WHERE account=?').get('b');
  assert.equal(row, undefined);
  const revB = (await c.exportBackup('b')).body.modules.study.json?.revision ?? (await c.exportBackup('b')).body.modules.study.revision;
  assert.equal(revB, rev, '失败不得推进学习记录版本');
});

async function sameOwnerBackup(w){
  const src=fixture();
  seedWeread(src,'b','wrk-own-key-b','previous',w.refreshedAt,w.shelf,w.progress,w.notes,w.chunks);
  return (await client(src).exportBackup('b')).body;
}
test('V18.2 微信读书覆盖恢复：4 类缓存全部回读一致，连接 API Key/conn_id 保持目标账号原值', async () => {
  const { env, c } = await setupA();
  await c.putStudy('b', state());
  connectB(env);
  // 目标原有进度/笔记/分块：覆盖时应被替换
  env.sql.prepare('INSERT INTO weread_progress(account,book_id,conn_id,auth,fetched_at,payload) VALUES(?,?,?,?,?,?)').run('b', 'old', 'conn-b', 'old-auth', 9000, JSON.stringify({ percent: 99 }));
  env.sql.prepare('INSERT INTO weread_note_chunks(account,book_id,kind,chunk_no,auth,conn_id,fetched_at,payload) VALUES(?,?,?,?,?,?,?,?)').run('b', 'old', 'bookmark', 0, 'old-auth', 'conn-b', 9000, '[]');
  const foreign=(await c.exportBackup('a')).body;
  const rev=(await c.exportBackup('b')).body.modules.study.revision;
  const denied=await c.restore('b',{requestId:'wr-denied',expectedRevision:rev,modules:['weread'],mode:'overwrite',confirm:true,backupStatus:foreign.moduleStatus,data:foreign.modules});
  assert.equal(denied.status,409);
  assert.equal((await denied.json()).error,'weread_binding');
  const exp=await sameOwnerBackup(foreign.modules.weread);
  const res = await c.restore('b', { requestId: 'wr-overwrite', expectedRevision: rev, modules: ['weread'], mode: 'overwrite', confirm: true, backupStatus: { weread: exp.moduleStatus.weread }, data: { weread: exp.modules.weread } });
  assert.equal(res.status, 200, await res.clone().text());
  const rep = await res.json();
  assert.equal(rep.studyTouched, false);
  assert.equal(rep.revision, rev);
  assert.deepEqual(rep.counts.weread, { action: 'replace', applied: 4, shelfApplied: true, shelfKept: false, expected: 4, changes: 5 });
  const conn = env.sql.prepare('SELECT * FROM weread_accounts WHERE account=?').get('b');
  assert.equal(await openSecret(Buffer.alloc(32,7).toString('base64'),'b',conn.api_key),'wrk-own-key-b', 'API Key 绝不由备份覆盖');
  assert.equal(conn.conn_id, 'conn-b');
  assert.equal(conn.refreshed_at, 4000);
  assert.deepEqual(JSON.parse(conn.payload), shelfA);
  const pgs = env.sql.prepare('SELECT * FROM weread_progress WHERE account=?').all('b');
  assert.equal(pgs.length, 1);
  assert.equal(pgs[0].book_id, 'b1');
  assert.equal(pgs[0].conn_id, 'conn-b');
  assert.equal(JSON.parse(pgs[0].payload).percent, 42);
  const notes = env.sql.prepare('SELECT * FROM weread_notes WHERE account=?').all('b');
  assert.equal(notes.length, 1);
  assert.equal(notes[0].conn_id, 'conn-b');
  const chunks = env.sql.prepare('SELECT * FROM weread_note_chunks WHERE account=? ORDER BY kind').all('b');
  assert.equal(chunks.length, 2);
  assert.ok(chunks.every(x => x.conn_id === 'conn-b' && x.fetched_at === 5000));
  assert.equal(JSON.parse(chunks[0].payload).length >= 1, true);
  // 旧请求版本被推进使恢复前发起的请求失效
  const rv = env.sql.prepare('SELECT seq FROM weread_request_versions WHERE account=? AND conn_id=?').get('b', 'conn-b');
  assert.equal(rv.seq, 8);
  // 回读导出一致
  const after = (await c.exportBackup('b')).body;
  assert.deepEqual(after.modules.weread.shelf, shelfA);
  assert.equal(after.modules.weread.progress.length, 1);
  assert.equal(after.modules.weread.notes.length, 1);
  assert.equal(after.modules.weread.chunks.length, 2);
  // 源账号未受影响
  assert.deepEqual((await c.exportBackup('a')).body.modules.weread.shelf, shelfA);
});

test('V18.2 微信读书合并恢复：本地更新的进度/笔记/分块/书架不被旧备份回退', async () => {
  const { env, c } = await setupA();
  await c.putStudy('b', state());
  connectB(env, shelfA2, 8000);
  // b 的进度、笔记、分块均比备份新
  env.sql.prepare('INSERT INTO weread_progress(account,book_id,conn_id,auth,fetched_at,payload) VALUES(?,?,?,?,?,?)').run('b', 'b1', 'conn-b', 'auth-b', 9000, JSON.stringify({ percent: 88 }));
  env.sql.prepare('INSERT INTO weread_notes(account,book_id,auth,conn_id,fetched_at,payload) VALUES(?,?,?,?,?,?)').run('b', 'b1', 'auth-b', 'conn-b', 9000, JSON.stringify({ version: 3, snapshot: 'new' }));
  env.sql.prepare('INSERT INTO weread_note_chunks(account,book_id,kind,chunk_no,auth,conn_id,fetched_at,payload) VALUES(?,?,?,?,?,?,?,?)').run('b', 'b1', 'bookmark', 0, 'auth-b', 'conn-b', 9000, JSON.stringify([{ id: 'new' }]));
  const old = { connected: true, refreshedAt: 4000, shelf: shelfA, progress: progressA, notes: notesA, chunks: chunksA };
  old.binding=(await sameOwnerBackup(old)).modules.weread.binding;
  const res = await c.restore('b', { requestId: 'wr-merge-keep', expectedRevision: 1, modules: ['weread'], mode: 'merge', backupStatus: { weread: { status: 'complete', count: 4, sha256: await sha(old) } }, data: { weread: old } });
  assert.equal(res.status, 200, await res.clone().text());
  const rep = await res.json();
  assert.equal(rep.counts.weread.shelfKept, true);
  assert.equal(rep.counts.weread.shelfApplied, false);
  assert.equal(JSON.parse(env.sql.prepare('SELECT payload FROM weread_accounts WHERE account=?').get('b').payload).books[0].title, '书一新');
  assert.equal(JSON.parse(env.sql.prepare('SELECT payload FROM weread_progress WHERE account=? AND book_id=?').get('b', 'b1').payload).percent, 88);
  assert.equal(JSON.parse(env.sql.prepare('SELECT payload FROM weread_notes WHERE account=? AND book_id=?').get('b', 'b1').payload).version, 3);
  assert.equal(JSON.parse(env.sql.prepare('SELECT payload FROM weread_note_chunks WHERE account=? AND book_id=?').get('b', 'b1').payload)[0].id, 'new');
});

test('V18.2 微信读书合并恢复：备份较新时补充本地缺失缓存，旧于本地的记录保留', async () => {
  const { env, c } = await setupA();
  await c.putStudy('b', state());
  connectB(env, { books: [{ id: 'bx', title: '旧目标书架' }] }, 3000);
  const backup = {
    connected: true, refreshedAt: 6000, shelf: shelfA2,
    progress: [{ bookId: 'b1', fetchedAt: 5000, value: { percent: 42 } }, { bookId: 'b2', fetchedAt: 6000, value: { percent: 10 } }],
    notes: [{ bookId: 'b2', fetchedAt: 6000, meta: { version: 2, snapshot: 's2' } }],
    chunks: [{ bookId: 'b2', kind: 'bookmark', chunkNo: 0, fetchedAt: 6000, payload: JSON.stringify([{ id: 'b2-m1' }]) }]
  };
  backup.binding=(await sameOwnerBackup(backup)).modules.weread.binding;
  const res = await c.restore('b', { requestId: 'wr-merge-add', expectedRevision: 1, modules: ['weread'], mode: 'merge', backupStatus: { weread: { status: 'complete', count: 4, sha256: await sha(backup) } }, data: { weread: backup } });
  assert.equal(res.status, 200, await res.clone().text());
  const rep = await res.json();
  assert.equal(rep.counts.weread.shelfApplied, true);
  assert.deepEqual(JSON.parse(env.sql.prepare('SELECT payload FROM weread_accounts WHERE account=?').get('b').payload), shelfA2);
  const pgs = env.sql.prepare('SELECT book_id,payload FROM weread_progress WHERE account=? ORDER BY book_id').all('b');
  assert.deepEqual(pgs.map(x => x.book_id), ['b1', 'b2']);
  assert.equal(JSON.parse(env.sql.prepare('SELECT payload FROM weread_notes WHERE account=? AND book_id=?').get('b', 'b2').payload).snapshot, 's2');
  const ch = env.sql.prepare('SELECT * FROM weread_note_chunks WHERE account=? AND book_id=?').all('b', 'b2');
  assert.equal(ch.length, 1);
  assert.equal(ch[0].conn_id, 'conn-b');
});

test('V18.2 微信读书备份结构校验：禁止 key/token 字段、非法时间/分块/长度，摘要不符均拒绝', async () => {
  const { env, c } = await setupA();
  await c.putStudy('b', state());
  connectB(env);
  const base = { connected: true, refreshedAt: 4000, shelf: shelfA, progress: [], notes: [], chunks: [] };
  for (const field of ['apiKey', 'api_key', 'key', 'token', 'password']) {
    const bad = { ...base, [field]: 'x' };
    const res = await c.restore('b', { requestId: 'wr-badkey-' + field, expectedRevision: 1, modules: ['weread'], mode: 'merge', backupStatus: { weread: { status: 'complete' } }, data: { weread: bad } });
    assert.equal(res.status, 400, field);
    assert.equal((await res.json()).error, 'weread_key_forbidden', field);
  }
  const cases = [
    { ...base, refreshedAt: 1.5 },
    { ...base, refreshedAt: -1 },
    { ...base, progress: [{ bookId: 'b1', fetchedAt: -2, value: {} }] },
    { ...base, notes: [{ bookId: 'b1', fetchedAt: 1, meta: null }] },
    { ...base, notes: [{ bookId: 'b1', fetchedAt: 1, meta: [] }] },
    { ...base, notes: [{ bookId: 'b1', fetchedAt: 1, meta: { x: 1 } }, { bookId: 'b1', fetchedAt: 2, meta: { x: 2 } }] },
    { ...base, chunks: [{ bookId: 'missing-note', kind: 'bookmark', chunkNo: 0, fetchedAt: 1, payload: 'x' }] },
    { ...base, chunks: [{ bookId: 'b1', kind: 'other', chunkNo: 0, fetchedAt: 1, payload: 'x' }] },
    { ...base, chunks: [{ bookId: 'b1', kind: 'bookmark', chunkNo: 0, fetchedAt: 1, payload: 'x' }] }
  ];
  for (let i = 0; i < cases.length; i++) {
    const res = await c.restore('b', { requestId: 'wr-badfmt-' + i, expectedRevision: 1, modules: ['weread'], mode: 'merge', backupStatus: { weread: { status: 'complete' } }, data: { weread: cases[i] } });
    assert.equal(res.status, 400, 'case ' + i);
    assert.equal((await res.json()).error, 'weread_format', 'case ' + i);
  }
  const exp = (await c.exportBackup('a')).body;
  const tampered = JSON.parse(JSON.stringify(exp.modules.weread));
  tampered.shelf.books[0].title = '被篡改';
  const bad = await c.restore('b', { requestId: 'wr-digest', expectedRevision: 1, modules: ['weread'], mode: 'overwrite', confirm: true, backupStatus: { weread: exp.moduleStatus.weread }, data: { weread: tampered } });
  assert.equal(bad.status, 409);
  assert.equal((await bad.json()).error, 'module_integrity');
  void env;
});
