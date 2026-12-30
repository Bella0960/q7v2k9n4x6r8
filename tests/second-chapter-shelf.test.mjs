import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {StudioController,draftWorld,castProposal,independentProfile} from '../second-chapter/studio-controller.js';
const clone=x=>JSON.parse(JSON.stringify(x));
class Store {
  data=new Map();
  async read(a,c){return clone(this.data.get(a+':'+c)??null)}
  async write(a,c,expected,checkpoint,pending=null){let key=a+':'+c,o=this.data.get(key);if((o?.revision??null)!==expected)throw Error('save conflict');const r={accountId:a,campaignId:c,revision:(expected??0)+1,checkpoint:clone(checkpoint),pending:clone(pending)};this.data.set(key,r);return clone(r)}
  async list(a){return [...this.data.values()].filter(r=>r.accountId===a).map(r=>({campaignId:r.campaignId,title:r.checkpoint.spec.title,profileRef:r.checkpoint.profile.profileRef,pending:!!r.pending}))}
}
const accountId='MAO-AAAAAAAAAAAA',roles={accountId,isCurrentAccount:a=>a===accountId,list:()=>[{id:'role-1',name:'顾言'},{id:'role-2',name:'陆衡'}],get:id=>{if(!['role-1','role-2'].includes(id))throw Error('role missing');return {id,name:id==='role-1'?'顾言':'陆衡',persona:'沉静守诺',tone:'简短'}}};
const config={endpoint:'https://provider.example/v1/chat/completions',model:'fiction-model',key:'synthetic-secret',contextChars:15000,maxOutputTokens:1500,tokenLimit:100000};
const worldA=draftWorld({title:'长安',genre:'古代',scene:'王府',opening:'宴会初遇',rules:'不读心',playerName:'访客',cover:'客人',privateKnowledge:'原著秘密',originalEnding:'原结局秘密',quest:'救人',hint:'救援'},1);
const worldB=draftWorld({title:'星港',genre:'科幻',scene:'走廊',opening:'初次见面',playerName:'旅客',cover:'访客'},2);
const proposal={name:'顾言',identity:'世子',personality:['守诺'],values:['责任'],speech:'简短',nativeHistory:['王府长大'],goals:['保护家人'],location:'scene'};
import {shelfLabel,seeds} from '../second-chapter/shelf.js';
async function story(){
  const store=new Store(),c=new StudioController({roles,store,fetchImpl:async()=>{throw Error('unexpected API request')}});
  await c.connect(config);
  const worlds=[worldA,worldB].map((w,i)=>({...w,objectives:[],roles:[c.approve({world:w,roleId:'role-1',policy:'sealed',memories:'封存记忆',proposal:{...proposal,identity:i?'船长':'世子'}})]}));
  await c.create({title:'三生',worlds,campaignId:'test'});
  await c.setMode('director');await c.direct({action:'chapter',text:'雪夜'});await c.branch();await c.aside({text:'无人可知'});
  await c.travel();await c.aside({scope:'actor',actorId:'actor',text:'私下相认'});c.leave();
  return store;
}
test('read-only shelf needs no API and does not disclose private memories or later secrets',async()=>{
  const store=await story(),before=await store.read(accountId,'test'),c=new StudioController({roles,store});
  const a=await c.browse('test');assert.equal(a.lines.length,3);assert.equal(a.lines[1].parent,'root');
  assert.deepEqual(a.lines.map(l=>l.cast[0].identity),['世子','世子','船长']);
  assert.doesNotMatch(JSON.stringify(a),/封存记忆|无人可知|私下相认|原著秘密|原结局秘密|profileRef/);
  assert.deepEqual(await store.read(accountId,'test'),before);
  assert.equal(shelfLabel(before.checkpoint).worldTitle,'星港');
});
test('return to an earlier line with the correct chapter, retain the later world',async()=>{
  const store=await story(),c=new StudioController({roles,store});await c.connect(config);
  await assert.rejects(c.open('test','absent'));
  await c.open('test','root');assert.equal(c.view().worldTitle,'长安');c.leave();
  const row=await store.read(accountId,'test');
  assert.deepEqual(shelfLabel(row.checkpoint),{worldNumber:1,worldTitle:'长安',genre:'古代',chapter:2,excerpt:'雪夜'});
  const a=await c.browse('test');assert.equal(a.lines[0].active,true);assert.equal(a.lines.length,3);
});
test('a pending request or an account change blocks directory reads',async()=>{
  const store=await story(),c=new StudioController({roles,store});
  const r=store.data.get(accountId+':test');r.pending={};await assert.rejects(c.browse('test'),/待确认|未确认/);
  r.pending=null;r.accountId='other';await assert.rejects(c.browse('test'),/找不到/);
});
test('every starter has editable world, cover and quest fields',()=>{
  for(const s of seeds){const w=draftWorld({...s,intention:s.intent},1);assert.equal(w.player.cover,s.cover);assert.equal(w.objectives[0].text,s.quest)}
});
test('all navigation targets and literal DOM IDs exist exactly once',async()=>{
  const html=await readFile('second-chapter/index.html','utf8'),js=await readFile('second-chapter/studio.js','utf8');
  const ids=[...html.matchAll(/ id="([^"]+)"/g)].map(x=>x[1]);
  assert.equal(ids.length,new Set(ids).size);
  for(const [,id] of [...html.matchAll(/data-(?:go|tab)="([^"]+)"/g),...js.matchAll(/\$\('([^']+)'\)/g)])assert.ok(ids.includes(id),id);
});
