import test from 'node:test';
import assert from 'node:assert/strict';
import {QuickTravel,approveCasting} from '../second-chapter/quick-travel.js';
import {StoryEngine} from '../second-chapter/engine.js';
import {DurableQuickTravel} from '../second-chapter/persistence.js';
import {draftWorld} from '../second-chapter/studio-controller.js';
const clone=x=>JSON.parse(JSON.stringify(x));
const actor=(id,name,goal)=>approveCasting({id,name,persona:'谨慎守诺'},{locations:['hall','garden']},{actorId:id,proposal:{name,identity:'世子',personality:['谨慎'],speech:'简短',nativeHistory:[],goals:[goal],location:'hall'}});
const world=(id)=>({id,title:id,genre:'古代',locations:['hall','garden'],entryLocation:'hall',rules:[],roles:[actor('a','顾言','查明册页来源'),actor('b','陆衡','核对库房清单')],objectives:[],scheduled:[{id:'fate',at:3,text:'秘密文书被焚毁',unlessFlag:'rescue'}],player:{name:'来客',cover:'访客',privateKnowledge:'玩家未公开的原著秘密'}});
const spec={title:'异世',worlds:[world('one'),world('two')]};
const reply=(extras={})=>({text:JSON.stringify({dialogue:'我去查查看。',narration:'他查看册页。',relationshipDelta:0,memories:[],suggestedObjectiveIds:[],...extras}),usage:17});
const base={accountId:'account',campaignId:'campaign',spec,profile:{profileRef:'story',contextChars:8000,maxOutputTokens:800,tokenLimit:10000000},isCurrentAccount:a=>a==='account',transport:async()=>reply()};
const make=(transport=base.transport,over={})=>new QuickTravel({...base,transport,...over});
const restore=(q,over={})=>QuickTravel.restore({...base,checkpoint:q.checkpoint(),...over});
test('Chinese continuous sentence retrieves relevant old clue ahead of irrelevant entries within context budget',()=>{
  const e=new StoryEngine('account','campaign',[world('one')]);
  const step=(i,text,kind='fact')=>e.advance({id:'t'+i,input:'经过',narrative:'剧情',memories:[{id:'m'+i,text,kind,importance:5,tags:[],audience:['a','player']}]},e.snapshot().revision);
  step(1,'白玉佩藏在旧书阁第三层','clue');
  for(let i=2;i<70;i++)step(i,'不相关的重要事项'+i+'。'+'甲'.repeat(80));
  const c=e.context({actorId:'a',query:'你还记得旧书阁里面那个白玉佩吗？',maxChars:1100});
  assert.equal(c.events[0].id,'m1');assert.ok(JSON.stringify(c).length<=1100);
  assert.ok(!JSON.stringify(e.context({actorId:'b',query:'白玉佩'})).includes('白玉佩'));
});
test('300-round conversation retains key facts, deduplicates prompt, keeps full archive, and resets next world',async()=>{
  const calls=[];let i=0;
  const q=make(async r=>{calls.push(r.messages);i++;
    return reply({memories:i===1?[{kind:'clue',text:'旧书阁的白玉佩来自故乡',importance:5,tags:['白玉佩']}]:
      [{kind:'fact',text:'重复的天气寒暄',importance:4,tags:[]},{kind:'fact',text:'普通碎事',importance:1,tags:[]}]})
  });
  for(let j=1;j<=300;j++)await q.chat({actorId:'a',input:j===300?'记得旧书阁的白玉佩吗？':'第'+j+'轮'});
  const sent=JSON.parse(calls.at(-1)[1].content);
  assert.ok(sent.context.events.some(m=>m.text.includes('白玉佩来自故乡')));
  assert.equal(sent.context.events.filter(m=>m.text==='重复的天气寒暄').length,1);
  assert.ok(!sent.context.events.some(m=>m.text==='普通碎事'));assert.ok(sent.context.omitted>200);
  assert.ok(calls.every(ms=>ms.reduce((n,m)=>n+m.content.length,0)<=base.profile.contextChars));
  assert.equal(q.view().historyCount,300);assert.equal(q.history({offset:299,limit:1})[0].input,'记得旧书阁的白玉佩吗？');
  const r=restore(q);assert.equal(r.view().historyCount,300);assert.deepEqual(r.checkpoint(),q.checkpoint());
  q.travel();await q.chat({actorId:'a',input:'初见'});assert.ok(!JSON.stringify(calls.at(-1)).includes('白玉佩来自故乡'));
  assert.equal(q.view().historyCount,1);
});
test('manual memory is free, no time advance, audience bound, preserved on replay and hidden in other worlds',async()=>{
  let calls=[];const q=make(async r=>{calls.push(JSON.stringify(r.messages));return reply()});
  q.remember({actorId:'a',text:'两人说好的独特暗号',kind:'promise'});
  q.remember({actorId:'player',text:'只有我知道的绝密信息',kind:'clue'});
  assert.equal(q.view().tick,0);assert.equal(q.view().budget.used,0);assert.equal(calls.length,0);
  await q.chat({actorId:'b',input:'暗号是什么'});await q.chat({actorId:'a',input:'暗号是什么'});
  assert.ok(!calls[0].includes('独特暗号'));assert.ok(calls[1].includes('独特暗号'));
  assert.ok(calls.every(x=>!x.includes('绝密信息')));
  assert.equal(q.memories().filter(x=>x.pinned).length,2);
  const r=restore(q);assert.deepEqual(r.memories(),q.memories());r.travel();assert.deepEqual(r.memories(),[]);
});
test('explicit autonomous turn uses rotating own goals, no fake user input, no automatic billing',async()=>{
  const calls=[];const q=make(async r=>{calls.push(JSON.parse(r.messages[1].content));return reply()});
  assert.equal(calls.length,0);assert.equal(q.view().autonomous.actorId,'a');assert.equal(q.view().autonomous.goal,undefined);
  await q.autonomous();await q.autonomous();
  assert.equal(calls[0].trigger,'character-action');assert.equal(calls[0].input,null);assert.equal(calls[0].actorGoal,'查明册页来源');
  assert.equal(calls[1].actorGoal,'核对库房清单');assert.equal(q.history()[0].input,'');assert.equal(q.history()[0].autonomous,true);
  assert.equal(q.view().budget.used,34);assert.deepEqual(restore(q).history(),q.history());
  q.move('garden');assert.equal(q.view().autonomous,null);assert.throws(()=>q.autonomous(),/candidate/);
});
test('autonomous invalid relationship or forged replay cannot mutate state or evade payment',async()=>{
  const denied=make(async()=>reply({relationshipDelta:2}));await assert.rejects(denied.autonomous(),/autonomous/);
  assert.equal(denied.history().length,0);assert.equal(denied.view().budget.used,17);
  const q=make();await q.autonomous();
  for(const mutate of [c=>c.commands[0].input='伪造目标',c=>c.commands[0].actorId='b',c=>c.budget.closed=[],c=>c.commands[0].result.delta=2]){
    const c=q.checkpoint();mutate(c);assert.throws(()=>QuickTravel.restore({...base,checkpoint:c}));
  }
});
test('causal choice prevents future event, baseline occurs, secret schedule never enters prompt until fired',async()=>{
  const messages=[];const q=make(async r=>{messages.push(JSON.stringify(r.messages));return reply()});
  await q.chat({actorId:'a',input:'初次见面'});assert.ok(!messages[0].includes('秘密文书被焚毁'));
  q.preventEvent('fate','已将文书交给可靠的人妥善保存');assert.equal(q.view().scheduled[0].status,'prevented');
  await q.chat({actorId:'a',input:'现在怎么办'});assert.ok(!messages[1].includes('文书被焚毁'));assert.ok(!messages[1].includes('可靠的人妥善保存'));
  assert.equal(restore(q).view().scheduled[0].status,'prevented');assert.throws(()=>q.preventEvent('fate','重复'));
  const baseline=make();for(let i=0;i<3;i++)await baseline.chat({actorId:'a',input:'经过'});
  assert.equal(baseline.view().scheduled[0].status,'occurred');assert.ok(baseline.memories().some(m=>m.text==='秘密文书被焚毁'));assert.throws(()=>baseline.preventEvent('fate','太迟了'));
});
test('durable autonomous reservation and free choice/memory survive reopen and reject stale window',async()=>{
  let row=null,calls=0;
  const store={read:async()=>clone(row),write:async(a,c,expected,checkpoint,pending=null)=>{
    assert.equal(a,'account');assert.equal(c,'campaign');
    if((row?.revision??null)!==expected)throw Error('conflict');
    row={accountId:a,campaignId:c,revision:(expected??0)+1,checkpoint:clone(checkpoint),pending:clone(pending)};return clone(row);
  }};
  const args={...base,store,transport:async()=>{calls++;assert.ok(row.pending);return reply()}};
  const d=await DurableQuickTravel.create(args),stale=await DurableQuickTravel.open(args);
  await d.remember({actorId:'a',text:'关键承诺',kind:'promise'});await d.preventEvent('fate','已改变');
  assert.equal(calls,0);await d.autonomous();assert.equal(calls,1);
  const r=await DurableQuickTravel.open(args);assert.equal(r.history()[0].autonomous,true);assert.equal(r.view().scheduled[0].status,'prevented');
  assert.ok(r.memories().some(m=>m.text==='关键承诺'));assert.equal(r.view().budget.used,17);
  await assert.rejects(stale.autonomous(),/conflict/);assert.equal(calls,1);
});
test('world authoring validates optional causal schedule',()=>{
  const draft={title:'长安',genre:'古代',scene:'王府',opening:'初见',playerName:'我',cover:'客人',plannedEvent:'王府失火',eventTick:'4'};
  assert.deepEqual(draftWorld(draft,1).scheduled,[{id:'planned-event',at:4,text:'王府失火',unlessFlag:'prevent-planned-event'}]);
  assert.throws(()=>draftWorld({...draft,eventTick:'0'},1));assert.deepEqual(draftWorld({...draft,plannedEvent:'',eventTick:''},1).scheduled,[]);
});
