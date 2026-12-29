import test from 'node:test';
import assert from 'node:assert/strict';
import {draftWorld,StudioController} from '../second-chapter/studio-controller.js';
import {QuickTravel,approveCasting,castingMessages} from '../second-chapter/quick-travel.js';
const role={id:'r',name:'陆衡',persona:'守诺'};
const proposal={name:'陆衡',identity:'世子',speech:'简短',personality:['守诺'],goals:['查案'],location:'scene'};
const create=(n,cover)=>{
  const w=draftWorld({title:'世界'+n,genre:n===1?'古代':'现代',scene:'城门',opening:'初见',playerName:'阿宁'+n,cover},n);
  return {...w,roles:[approveCasting(role,w,{actorId:'actor',proposal})]};
};
const sheet={name:'沈知微',cover:'世家小姐',address:'沈二小姐',background:'盐商次女',skills:'辨药',
  trueIdentity:'异界使者',intention:'找到失踪的姐姐',privateKnowledge:'原著反派身份'};
const spec={title:'重逢',worlds:[create(1,'普通人'),create(2,'大学生')]};
const args={accountId:'user',campaignId:'life',spec,profile:{profileRef:'story'},isCurrentAccount:a=>a==='user',transport:async()=>({text:'{"dialogue":"好"}',usage:1})};
const edit=(q,player=sheet)=>q.direct({action:'player',player});
test('custom role and old three-field saves normalize without copying unknown secrets',()=>{
  const old=structuredClone(spec);old.worlds[0].player={name:'阿九',cover:'河上摆渡人',privateKnowledge:'旧秘密',token:'never'};
  const q=new QuickTravel({...args,spec:old});assert.equal(q.view().player.address,'');assert.equal(q.view().player.privateKnowledge,'旧秘密');
  assert.doesNotMatch(JSON.stringify(q.checkpoint()),/never/);
  const saved=q.checkpoint();saved.spec.worlds[0].player=old.worlds[0].player;
  assert.deepEqual(QuickTravel.restore({...args,checkpoint:saved}).view(),q.view());
});
test('only director can rewrite identity and invalid edits are atomic and free',()=>{
  const q=new QuickTravel(args);assert.throws(()=>edit(q),/director/);q.setMode('director');const prev=q.checkpoint();
  for(const bad of [{name:''},{cover:' '},{address:'长'.repeat(101)},{trueIdentity:42},{skills:[]}])assert.throws(()=>edit(q,{...sheet,...bad}));
  assert.deepEqual(q.checkpoint(),prev);edit(q);assert.equal(q.view().tick,0);assert.equal(q.view().budget.used,0);
  const view=q.view();view.player.cover='篡改';assert.deepEqual(q.view().player,sheet);
  const save=q.checkpoint();save.commands.shift();assert.throws(()=>QuickTravel.restore({...args,checkpoint:save}),/director/);
});
test('public identity reaches private, scene and autonomous prompts without private fields or model edits',async()=>{
  const calls=[];const q=new QuickTravel({...args,transport:async r=>{calls.push(r.messages);return {text:'{"dialogue":"好","player":{"cover":"皇帝"}}',usage:1}}});
  q.setMode('director');edit(q);q.setMode('participant');
  await q.chat({actorId:'actor',input:'你好'});await q.chat({actorId:'actor',input:'初见',visibility:'scene'});await q.autonomous();
  for(const ms of calls){
    assert.deepEqual(JSON.parse(ms[1].content).player,{name:sheet.name,cover:sheet.cover,address:sheet.address,background:sheet.background,skills:sheet.skills,location:'scene'});
    assert.doesNotMatch(JSON.stringify(ms),/异界使者|失踪的姐姐|原著反派身份|trueIdentity|privateKnowledge|intention/);
  }
  assert.deepEqual(q.view().player,sheet);
  assert.doesNotMatch(JSON.stringify(castingMessages(role,{...spec.worlds[0],player:sheet},{actorId:'actor'})),/异界使者|失踪的姐姐|原著反派身份/);
});
test('fork inherits identity, later rewrites and new worlds stay separate across replay',async()=>{
  const q=new QuickTravel(args);await q.chat({actorId:'actor',input:'桥头见'});q.setMode('director');edit(q);q.branch();
  assert.deepEqual(q.view().player,sheet);const branch=q.view().timelines.at(-1).id;
  edit(q,{name:'云',cover:'隐居的制香师'});assert.equal(q.view().player.trueIdentity,'');assert.equal(q.history()[0].input,'桥头见');
  q.travel();assert.equal(q.view().player.cover,'大学生');assert.equal(q.view().mode,'participant');
  const r=QuickTravel.restore({...args,checkpoint:q.checkpoint()});r.selectTimeline('root');assert.deepEqual(r.view().player,sheet);
  r.selectTimeline(branch);assert.equal(r.view().player.cover,'隐居的制香师');assert.equal(r.view().budget.used,1);
});
test('studio durable edits and backup copy preserve sheet and original without API requests',async()=>{
  const rows=new Map(),store={read:async(a,c)=>structuredClone(rows.get(c)),write:async(a,c,e,checkpoint,pending=null)=>{
    assert.equal(e,rows.get(c)?.revision??null);const row={accountId:a,campaignId:c,revision:(e??0)+1,checkpoint:structuredClone(checkpoint),pending};rows.set(c,row);return row;
  }};
  let requests=0;const app=new StudioController({roles:{accountId:'user',isCurrentAccount:args.isCurrentAccount},store,fetchImpl:async()=>{requests++;throw Error()}});
  await app.connect({endpoint:'https://provider.example/v1/chat/completions',model:'fixture',key:'fake',contextChars:12000,maxOutputTokens:1000,tokenLimit:100000});
  await app.create({...spec,campaignId:'story'});await app.setMode('director');await edit(app);app.leave();
  const raw=await app.exportBackup('story');await app.importBackup(raw,'copy');await app.open('copy');assert.deepEqual(app.view().player,sheet);
  await edit(app,{name:'小云',cover:'船娘'});app.leave();await app.open('story');assert.deepEqual(app.view().player,sheet);assert.equal(requests,0);
});
