import {loadChunk} from '../core/chunk.js';
let HOT_LESSONS,lessonDiagram;
export async function loadLessons(){
  if (HOT_LESSONS) return;
  const [lessons, diagrams]=await Promise.all([loadChunk(import('../core/hot-lessons.js')),loadChunk(import('./hot-diagrams.js'))]);
  HOT_LESSONS=lessons.HOT_LESSONS;
  lessonDiagram=diagrams.lessonDiagram;
}
import { esc } from '../core/util.js';
import { renderMarkdown } from '../core/markdown.js';

// 注释与核心语句同源，演示只读取固定示例，绝不执行用户编辑的代码。
function lessonSteps(lesson) {
  return lesson.java.split('\n').filter(function (line) {
    return line.includes(' // ');
  }).map(function (line) { return line.trim().split(' // '); });
}

function lessonDocs(h) {
  var lesson = HOT_LESSONS[h.no];
  var level = { easy: '简单', medium: '中等', hard: '困难' }[h.difficulty];
  var sample = lesson.example;
  var split = lesson.question.indexOf('？') + 1;
  var vars = lesson.vars.map(function (v) { return '| `' + v[0] + '` | ' + v[1] + ' |'; });
  var lines = lessonSteps(lesson).map(function (step, i) {
    return '### 第 ' + (i+1) + ' 步\n\n```java\n' + step[0] + '\n```\n\n' + step[1] + '。';
  });
  return {
    statement: [
      '**LeetCode ' + h.no + '. ' + h.title + '（' + level + '）**',
      '## 一、题目要求', lesson.task,
      '```text\n输入  ' + sample[0] + '\n输出  ' + sample[1] + '\n```'
    ].join('\n\n'),
    analysis: [
      '## 二、理解' + lesson.topic,
      '| 关键变量 | 含义与作用 |\n| --- | --- |\n' + vars.join('\n'),
      '## 三、动态演示',
      lesson.frames.map(function (f, i) { return (i+1) + '. ' + f[1]; }).join('\n'),
      '## 四、逐行理解核心代码', lines.join('\n\n'),
      '## 五、' + lesson.question.slice(0, split), lesson.question.slice(split),
      '## 六、完整代码（详细注释版）', '```java\n' + lesson.java + '\n```',
      '- **时间复杂度**　' + lesson.time + '\n- **空间复杂度**　' + lesson.space,
      '## 七、记忆口诀', '**' + lesson.memory + '**'
    ].join('\n\n')
  };
}

function lessonDemoHtml(h) {
  return '<div class="lesson-demo" data-no="' + h.no + '">' +
    '<div class="ar-doc-foot"><button class="btn sm ghost" data-act="lesson-step" data-step="0">重置</button>' +
    '<button class="btn sm primary" data-act="lesson-step" data-step="play">播放</button>' +
    '<button class="btn sm ghost" data-act="lesson-step" data-step="-1" disabled>上一步</button>' +
    '<button class="btn sm blue" data-act="lesson-step" data-step="1">下一步</button></div>' +
    '<div class="lesson-screen" aria-live="polite">' + lessonFrame(h.no, 0) + '</div></div>';
}

function lessonFrame(no, index) {
  var lesson = HOT_LESSONS[no];
  var frame = lesson.frames[index - 1];
  var line = frame && lessonSteps(lesson)[frame[0] - 1];
  return '<div class="lv-title"><b>' + esc(lesson.topic) + '</b><span>' + index + ' / ' + lesson.frames.length + '</span></div>' +
    '<progress max="' + lesson.frames.length + '" value="' + index + '"></progress>' +
    lessonDiagram(no, index) +
    '<pre><code>' + esc(line ? line[0] : lesson.example[0]) + '</code></pre>' +
    '<div class="lesson-state">' + esc(frame ? frame[1] : '点击「播放」连续观看，或用「下一步」逐步推演。') + '</div>' +
    (line ? '<p>' + esc(line[1]) + '。</p>' : '') +
    (index === lesson.frames.length ? '<strong>输出　' + esc(lesson.example[1]) + '</strong>' : '');
}

function showLessonStep(demo, index) {
  var lesson = HOT_LESSONS[demo.dataset.no];
  var motion = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var before = new Map();
  if (motion) demo.querySelectorAll('[data-motion]').forEach(function (el) {
    before.set(el.dataset.motion, el.getBoundingClientRect());
  });
  demo.querySelector('.lesson-screen').innerHTML = lessonFrame(demo.dataset.no, index);
  if (motion) demo.querySelectorAll('[data-motion]').forEach(function (el) {
    var prev = before.get(el.dataset.motion);
    if (!prev || !el.animate) return;
    var now = el.getBoundingClientRect();
    var dx = prev.left-now.left, dy = prev.top-now.top;
    if (dx || dy) el.animate([{transform:'translate('+dx+'px,'+dy+'px)'},{transform:'none'}],
      {duration:380, easing:'ease-out'});
  });
  demo.querySelector('[data-step="-1"]').disabled = index === 0;
  demo.querySelector('[data-step="1"]').disabled = index === lesson.frames.length;
}

function stepLesson(button) {
  var demo = button.closest('.lesson-demo');
  var play = demo.querySelector('[data-step="play"]');
  var progress = demo.querySelector('progress');
  var action = button.dataset.step;
  var playing = !!demo.playTimer;
  function stop() {
    clearInterval(demo.playTimer);
    demo.playTimer = null;
    play.textContent = '播放';
  }
  stop();
  if (action !== 'play') {
    showLessonStep(demo, action === '0' ? 0 : progress.value + Number(action));
    return;
  }
  if (playing) return;
  var index = progress.value === progress.max ? 0 : progress.value;
  function advance() {
    if (!demo.isConnected || !demo.getClientRects().length || document.hidden) { stop(); return; }
    showLessonStep(demo, ++index);
    if (index === progress.max) stop();
  }
  play.textContent = '暂停';
  demo.playTimer = setInterval(advance, 2200);
  advance();
}

function lessonAnalysisHtml(h, docs) {
  var sections = docs.analysis.split('\n\n');
  var start = sections.indexOf('## 三、动态演示') + 1;
  return renderMarkdown(sections.slice(0, start).join('\n\n')) + lessonDemoHtml(h) +
    renderMarkdown(sections.slice(start + 1).join('\n\n'));
}

function hotPreviewHtml(h, p) {
  var docs = lessonDocs(h);
  var ownTask = p && p.statement && p.statement !== docs.statement;
  var ownAnswer = p && p.analysis && p.analysis !== docs.analysis;
  var own = ownTask || ownAnswer;
  var close = '<button class="btn sm ghost" data-act="hot-doc-cancel">收起</button>';
  return '<div class="hot-preview"><div class="ar-doc-head"><b>题目与解析</b>' +
    '<span class="hint">' + (own ? '优先显示我的内容' : '内置讲解 · Java') + '</span>' +
    '<button class="btn sm blue" data-act="hot-edit" data-seq="' + h.seq + '">编辑</button>' + close + '</div>' +
    '<div class="md">' + renderMarkdown(ownTask ? p.statement : docs.statement) +
    '<details class="study-detail"><summary>展开解析与动态演示</summary>' +
    (ownAnswer ? renderMarkdown(p.analysis) : lessonAnalysisHtml(h, docs)) + '</details></div>' +
    (own ? '<details><summary>查看完整内置讲解</summary><div class="md">' +
      renderMarkdown(docs.statement) + lessonAnalysisHtml(h, docs) + '</div></details>' : '') +
    '<div class="ar-doc-foot">' + close + '</div></div>';
}

export { lessonDocs, hotPreviewHtml, stepLesson };
