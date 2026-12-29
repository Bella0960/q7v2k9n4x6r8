import test from 'node:test';
import assert from 'node:assert/strict';
import {draftWorld} from '../second-chapter/studio-controller.js';
import {QuickTravel,approveCasting} from '../second-chapter/quick-travel.js';
import {DurableQuickTravel} from '../second-chapter/persistence.js';
const sheet={title:'临江',genre:'古代',scene:'府门',opening:'暮色将至',playerName:'沈宁',cover:'小姐',
 standing:'贵宾',family:'姑母沈夫人\n表姐',unit:'两',funds:'15',items:'家宴请帖\n玉佩\n玉佩',
 outcome:'你进入宴厅',needStanding:'贵宾',needFamily:'姑母沈夫人',needItem:'家宴请帖',price:'10'};
function world(data,n){
 const w=draftWorld(data,n);
 const cast=approveCasting({id:'r',name:'顾'},w,{actorId:'actor',proposal:{name:'顾',identity:'客人',location:'scene',personality:['谨慎'],speech:'简短',goals:['调查']}});
 return {...w,roles:[cast]};
}
function setup(change={}){
 const calls=[],args={accountId:'user',campaignId:'story',profile:{profileRef:'story'},isCurrentAccount:a=>a==='user',
 spec:{title:'入宴',worlds:[world({...sheet,...change},1),world({...sheet,standing:'平民',family:'',items:'',funds:'3'},2)]},
 transport:async r=>{calls.push(JSON.parse(r.messages[1].content));return {text:'{"dialogue":"请","funds":999,"route":"price"}',usage:1}}};
 return {args,calls,q:new QuickTravel(args)};
}
test('four alternate paths each commit once, with exact resource cost and zero model calls',()=>{
 for(const path of ['standing','family','item','price']){
  const {q,calls}=setup();q.chooseRoute(path);const v=q.view();
  assert.equal(v.player.origins.funds,path==='price'?5:15);
  assert.deepEqual(v.player.origins.items,path==='item'?['玉佩','玉佩']:['家宴请帖','玉佩','玉佩']);
  assert.equal(v.tick,1);assert.equal(v.opportunity.done,true);assert.equal(q.history()[0].narration,sheet.outcome);
  assert.throws(()=>q.chooseRoute('standing'));assert.equal(q.view().tick,1);assert.equal(calls.length,0);
 }
});
test('ineligible routes and invalid replay do not debit or advance',()=>{
 const {q,args}=setup({standing:'平民',family:'',items:'',funds:'9'});const old=q.checkpoint();
 for(const path of ['standing','family','item','price','invented'])assert.throws(()=>q.chooseRoute(path));
 assert.deepEqual(q.checkpoint(),old);
 old.next=2;old.commands=[{type:'route',seq:1,route:'price'}];assert.throws(()=>QuickTravel.restore({...args,checkpoint:old}));
});
test('standing and kin are public, private possessions and unopened outcome excluded from model',async()=>{
 const {q,calls}=setup();await q.chat({actorId:'actor',input:'你好'});
 assert.equal(calls[0].player.standing,'贵宾');assert.deepEqual(calls[0].player.family,['姑母沈夫人','表姐']);
 assert.doesNotMatch(JSON.stringify(calls[0]),/玉佩|家宴请帖|funds|你进入宴厅/);
 assert.equal(q.view().player.origins.funds,15);assert.equal(q.view().opportunity.done,false);
 q.chooseRoute('item');await q.autonomous();assert.match(JSON.stringify(calls[1]),/你进入宴厅/);assert.doesNotMatch(JSON.stringify(calls[1]),/玉佩|家宴请帖|funds/);
});
test('branch, travel and replay keep separate balances and choices',()=>{
 const {q,args}=setup();q.setMode('director');q.branch();const branch=q.view().timelines.at(-1).id;
 q.chooseRoute('price');q.selectTimeline('root');assert.equal(q.view().player.origins.funds,15);q.chooseRoute('item');q.travel();
 assert.equal(q.view().player.origins.funds,3);assert.ok(q.view().opportunity.routes.every(x=>!x.available));
 const r=QuickTravel.restore({...args,checkpoint:q.checkpoint()});r.selectTimeline(branch);assert.equal(r.view().player.origins.funds,5);
 assert.ok(r.view().player.origins.items.includes('家宴请帖'));r.selectTimeline('root');assert.ok(!r.view().player.origins.items.includes('家宴请帖'));
});
test('reject invalid money, incomplete conditions and excessive inventories',()=>{
 for(const change of [{funds:'-9'},{funds:'1.3'},{price:'1e3'},{outcome:''},{items:'玉佩\n'.repeat(31)}])assert.throws(()=>setup(change));
});
test('durable reload retains cost, rejects duplicate and never touches independent API',async()=>{
 const {args,calls}=setup();let row;
 const store={read:async()=>structuredClone(row),write:async(a,c,e,checkpoint,pending=null)=>{
 assert.equal(row?.revision??null,e);row={accountId:a,campaignId:c,revision:(e??0)+1,checkpoint:structuredClone(checkpoint),pending};return row}};
 const d=await DurableQuickTravel.create({...args,store});await d.chooseRoute('price');
 const restored=await DurableQuickTravel.open({...args,store});await assert.rejects(restored.chooseRoute('price'));
 assert.equal(restored.view().player.origins.funds,5);assert.equal(calls.length,0);
});
