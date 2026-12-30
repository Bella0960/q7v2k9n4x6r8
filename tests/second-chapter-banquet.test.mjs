import test from 'node:test';
import assert from 'node:assert/strict';
import {banquet,scriptScenes,oldLetter,starterScenes} from '../second-chapter/script.js';
import {QuickTravel,approveCasting} from '../second-chapter/quick-travel.js';
function setup(names=['陆衡','苏棠'],scenes=starterScenes('雪落长安')){
  const calls=[],w={id:'snow',genre:'古代',title:'雪落长安',locations:['hall'],entryLocation:'hall',player:{name:'知微',cover:'小姐'},scenes};
  w.roles=names.map((name,i)=>approveCasting({id:'r'+i,name},w,{actorId:'r'+i,proposal:{name,identity:'宾客',speech:'平静',personality:['守诺'],location:'hall'}}));
  const args={accountId:'a',campaignId:'snow',spec:{title:'家宴',worlds:[w]},profile:{profileRef:'p',tokenLimit:100000},
    isCurrentAccount:a=>a==='a',transport:async({messages})=>{calls.push(messages[1].content);return {usage:8,text:JSON.stringify({dialogue:'知道了。'})}}};
  return {q:new QuickTravel(args),restore:cp=>QuickTravel.restore({...args,checkpoint:cp}),calls};
}
const decide=(q,index)=>q.decide({number:q.view().beat.number,index});
const tell=(q,i)=>q.collect({action:'share',turnId:q.keepsakes()[0].turnId,actorId:'r'+i});
test('four paths, sixteen combinations, three consecutive beats and eight distinct closing passages',()=>{
  const endings=new Set();
  for(const [first,person,second,targets] of [[0,null,2,[6,7]],[1,null,3,[8,9]],[0,0,4,[7,6]],[0,1,5,[9,8]]]){
    for(const middle of [0,1])for(const end of [0,1]){
      const {q,restore}=setup();decide(q,first);if(person!==null)tell(q,person);
      assert.equal(q.view().beat.number,second);decide(q,middle);assert.equal(q.view().beat.number,targets[middle]);decide(q,end);
      assert.equal(q.view().beat,null);assert.equal(q.view().tick,3);assert.equal(q.view().budget.used,0);
      assert.deepEqual(q.history().filter(x=>x.beat).map(x=>x.ordinal),[1,2,3]);
      endings.add(q.history().at(-1).narration);assert.deepEqual(restore(q.checkpoint()).history(),q.history());
    }
  }
  assert.equal(endings.size,8);
});
test('first informed actor determines response and no one else reads it',async()=>{
  const {q,calls,restore}=setup();decide(q,0);tell(q,1);
  assert.match(q.history().at(-1).dialogue,/哥哥/);
  assert.equal(q.perspective({actorId:'r0'}).total,0);
  await q.chat({actorId:'r0',input:'刚才怎么了'});await q.chat({actorId:'r1',input:'刚才怎么了'});
  assert.doesNotMatch(calls[0],/哥哥|东席/);assert.match(calls[1],/哥哥/);
  tell(q,0);assert.equal(q.view().beat.number,5);assert.equal(q.history().at(-1).dialogue,'');
  assert.throws(()=>q.decide({number:4,index:0}));
  const save=q.checkpoint();save.commands[1].reply='伪造';assert.deepEqual(restore(save).history(),q.history());
});
test('branch-local knowledge, late disclosure cannot change an already played scene',()=>{
  const {q}=setup();decide(q,0);q.setMode('director');q.branch();tell(q,0);
  assert.equal(q.view().beat.number,4);q.selectTimeline('root');assert.equal(q.view().beat.number,2);
  decide(q,1);tell(q,0);assert.equal(q.view().beat.number,7);assert.equal(q.history().at(-1).dialogue,'');
});
test('no name guessing or unexpected diversion in legacy stories',()=>{
  for(const [names,scenes] of [[['陌生人'],banquet],[['陆衡','陆衡'],banquet],[['苏棠'],oldLetter]]){
    const {q}=setup(names,scenes);decide(q,0);tell(q,0);assert.equal(q.view().beat.number,2);
  }
  const bad=structuredClone(banquet);bad[1].whenTold[0].next=1;assert.throws(()=>scriptScenes(bad));
});
test('the letter retains the private annotation and link to evidence after restoring',()=>{
  const {q,restore}=setup();decide(q,0);
  q.collect({action:'trace',turnId:q.keepsakes()[0].turnId});tell(q,0);
  const x=q.keepsakes()[0];q.closeThread({clueId:x.clueId,proofId:q.history().at(-1).turnId,answer:'纸条与酒有关'});
  const [item]=restore(q.checkpoint()).keepsakes();assert.equal(item.answer,'纸条与酒有关');assert.equal(item.proofOffset,1);
});
