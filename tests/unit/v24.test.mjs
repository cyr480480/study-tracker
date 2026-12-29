import test from 'node:test';
import assert from 'node:assert/strict';
import {remoteRead,invalidate} from '../../web/js/core/remote-cache.js';
import {svgLineChart} from '../../web/js/core/charts.js';

test('同账号共用在途请求、按频道失效、过期重读和切换账号隔离',async t=>{
  const dataset={account:'one'};
  globalThis.document={documentElement:{dataset}};
  t.after(()=>{delete globalThis.document;invalidate();});
  let calls=0,now=0;
  t.mock.method(Date,'now',()=>now);
  t.mock.method(globalThis,'fetch',async()=>Response.json({calls:++calls}));
  const read=async()=> (await remoteRead('/api/health?year=2026')).json();
  assert.deepEqual(await Promise.all([read(),read()]),[{calls:1},{calls:1}]);
  invalidate('anki');
  assert.equal((await read()).calls,1);
  invalidate('health');
  assert.equal((await read()).calls,2);
  now=60001;
  assert.equal((await read()).calls,3);
  dataset.account='two';
  assert.equal((await read()).calls,4);
  const old=read();dataset.account='three';
  await assert.rejects(old,/失效/);
});

test('生理趋势缩放纵轴保留缺测，默认仍以零为基线',()=>{
  const data=[{label:'a',value:52},{label:'b',value:null},{label:'c',value:54}];
  const chart=svgLineChart(data,{zeroBaseline:false,clickable:true});
  assert.match(chart,/>51<\/text>/);
  assert.match(chart,/>55<\/text>/);
  assert.doesNotMatch(chart,/data-chart-day="b"/);
  assert.match(svgLineChart(data),/>0<\/text>/);
});
