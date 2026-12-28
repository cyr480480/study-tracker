import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {client} from '../v182-helpers.mjs';
import {fixture} from '../db.mjs';
test('V23 Anki 旧版与高遗忘摘要校验、回读及备份',async()=>{
  const env=fixture();env.OWNER_ACCOUNT='user';env.ANKI_WRITER_HASH=createHash('sha256').update('fixture').digest('hex');
  const c=client(env),post=body=>c.call('user','/api/anki','POST',body,{'X-Anki-Key':'fixture'});
  const snapshot={collected:Date.now(),decks:[{path:['a'],counts:[0,0,1,0,0,0],days:[]}]};
  assert.equal((await post(snapshot)).status,200);
  const read=await c.call('user','/api/anki');
  assert.equal(read.headers.get('X-Anki-Repo'),'OWNER/anki-cloud-sync');
  assert.deepEqual(await read.json(),snapshot);
  const line={deckPath:'a',title:'摘要',reps:24,lapses:8,ivl:20};
  for(const leeches of [Array(101).fill(line),[{...line,title:'a'.repeat(81)}],[{...line,fields:'bad'}],[{...line,ivl:'1'}]])assert.equal((await post({...snapshot,leeches})).status,400);
  snapshot.leeches=[line];assert.equal((await post(snapshot)).status,200);
  assert.deepEqual(await (await c.call('user','/api/anki')).json(),snapshot);
  assert.match(JSON.stringify((await c.exportBackup('user')).body.modules.anki),/摘要/);
});

