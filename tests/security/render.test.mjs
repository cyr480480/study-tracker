import test from 'node:test';
import assert from 'node:assert/strict';
import {renderMarkdown} from '../../web/js/core/markdown.js';
import {structuredNote} from '../../web/js/core/structured-note.js';
test('V23 Markdown 与结构化粘贴禁止注入',()=>{
  assert.doesNotMatch(renderMarkdown(':::details <script>\n==<iframe>==\n:::'),/<script>|<iframe>/);
  assert.equal(structuredNote('{"__proto__":"bad","token":"bad"}').token,undefined);
});
