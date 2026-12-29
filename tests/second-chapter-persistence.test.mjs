import test from 'node:test';
import assert from 'node:assert/strict';
import { QuickTravel, approveCasting } from '../second-chapter/quick-travel.js';
import { DurableQuickTravel } from '../second-chapter/persistence.js';
import { createMAORoleAdapter } from '../second-chapter/mao-role-adapter.js';
const actor={id:'original',name:'顾言',persona:'守诺',tone:'沉静',secret:'hidden'};
const world=(wid,identity)=>({id:wid,title:wid,genre:'古代',locations:['court','street'],entryLocation:'court',rules:[],roles:[approveCasting(actor,{locations:['court','street']},{actorId:'actor',proposal:{name:'顾言',personality:['守诺'],values:[],speech:'冷静',identity,nativeHistory:[],goals:[],location:'court'}})],objectives:[{id:'quest',text:'救人',publicHint:'救援'}],player:{name:'玩家',cover:'外来者'}});
const spec={title:'快穿',worlds:[world('one','世子'),world('two','将军')]};
const profile={profileRef:'story',contextChars:15000,maxOutputTokens:1000,tokenLimit:100000};
const reply=()=>({text:JSON.stringify({dialogue:'初见',narration:'望向来客',relationshipDelta:2,memories:[{kind:'promise',text:'关键承诺',importance:5,tags:['约定']}],suggestedObjectiveIds:['task1']}),usage:25});
const copy=x=>JSON.parse(JSON.stringify(x));
const base={accountId:'account',campaignId:'campaign',spec,profile,transport:async()=>reply(),isCurrentAccount:a=>a==='account'};
class Store{
  records=new Map();failAt=null;writes=0;
  async read(a,c){return copy(this.records.get(a+':'+c)??null)}
  async write(a,c,expected,checkpoint,pending=null){
    this.writes++;if(this.failAt===this.writes)throw Error('disk full');
    const k=a+':'+c,old=this.records.get(k);
    if((old?.revision??null)!==expected)throw Error('save conflict');
    const r={accountId:a,campaignId:c,revision:(expected??0)+1,checkpoint:copy(checkpoint),pending:copy(pending)};
    this.records.set(k,r);return copy(r)
  }
}
test('checkpoint replay restores world, actions, relationships, budget, prior timeline and resume',async()=>{
  const q=new QuickTravel(base);await q.chat({actorId:'actor',input:'认识你'});q.move('street');q.move('court');q.confirmObjective('quest');q.travel();await q.chat({actorId:'actor',input:'新世界'});
  const saved=q.checkpoint(),r=QuickTravel.restore({...base,checkpoint:saved});
  assert.deepEqual(r.inspect(),q.inspect());assert.deepEqual(r.view(),q.view());assert.deepEqual(r.checkpoint(),saved);
  await r.chat({actorId:'actor',input:'再聊'});assert.equal(r.history().length,2);assert.equal(r.view().budget.used,75);assert.ok(!JSON.stringify(saved).includes('hidden'));
});
test('restore rejects unknown version, account scope, sequence, unbilled turns and arbitrary command',async()=>{
  const q=new QuickTravel(base);await q.chat({actorId:'actor',input:'你好'});const saved=q.checkpoint();
  for(const mutate of [s=>s.version=2,s=>s.accountId='other',s=>s.campaignId='other',s=>s.commands[0].seq=0,s=>s.budget.closed=[],s=>s.commands[0].type='admin']){
    const c=copy(saved);mutate(c);assert.throws(()=>QuickTravel.restore({...base,checkpoint:c}))
  }
});
test('replay reconstructs audience and ignores arbitrary saved model effects',async()=>{
  const q=new QuickTravel(base);await q.chat({actorId:'actor',input:'你好'});const c=q.checkpoint();
  c.commands[0].result.memories[0].audience=['other'];c.commands[0].result.effects=[{type:'player-move',location:'street'}];
  const r=QuickTravel.restore({...base,checkpoint:c});assert.deepEqual(r.inspect().engine.timelines[0].state.events[0].audience,['actor','player']);assert.equal(r.inspect().engine.timelines[0].state.location,'court');
});
test('durable runtime writes before paid request and reloads history',async()=>{
  const store=new Store();let observed=false;
  const args={...base,store,transport:async()=>{const row=await store.read('account','campaign');observed=!!row.pending&&row.checkpoint.budget.pending.length===1;return reply()}};
  const d=await DurableQuickTravel.create(args);await d.chat({actorId:'actor',input:'你好'});assert.equal(observed,true);
  const reopened=await DurableQuickTravel.open(args);assert.equal(reopened.history().length,1);assert.equal(reopened.view().budget.used,25);
});
test('stale competing window cannot call paid API',async()=>{
  const store=new Store();let calls=0;const args={...base,store,transport:async()=>{calls++;return reply()}};
  const a=await DurableQuickTravel.create(args),b=await DurableQuickTravel.open(args);
  await a.chat({actorId:'actor',input:'first'});await assert.rejects(b.chat({actorId:'actor',input:'second'}),/conflict/);assert.equal(calls,1);assert.throws(()=>b.view(),/uncertain/);
});
test('reservation write failure prevents API and keeps original save',async()=>{
  const store=new Store();let calls=0;const args={...base,store,transport:async()=>{calls++;return reply()}};
  const d=await DurableQuickTravel.create(args);store.failAt=2;
  await assert.rejects(d.chat({actorId:'actor',input:'你好'}),/disk full/);assert.equal(calls,0);
  const r=await DurableQuickTravel.open(args);assert.equal(r.history().length,0);assert.equal(r.view().budget.used,0);
});
test('failed final save never reports success; crash recovery charges reservation once without replay',async()=>{
  const store=new Store();let clock=1000,calls=0;const args={...base,store,clock:()=>clock,transport:async()=>{calls++;return reply()}};
  const d=await DurableQuickTravel.create(args);store.failAt=3;
  await assert.rejects(d.chat({actorId:'actor',input:'你好'}),/disk full/);
  assert.throws(()=>d.view(),/uncertain/);await assert.rejects(DurableQuickTravel.open(args),/pending/);
  const row=await store.read('account','campaign'),reserved=row.checkpoint.budget.pending[0][1];
  clock+=300001;const r=await DurableQuickTravel.open(args);assert.equal(r.history().length,0);assert.equal(r.view().budget.used,reserved);assert.equal(calls,1);
  const r2=await DurableQuickTravel.open(args);assert.equal(r2.view().budget.used,reserved);assert.equal(calls,1);
});
test('model error saves conservative budget and permits retry',async()=>{
  const store=new Store();let calls=0;const args={...base,store,transport:async()=>{if(++calls===1)throw Error('network');return reply()}};
  const d=await DurableQuickTravel.create(args);await assert.rejects(d.chat({actorId:'actor',input:'你好'}),/network/);
  const r=await DurableQuickTravel.open(args);const before=r.view().budget.used;assert.ok(before>0);await r.chat({actorId:'actor',input:'retry'});assert.equal(r.view().budget.used,before+25);assert.equal(r.history().length,1);
});
test('account switch during dispatch leaves pending and cannot return or save into second account',async()=>{
  const store=new Store();let account='account',release;const args={...base,store,isCurrentAccount:a=>a===account,transport:()=>new Promise(r=>release=r)};
  const d=await DurableQuickTravel.create(args),pending=d.chat({actorId:'actor',input:'hello'});while(!release)await new Promise(r=>setTimeout(r,1));
  account='other';release(reply());await assert.rejects(pending,/account changed/);assert.equal(await store.read('other','campaign'),null);assert.ok((await store.read('account','campaign')).pending);
});
test('MAO role bridge refuses absent, invalidated and replacement authenticated scopes; no history read',()=>{
  const a={accountId:'MAO-AAAAAAAAAAAA',ready:true};let calls=0;
  const host={__MAO_ACCOUNT_SCOPE__:a,PhoneStorage:{result:{getCharacters(){calls++;return {ok:true,value:[{...actor,avatar:'private',history:'private',apiKey:'private'}]}}},getMemories(){throw Error('not allowed')}}};
  const bridge=createMAORoleAdapter(host);assert.deepEqual(bridge.list(),[{id:'original',name:'顾言'}]);assert.deepEqual(bridge.get('original'),{id:'original',name:'顾言',persona:'守诺',description:'',prompt:'',tone:'沉静'});assert.equal(calls,2);
  a.ready=false;assert.throws(()=>bridge.list(),/account changed/);a.ready=true;host.__MAO_ACCOUNT_SCOPE__={...a};assert.throws(()=>bridge.get('original'),/account changed/);assert.throws(()=>createMAORoleAdapter({}),/scope/);
});
test('role bridge preserves read failure, not silently empty',()=>{
  const host={__MAO_ACCOUNT_SCOPE__:{accountId:'MAO-AAAAAAAAAAAA',ready:true},PhoneStorage:{result:{getCharacters:()=>({ok:false})}}};
  assert.throws(()=>createMAORoleAdapter(host).list(),/read failed/);
});
