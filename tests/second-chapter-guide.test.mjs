import test from 'node:test';
import assert from 'node:assert/strict';
import {firstStory,describeLines} from '../second-chapter/guide.js';
import {StudioController} from '../second-chapter/studio-controller.js';
import {QuickTravel} from '../second-chapter/quick-travel.js';
function setup(){
  const roles={accountId:'a',isCurrentAccount:id=>id==='a'};
  const spec=firstStory(new StudioController({roles}));
  return new QuickTravel({...roles,campaignId:'book',spec,profile:{profileRef:'p',tokenLimit:100000},
    transport:async({messages})=>({usage:5,text:JSON.stringify({dialogue:messages[1].content.includes('私下试探')?'不要外传':'廊下起风了'})})});
}
test('preset opens with two local actors, letter and no charged turns',()=>{
  const q=setup(),line=describeLines(q.atlas().lines)[0];
  assert.equal(line.player.name,'沈知微');
  assert.equal(line.origin,'故事起点');
  assert.equal(line.place,'第 1 章 · 开篇');
  assert.deepEqual(line.cast.map(x=>[x.name,x.present,x.publicLine]),[['陆衡',true,''],['苏棠',true,'']]);
  q.decide({number:q.view().beat.number,index:0});
  q.collect({action:'share',turnId:q.keepsakes()[0].turnId,actorId:'actor-2'});
  assert.equal(q.view().beat.number,5);
});
test('directory keeps last public speech separate from private dialogue and other actors',async()=>{
  const q=setup();
  await q.chat({actorId:'actor',input:'冷吗',visibility:'scene'});
  await q.chat({actorId:'actor',input:'私下试探',visibility:'private'});
  assert.match(JSON.stringify(q.history()),/不要外传/);
  assert.deepEqual(q.atlas().lines[0].cast.map(x=>x.publicLine),['廊下起风了','']);
  assert.doesNotMatch(JSON.stringify(q.atlas()),/不要外传|私下试探/);
});
test('branch labels refer to stable creation order even when current branch is shown first',()=>{
  const rows=describeLines([{id:'a',worldNumber:1},{id:'b',worldNumber:1,parent:'a'},{id:'c',worldNumber:2,parent:'b',active:true}]);
  assert.deepEqual(rows.map(x=>x.origin),['故事起点','分自第 1 条','接续第 2 条']);
});
