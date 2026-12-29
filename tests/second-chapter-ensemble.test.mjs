import test from 'node:test';
import assert from 'node:assert/strict';
import {QuickTravel,approveCasting} from '../second-chapter/quick-travel.js';
import {DurableQuickTravel} from '../second-chapter/persistence.js';
const world={id:'one',title:'夜渡',genre:'古代',locations:['bank','boat'],entryLocation:'bank',player:{name:'客',cover:'游人'}};
world.roles=['a','b','c'].map((id,i)=>approveCasting({id,name:id},world,{actorId:id,policy:'sealed',
  approvedMemories:[{text:'封存往事'+id}],proposal:{name:['沈','陆','顾'][i],identity:'船客',personality:['守诺'],speech:'寡言',goals:['暗中查案'+id],location:i===2?'boat':'bank'}}));
function fixture(){
  const calls=[];
  const args={accountId:'user',campaignId:'story',spec:{title:'渡河',worlds:[world,{...world,id:'two',title:'后世'}]},
    profile:{profileRef:'story',tokenLimit:1000000},isCurrentAccount:a=>a==='user',transport:async({messages})=>{
      calls.push(JSON.parse(messages[1].content));return {text:JSON.stringify({dialogue:'河水涨了',memories:[{text:'个人推测',kind:'fact',importance:4}],mode:'director',witnesses:['c']}),usage:12};
    }};
  return {q:new QuickTravel(args),args,calls};
}
test('public exchange reaches present witnesses only, never shares private notes or offscreen goals',async()=>{
  const {q,calls,args}=fixture();
  await q.chat({actorId:'a',input:'私信密语'});
  await q.chat({actorId:'a',input:'渡口开了',visibility:'scene'});
  await q.chat({actorId:'b',input:'他刚才说什么',visibility:'scene'});
  assert.deepEqual(calls[2].recent.map(r=>r.input),['渡口开了']);assert.equal(calls[2].recent[0].speaker,'沈');
  assert.doesNotMatch(JSON.stringify(calls[2]),/个人推测|暗中查案a|私信密语|封存往事/);
  assert.deepEqual(calls[2].present.map(x=>x.id),['a','b']);assert.equal(q.view().mode,'participant');
  q.move('boat');await q.chat({actorId:'c',input:'岸上呢'});assert.deepEqual(calls[3].recent,[]);
  const save=q.checkpoint();save.commands[1].witnesses=['c'];
  assert.deepEqual(QuickTravel.restore({...args,checkpoint:save}).history()[1].witnesses,['a','b']);
});
test('explicit autonomous scene can be heard, no player input or extra billed calls',async()=>{
  const {q,calls}=fixture();await q.autonomous({visibility:'scene'});await q.chat({actorId:'b',input:'回应'});
  assert.equal(calls[1].recent[0].input,null);assert.equal(calls[1].recent[0].speaker,'沈');
  assert.equal(calls.length,2);assert.equal(q.view().budget.used,24);
  await assert.rejects(q.chat({actorId:'a',input:'越权',visibility:'all'}));assert.equal(calls.length,2);
});
test('director authorization, per-actor unsealing and visible chapter events survive replay',async()=>{
  const {q,calls,args}=fixture();const unlock={action:'unseal',actorId:'a'};
  assert.throws(()=>q.direct(unlock));q.setMode('director');q.direct(unlock);assert.throws(()=>q.direct(unlock));
  q.direct({action:'chapter',text:'三声钟响'});q.setMode('participant');
  assert.equal(q.view().budget.used,0);assert.equal(q.history()[0].chapter,2);
  const saved=q.checkpoint(),r=QuickTravel.restore({...args,checkpoint:saved});assert.deepEqual(r.view(),q.view());
  await r.chat({actorId:'a',input:'谁'});await r.chat({actorId:'b',input:'谁'});r.move('boat');await r.chat({actorId:'c',input:'谁'});
  assert.match(JSON.stringify(calls[0]),/封存往事a/);assert.match(JSON.stringify(calls[1]),/三声钟响/);
  assert.doesNotMatch(JSON.stringify(calls[1]),/封存往事/);assert.doesNotMatch(JSON.stringify(calls[2]),/三声钟响/);
  saved.commands.shift();assert.throws(()=>QuickTravel.restore({...args,checkpoint:saved}),/director/);
});
test('fork preserves prior dialogue and independent futures, budget shared across travel and replay',async()=>{
  const {q,args,calls}=fixture();assert.throws(()=>q.branch(),/director/);
  await q.chat({actorId:'a',input:'分岔前'});q.setMode('director');q.branch();const branch=q.view().timelines.at(-1).id;
  q.direct({action:'scene',text:'支线渡船离岸'});await q.chat({actorId:'a',input:'支线独有'});
  assert.match(JSON.stringify(calls.at(-1)),/分岔前/);q.selectTimeline('root');await q.chat({actorId:'a',input:'原线独有'});
  assert.doesNotMatch(JSON.stringify(calls.at(-1)),/支线/);q.travel();assert.equal(q.view().mode,'participant');
  q.selectTimeline(branch);assert.equal(q.history().at(-1).input,'支线独有');assert.equal(q.view().budget.used,36);
  const r=QuickTravel.restore({...args,checkpoint:q.checkpoint()});assert.deepEqual(r.inspect(),q.inspect());assert.equal(calls.length,3);
  assert.throws(()=>r.selectTimeline('missing'));assert.equal(r.view().timelines.length,3);
});
test('durable actor selection, public exchange and director branch persist with no extra requests',async()=>{
  const {args,calls}=fixture();let row;
  const store={read:async()=>structuredClone(row),write:async(a,c,expected,checkpoint,pending=null)=>{
    assert.equal(expected,row?.revision??null);row={accountId:a,campaignId:c,revision:(expected??0)+1,checkpoint:structuredClone(checkpoint),pending};return row;
  }};
  const d=await DurableQuickTravel.create({...args,store});await d.setMode('director');await d.direct({action:'scene',text:'月亮升起'});
  await d.chat({actorId:'b',input:'看月亮',visibility:'scene'});await d.branch();await d.selectTimeline('root');
  const r=await DurableQuickTravel.open({...args,store});assert.deepEqual(r.view(),d.view());assert.equal(r.history()[1].actorId,'b');assert.equal(calls.length,1);
});
