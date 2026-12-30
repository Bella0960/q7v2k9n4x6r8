import test from 'node:test';
import assert from 'node:assert/strict';
import {QuickTravel,approveCasting} from '../second-chapter/quick-travel.js';
import {DurableQuickTravel} from '../second-chapter/persistence.js';
import {oldLetter} from '../second-chapter/script.js';
function fixture(){
  const calls=[];
  const world={id:'one',title:'家宴',genre:'古代',locations:['hall','bank'],entryLocation:'hall',player:{name:'沈',cover:'访客'},scenes:oldLetter};
  world.roles=['a','b','c'].map((id,i)=>approveCasting({id,name:id},world,{actorId:id,
    proposal:{name:['陆衡','苏棠','船夫'][i],identity:'客人',personality:['守诺'],speech:'沉静',location:i===2?'bank':'hall'}}));
  const args={accountId:'me',campaignId:'test',spec:{title:'雪',worlds:[world,{...world,id:'two'}]},profile:{profileRef:'test',tokenLimit:500000},
    isCurrentAccount:a=>a==='me',transport:async({messages})=>{
      calls.push(JSON.parse(messages[1].content));
      return {text:JSON.stringify({narration:'帘外起风了',dialogue:'你听见了吗？',thought:'隐藏心事',memories:[{kind:'clue',text:'风向变了',importance:4}]}),usage:6};
    }};
  return {q:new QuickTravel(args),args,calls};
}
test('personal item revealed only to chosen present actor; no spoiler or narrator leak',async()=>{
  const {q,args,calls}=fixture();q.decide({number:1,index:0});
  const [item]=q.keepsakes();assert.deepEqual(item.known,[]);assert.doesNotMatch(JSON.stringify(item),/碎瓷声/);
  const tell={turnId:item.turnId,action:'share',actorId:'a'};
  assert.throws(()=>q.collect({...tell,actorId:'c'}));q.collect(tell);assert.throws(()=>q.collect(tell));
  assert.equal(q.view().tick,1);assert.equal(q.view().budget.used,0);
  assert.deepEqual(q.keepsakes()[0].known,['a']);assert.equal(q.perspective({actorId:'a',query:'东席'}).total,1);
  assert.equal(q.perspective({actorId:'b',query:'东席'}).total,0);
  await q.chat({actorId:'a',input:'那封信'});await q.chat({actorId:'b',input:'那封信'});await q.narrate({style:'sound'});
  assert.match(JSON.stringify(calls[0]),/东席/);assert.doesNotMatch(JSON.stringify(calls.slice(1)),/东席/);
  const save=q.checkpoint();save.commands[1].text='伪造';save.commands[1].witnesses=['c'];
  const r=QuickTravel.restore({...args,checkpoint:save});assert.deepEqual(r.keepsakes(),q.keepsakes());assert.deepEqual(r.history(),q.history());
});
test('tracking a prop after the fact, linking later evidence, private notes and branch isolation',()=>{
  const {q,args}=fixture();q.decide({number:1,index:1});const turnId=q.keepsakes()[0].turnId;
  assert.throws(()=>q.collect({turnId,action:'share',actorId:'a'}));
  q.decide({number:3,index:0});q.collect({turnId,action:'trace'});assert.throws(()=>q.collect({turnId,action:'trace'}));
  const [m]=q.memories({filter:'open'});assert.equal(m.offset,0);assert.equal(q.passages({after:m.origin}).length,1);
  q.setMode('director');q.branch();
  const close={clueId:m.id,proofId:q.passages({query:'封存酒壶'})[0].turnId,answer:'酒壶是关键'};
  assert.throws(()=>q.closeThread({...close,proofId:turnId}));q.closeThread(close);assert.throws(()=>q.closeThread(close));
  assert.equal(q.view().tick,2);assert.equal(q.memories({filter:'closed',query:'关键'})[0].proofOffset,1);
  const r=QuickTravel.restore({...args,checkpoint:q.checkpoint()});assert.deepEqual(r.memories(),q.memories());
  r.selectTimeline('root');assert.equal(r.memories({filter:'closed'}).length,0);assert.equal(r.memories({filter:'open'}).length,1);
  r.travel();assert.deepEqual(r.keepsakes(),[]);assert.throws(()=>r.closeThread(close));assert.throws(()=>r.collect({turnId,action:'trace'}));
});
test('model clues use their originating turn and answers remain private even for the speaker',async()=>{
  const {q,calls}=fixture();await q.chat({actorId:'a',input:'船呢',visibility:'scene'});
  assert.equal(q.perspective({actorId:'b',query:'隐藏心事'}).total,0);
  assert.equal(q.perspective({actorId:'a',query:'隐藏心事'}).rows[0].offset,0);
  const [m]=q.memories({filter:'open'});assert.equal(m.origin,'q1');assert.equal(m.offset,0);
  q.aside({text:'私有证据'});q.closeThread({clueId:m.id,proofId:'aside-2',answer:'幕后真相'});
  await q.chat({actorId:'a',input:'再说说'});assert.doesNotMatch(JSON.stringify(calls[1]),/私有证据|幕后真相/);
});
test('long history search and manual clue enforce order and replay',()=>{
  const {q,args}=fixture();q.aside({text:'旧事'});q.remember({actorId:'player',kind:'clue',text:'玉佩'});
  for(let i=0;i<35;i++)q.aside({text:'第'+i+'天'});
  assert.equal(q.passages({offset:30,limit:1})[0].offset,5);assert.equal(q.passages({query:'第12天'})[0].offset,13);
  const clueId=q.memories()[0].id;assert.throws(()=>q.closeThread({clueId,proofId:'aside-1',answer:'过早'}));
  q.closeThread({clueId,proofId:'aside-15',answer:'第十二天找回'});const cp=q.checkpoint();
  cp.commands.at(-1).proofId='aside-1';assert.throws(()=>QuickTravel.restore({...args,checkpoint:cp}));
});
test('reopen durable copy with scoped disclosure and resolved clue',async()=>{
  let row;const {args}=fixture();
  const store={read:async()=>structuredClone(row),write:async(a,c,expected,checkpoint,pending=null)=>{
    assert.equal(expected,row?.revision??null);return row={accountId:a,campaignId:c,revision:(expected??0)+1,checkpoint,pending};
  }};
  const d=await DurableQuickTravel.create({...args,store});await d.decide({number:1,index:0});
  const [{turnId}]=d.keepsakes();await d.collect({turnId,action:'trace'});await d.collect({turnId,action:'share',actorId:'a'});
  await d.closeThread({clueId:d.keepsakes()[0].clueId,proofId:d.passages()[0].turnId,answer:'他得知了真相'});
  const r=await DurableQuickTravel.open({...args,store});assert.equal(r.memories({filter:'closed'})[0].proofOffset,1);
  assert.deepEqual(r.keepsakes(),d.keepsakes());assert.equal(r.view().budget.used,0);
});
