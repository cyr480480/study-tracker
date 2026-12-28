import test from 'node:test';
import assert from 'node:assert/strict';
import {buildSearchIndex,searchIndex} from '../../web/js/core/search/index.js';
test('V23 千条搜索、拼音、组合筛选与排序',()=>{
  const rows=Array.from({length:1000},(_,i)=>({title:'第'+i+'题',body:'二叉树',type:'题库'}));
  rows.push({title:'二叉树',tags:['动态规划'],subject:'408',type:'错题中心',status:'到期'});
  const index=buildSearchIndex(rows);
  for(const query of ['ecs','dtgh','type:错题 tag:动态规划 subject:408 status:到期'])assert.equal(searchIndex(index,query).total,1);
  assert.equal(searchIndex(index,'二叉树').groups[0].items[0].title,'二叉树');
});
