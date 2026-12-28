import test from 'node:test';
import assert from 'node:assert/strict';
import {renderMarkdown} from '../web/js/core/markdown.js';
import {focusSettlement,focusElapsedMs} from '../web/js/core/focus-time.js';
import {commandPages} from '../web/js/core/commands.js';
import {fsrsSettings} from '../web/js/core/review/fsrs.js';

test('正计时跨北京时间午夜、暂停和 180 分钟上限',()=>{
  const start=Date.parse('2026-12-27T23:50:00+08:00');
  const timer={minutes:180,flow:true,segments:[{s:start,e:start+600000}],start:start+1200000};
  const now=start+240*60000;
  assert.equal(focusElapsedMs(timer,now),180*60000);
  assert.deepEqual(focusSettlement(timer,now).days.map(d=>[d.date,d.minutes]),[['2026-12-27',10],['2026-12-28',170]]);
});
test('指令覆盖所有页面及科目',()=>{
  for(const [q,path] of Object.entries({wr:'weread',set:'settings',obs:'obsidian',高数:'exam?subject=math','408':'exam?subject=408',anki:'anki',plan:'plan',exam:'exam'}))assert.equal(commandPages(q)[0].route,path);
  assert.equal(commandPages('',true).length,19);
});
test('公式与代码分别转义，代码内不解析数学标记',()=>{
  const math=renderMarkdown('$<img onerror=alert(1)>$');
  assert.match(math,/data-tex=/);assert.doesNotMatch(math,/<img/);
  const code=renderMarkdown('~~~java\nclass Safe { String x = "$x$"; }\n~~~'.replaceAll('~~~',String.fromCharCode(96).repeat(3)));
  assert.match(code,/tok-keyword/);assert.doesNotMatch(code,/data-tex/);
  assert.doesNotMatch(renderMarkdown('[link](https://example.org/$x$)'),/href=/);
});
test('FSRS 微扰仅在显式开启时生效',()=>{
  assert.equal(fsrsSettings({}).enableFuzz,false);
  assert.equal(fsrsSettings({fsrs:{enableFuzz:true}}).enableFuzz,true);
});
