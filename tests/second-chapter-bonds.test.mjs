import test from 'node:test';
import assert from 'node:assert/strict';
import {QuickTravel} from '../second-chapter/quick-travel.js';
import {StudioController,draftWorld} from '../second-chapter/studio-controller.js';
const family='姑母沈夫人';
function setup(stance='neutral'){
  let reads=0;
  const roles={accountId:'acct',isCurrentAccount:a=>a==='acct',get:id=>{reads++;return {id,name:'陆衡'}}};
  const app=new StudioController({roles,store:{}});
  const w=draftWorld({title:'旧城',genre:'古代',scene:'宅门',opening:'重逢',playerName:'阿宁',cover:'小姐',family,needFamily:family,outcome:'进了宴厅'},1);
  const proposal={name:'沈夫人',identity:'当家主母',personality:['谨慎'],speech:'简短',goals:['保全家人'],location:'scene'};
  const aunt=app.approve({world:w,actorId:'a',original:true,proposal,bond:{relation:'姑母',stance,motive:'保住嫁妆',secret:'密信藏在药箱',sponsor:family}});
  assert.equal(reads,0);
  const rival=app.approve({world:w,actorId:'b',roleId:'real',proposal:{...proposal,name:'陆衡',identity:'世子'},bond:{relation:'对手',secret:'藏有玉印',stance:'hostile'}});
  assert.equal(reads,1);
  const calls=[],responses=[];
  const args={accountId:'acct',campaignId:'story',isCurrentAccount:roles.isCurrentAccount,profile:{profileRef:'api'},
    spec:{title:'两世',worlds:[{...w,roles:[aunt,rival]},{...w,id:'future',roles:[rival]}]},
    transport:async r=>{calls.push(JSON.parse(r.messages[1].content));return {text:JSON.stringify({dialogue:'听到了',...responses.shift()}),usage:5}}};
  return {q:new QuickTravel(args),args,calls,responses};
}
const route=q=>q.view().opportunity.routes[0];
const ask=(q,actorId='a')=>q.chat({actorId,input:'可否为我引荐？',visibility:'scene'});
test('local original and existing role coexist, each receives only own private motivation and secret',async()=>{
 const {q,calls}=setup();assert.equal(q.view().roles[1].sourceId,'real');assert.equal(q.view().roles[0].relation,'姑母');
 assert.doesNotMatch(JSON.stringify(q.view()),/药箱|玉印/);
 await ask(q);await ask(q,'b');assert.match(JSON.stringify(calls[0]),/密信藏在药箱/);assert.doesNotMatch(JSON.stringify(calls[0]),/藏有玉印/);
 assert.doesNotMatch(JSON.stringify(calls[1]),/药箱|嫁妆/);assert.equal(calls[1].ownBond.stance,'hostile');
 q.setMode('director');assert.equal(q.view().roles[0].bond.secret,'密信藏在药箱');q.setMode('participant');
 assert.doesNotMatch(JSON.stringify(q.view()),/药箱/);
});
test('other actors, autonomous output and unstructured agreement cannot grant access',async()=>{
 const {q,responses}=setup('support');responses.push({introduction:'accept'},{introduction:'accept'},{dialogue:'好啊'});
 await q.autonomous();await ask(q,'b');await ask(q);assert.equal(route(q).available,false);assert.throws(()=>q.chooseRoute('family'));
});
test('hostile sponsor cannot bypass trust threshold with approval alone',async()=>{
 const {q,responses}=setup('hostile');responses.push({introduction:'accept',relationshipDelta:2},{relationshipDelta:1,introduction:'accept'});
 await ask(q);assert.equal(route(q).available,false);assert.match(route(q).reason,/信任/);
 await ask(q);assert.equal(route(q).available,true);q.chooseRoute('family');assert.equal(q.view().opportunity.done,true);
});
test('independent decisions and earned trust replay in each timeline and do not cross worlds',async()=>{
 const {q,args,responses,calls}=setup();q.setMode('director');q.branch();const alt=q.view().timelines.at(-1).id;
 responses.push({introduction:'accept',relationshipDelta:1},{introduction:'decline',relationshipDelta:-1});
 await ask(q);assert.equal(route(q).available,true);q.selectTimeline('root');await ask(q);assert.match(route(q).reason,/拒绝/);
 const r=QuickTravel.restore({...args,checkpoint:q.checkpoint()});assert.equal(calls.length,2);assert.equal(route(r).available,false);
 r.selectTimeline(alt);r.chooseRoute('family');r.travel();assert.equal(r.view().roles.length,1);assert.equal(r.view().relationships.length,0);
 await ask(r,'b');assert.doesNotMatch(JSON.stringify(calls.at(-1)),/药箱|嫁妆|听到了/);
});
test('refusal withdraws earlier approval and an invalid saved route cannot replay',async()=>{
 const {q,args,responses}=setup('support');responses.push({introduction:'accept'},{introduction:'decline'});
 await ask(q);assert.equal(route(q).available,true);await ask(q);assert.equal(route(q).available,false);
 const save=q.checkpoint();save.commands.push({type:'route',seq:save.next++,route:'family'});
 assert.throws(()=>QuickTravel.restore({...args,checkpoint:save}),/拒绝/);
});
test('invalid and duplicate sponsor definitions rejected before use',()=>{
 for(const patch of [{sponsor:'错人'},{stance:'admin'},{secret:'长'.repeat(1001)},{sponsor:family}]){
  const {args}=setup();Object.assign(args.spec.worlds[0].roles[1].bond,patch);assert.throws(()=>new QuickTravel(args));
 }
});
