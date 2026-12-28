import test from 'node:test';
import assert from 'node:assert/strict';
import {svgLineChart,svgScatterChart,svgStackedBar,svgDonutChart} from '../../web/js/core/charts.js';
import {healthInsight,qualitySamples} from '../../web/js/core/health-insight.js';
import {quickCapture} from '../../web/js/core/quick-capture.js';
import {generateDayPlan} from '../../web/js/core/plan.js';
import {structuredNote} from '../../web/js/core/structured-note.js';
import {renderMarkdown} from '../../web/js/core/markdown.js';
import {shiftDay} from '../../web/js/core/util.js';

test('V23 SVG 缺失日断线、样本数、MA7、转义和键盘',()=>{
  const line=svgLineChart([1,2,null,3,4,5,6,7,8,9],{ma7:true,title:'<input>'});
  assert.equal(line.match(/<circle/g).length,9);
  assert.match(line,/&lt;input&gt;/);assert.doesNotMatch(line,/NaN|Infinity|<input>/);
  assert.equal(line.match(/<path fill="none"/g).length,3);
  assert.match(svgScatterChart([{x:1,y:null}]),/当前 0/);
  assert.match(svgScatterChart(Array(5).fill({x:2,y:3}),{trend:true}),/n = 5/);
  assert.match(svgStackedBar(['一'],[{name:'二',values:[3]}]),/tabindex="0"/);
  assert.match(svgDonutChart([{name:'三',value:2}]),/100%/);
});
test('V23 四天基线、质量分析、仅当天轻量模式',()=>{
  const day='2026-01-06',rows=Array.from({length:5},(_,i)=>({day:shiftDay(day,-i),sleep:i?28800:18000,hrv:i?55:30,balance:'LOW'}));
  assert.deepEqual(healthInsight(rows.slice(0,4),day),[]);assert.equal(healthInsight(rows,day).length,2);
  const state={settings:{},tasks:[],days:{},courses:[],algo:{problems:[{id:'p',training:[{date:day,result:'独立完成'}]}]},mistakes:[{id:'m',title:'m',wrongCount:1,fsrs:{history:[{at:day+'T01:00:00Z',ratingKey:'again'}]}}]};
  const q=qualitySamples(rows,state);assert.equal(q[0].points[0].y,0);assert.equal(q[1].points[0].y,100);
  const plan=generateDayPlan(state,{lightDate:day,specialDays:{[day]:65}},day);
  assert.equal(plan.available,65);assert.equal(plan.tasks[0].type,'review');assert.ok(plan.used<=65);
});
test('V23 命令边界和 Markdown、YAML、JSON 拆填',()=>{
  assert.equal(quickCapture('+ 题 @408').subject,'408');assert.equal(quickCapture('t flow 算法').flow,true);
  assert.equal(quickCapture('log 1441'),null);assert.deepEqual(quickCapture('m 复习 #高数').tags,['高数']);
  assert.equal(structuredNote('---\ntags: ["图"]\n---\n## 题目\n求解\n## 解析\n递推').analysis,'递推');
  assert.equal(structuredNote('{"正确答案":"A"}').answer,'A');
  const html=renderMarkdown(':::details <img>\n*斜体* ~~删除~~\n- [x] 进度\n:::');
  assert.match(html,/<details>/);assert.match(html,/<em>/);assert.match(html,/<del>/);assert.match(html,/disabled checked/);assert.doesNotMatch(html,/<img>/);
});
