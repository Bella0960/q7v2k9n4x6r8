import test from 'node:test';
import assert from 'node:assert/strict';
import {QuickTravel,approveCasting} from '../second-chapter/quick-travel.js';
import {DurableQuickTravel} from '../second-chapter/persistence.js';
const world={id:'one',title:'夜渡',genre:'古代',locations:['bank','boat'],entryLocation:'bank',player:{name:'客',cover:'游人'}};
world.roles=['a','b','c'].map((id,i)=>approveCasting({id,name:id},world,{actorId:id,policy:'sealed',
  approvedMemories:[{text:'封存往事'+id}],proposal:{name:['沈','陆','顾'][i],identity:'船客',personality:['守诺'],speech:'寡言',goals:['暗中查案'+id],location:i===2?'boat':'bank'}}));
import {oldLetter,scriptScenes} from '../second-chapter/script.js';
function fixture(scenes=oldLetter){
  const calls=[];
  const args={accountId:'user',campaignId:'story',spec:{title:'渡河',worlds:[{...world,scenes,rules:['开篇：渡口见面'],originalEnding:'无人知晓'},{...world,id:'two'}]},
    profile:{profileRef:'story',tokenLimit:1000000},isCurrentAccount:a=>a==='user',transport:async({messages})=>{
      const data=JSON.parse(messages[1].content);calls.push(data);
      return {text:JSON.stringify(data.context?{dialogue:'渡口见',thought:'只属于'+data.context.core.role.id}:{narration:'水声渐远。'}),usage:10};
    }};
  return {q:new QuickTravel(args),args,calls};
}
test('choose privately or aloud on different timelines; never expose unused endings',async()=>{
  const {q,calls,args}=fixture();assert.equal(q.view().opening,'渡口见面');
  assert.equal(q.view().beat.choices[0].result,undefined);
  const first=q.view().timelines[0].id;q.setMode('director');q.branch();
  q.decide({number:1,index:0});assert.equal(q.view().beat.number,2);
  assert.throws(()=>q.decide({number:1,index:1}));
  await q.chat({actorId:'a',input:'问路'});assert.doesNotMatch(JSON.stringify(calls[0]),/东席|鞋印|无人知晓/);
  q.selectTimeline(first);q.decide({number:1,index:1});assert.equal(q.view().beat.number,3);
  await q.chat({actorId:'b',input:'发生什么了'});assert.match(JSON.stringify(calls[1]),/东席/);
  assert.doesNotMatch(JSON.stringify(calls[1]),/鞋印|酒样|无人知晓/);
  q.decide({number:3,index:0});assert.equal(q.view().beat,null);
  const r=QuickTravel.restore({...args,checkpoint:q.checkpoint()});assert.deepEqual(r.history(),q.history());
  r.travel();assert.equal(r.view().beat,null);assert.equal(r.history().length,0);
});
test('invalid graph, stale commands and early reveals fail',()=>{
  const rows=structuredClone(oldLetter);rows[0].choices[0].next=1;assert.throws(()=>scriptScenes(rows));
  rows[0].choices[0].next=2;rows[0].at=2;const {q}=fixture(rows);
  assert.equal(q.view().beat.prompt,undefined);assert.throws(()=>q.decide({number:1,index:1}));
  assert.equal(q.view().tick,0);
});
test('draft is public-context only; insert has no tick or fee, selective knowledge persists',async()=>{
  const {q,args,calls}=fixture();q.aside({text:'私下心事'});q.aside({text:'岸上灯亮',scope:'scene'});
  q.aside({text:'只有沈看见的小舟',scope:'actor',actorId:'a'});
  assert.equal(q.view().tick,0);assert.equal(q.view().budget.used,0);
  assert.throws(()=>q.aside({text:'船上',scope:'actor',actorId:'c'}));
  await q.chat({actorId:'a',input:'悄悄话'});assert.match(JSON.stringify(calls[0]),/小舟/);
  const draft=await q.narrate({style:'sound'});assert.equal(draft,'水声渐远。');
  assert.match(JSON.stringify(calls[1]),/岸上灯亮/);
  assert.doesNotMatch(JSON.stringify(calls[1]),/小舟|心事|悄悄话|只属于|陆衡|无人知晓/);
  assert.equal(q.view().tick,1);assert.equal(q.history().length,4);
  await q.chat({actorId:'b',input:'灯'});assert.doesNotMatch(JSON.stringify(calls[2]),/小舟|心事|悄悄话/);
  const r=QuickTravel.restore({...args,checkpoint:q.checkpoint()});
  assert.deepEqual(r.history(),q.history());assert.equal(r.view().budget.used,30);
  assert.equal(r.perspective({actorId:'b'}).total,2);assert.throws(()=>r.perspective({actorId:'c'}));
});
test('relay uses heard dialogue, no fabricated player turn, other minds or private talk',async()=>{
  const {q,args,calls}=fixture();await q.chat({actorId:'a',input:'大家听',visibility:'scene'});
  await q.chat({actorId:'a',input:'不能说'});assert.throws(()=>q.relay({actorId:'a'}));
  const reply=await q.relay({actorId:'b'});assert.equal(reply.input,'');assert.equal(reply.relay,'q1');
  assert.equal(calls[2].input,null);assert.deepEqual(calls[2].replyTo,{name:'沈',dialogue:'渡口见'});
  assert.doesNotMatch(JSON.stringify(calls[2]),/只属于a|不能说/);
  assert.equal(q.perspective({actorId:'b'}).rows[1].thought,'');
  const save=q.checkpoint();assert.deepEqual(QuickTravel.restore({...args,checkpoint:save}).history(),q.history());
  save.commands.at(-1).input='q2';assert.throws(()=>QuickTravel.restore({...args,checkpoint:save}));
});
test('draft failure charges once without mutating scene',async()=>{
  const {args}=fixture();
  const q=new QuickTravel({...args,transport:async()=>({text:'{}',usage:4})});
  await assert.rejects(q.narrate({style:'setting'}));assert.equal(q.view().budget.used,4);assert.equal(q.view().historyCount,0);
});
test('durable draft reserves first, accepted insert and choice reload locally',async()=>{
  const {args}=fixture();let row;
  const store={read:async()=>structuredClone(row),write:async(a,c,expected,checkpoint,pending=null)=>{
    assert.equal(expected,row?.revision??null);
    return row={accountId:a,campaignId:c,revision:(expected??0)+1,checkpoint,pending};
  }};
  const d=await DurableQuickTravel.create({...args,store,transport:async a=>{assert.equal(row.pending.requestId,a.requestId);return args.transport(a)}});
  const text=await d.narrate({style:'pause'});await d.aside({text,scope:'scene'});await d.decide({number:1,index:0});
  const r=await DurableQuickTravel.open({...args,store});assert.equal(r.view().tick,1);
  assert.equal(r.view().beat.number,2);assert.equal(r.perspective({actorId:'a'}).total,1);
});
test('per-turn inner portrait survives restore but never grants location or grants another witness their feelings',async()=>{
  const {args}=fixture(),calls=[];
  const q=new QuickTravel({...args,transport:async({messages})=>{
    calls.push(messages[1].content);return {text:JSON.stringify({dialogue:'我来了',thought:'怎么又是她',place:'虚构地点',atmosphere:'暗潮',mood:'怅然'}),usage:3}
  }});
  await q.chat({actorId:'a',input:'有人吗',visibility:'scene'});
  const r=QuickTravel.restore({...args,checkpoint:q.checkpoint()});
  assert.equal(r.history()[0].mood,'怅然');assert.equal(r.view().location,'bank');
  await q.relay({actorId:'b'});assert.doesNotMatch(calls[1],/怅然|虚构地点|怎么又是她|暗潮/);
});
