import test from 'node:test';
import assert from 'node:assert/strict';
import {createMAOApiAdapter} from '../second-chapter/mao-api-adapter.js';
import {exportCampaign,importCampaignCopy} from '../second-chapter/backup.js';
import {StudioController,draftWorld} from '../second-chapter/studio-controller.js';
import {insertSecondChapter,DESKTOP_ENTRY} from '../second-chapter/desktop-entry.js';
import {QuickTravel,approveCasting} from '../second-chapter/quick-travel.js';
const accountId='MAO-AAAAAAAAAAAA',scope={accountId,ready:true},owns=a=>a===accountId;
const clone=x=>JSON.parse(JSON.stringify(x));
const configRows=[{id:'first',name:'日常方案',baseUrl:'https://daily.example/v1',model:'daily',apiKey:'daily-key'},
{id:'story',name:'剧本方案',baseUrl:'https://story.example/v1/',model:'fiction',apiKey:'story-key'}];
const host=rows=>({__MAO_ACCOUNT_SCOPE__:{...scope},PhoneStorage:{result:{getApiProfiles:()=>({ok:true,value:rows}),saveApiProfiles(){throw Error('writes forbidden')},getApiConfig(){throw Error('global fallback forbidden')}}}});
const role={id:'r1',name:'顾言',persona:'守诺',tone:'简短'};
const roles={accountId,isCurrentAccount:owns,list:()=>[{id:'r1',name:role.name}],get:()=>role};
const profile={mode:'independent',profileRef:'sc-profile',contextChars:15000,maxOutputTokens:1000,tokenLimit:100000};
const world=draftWorld({title:'长安',genre:'古代',scene:'王府',opening:'宴会',playerName:'来客',cover:'访客',quest:'保护他',hint:'救援'},1);
const proposal={name:'顾言',identity:'世子',personality:['守诺'],values:[],speech:'简短',nativeHistory:[],goals:['救人'],location:'scene'};
const cast=approveCasting(role,world,{actorId:'actor',proposal});
const spec={title:'人生',worlds:[{...world,roles:[cast]}]};
const modelReply={dialogue:'你好',narration:'抬眼',relationshipDelta:1,memories:[{kind:'promise',text:'约定',importance:5,tags:['线索']}],suggestedObjectiveIds:['task1']};
class Store{
  data=new Map();fail=false;
  async read(a,c){return clone(this.data.get(a+':'+c)??null)}
  async write(a,c,expected,checkpoint,pending=null){if(this.fail)throw Error('disk full');const key=a+':'+c,old=this.data.get(key);if((old?.revision??null)!==expected)throw Error('save conflict');const row={accountId:a,campaignId:c,revision:(expected??0)+1,checkpoint:clone(checkpoint),pending:clone(pending)};this.data.set(key,row);return clone(row)}
  async list(a){return [...this.data.values()].filter(r=>r.accountId===a)}
}
test('saved profile list is redacted, only explicit selection reads its key, no global fallback',()=>{
  const rows=clone(configRows),h=host(rows),a=createMAOApiAdapter(h);
  assert.deepEqual(a.list(),[{id:'first',name:'日常方案',model:'daily'},{id:'story',name:'剧本方案',model:'fiction'}]);
  const p=a.get('story');assert.equal(p.endpoint,'https://story.example/v1/chat/completions');assert.equal(p.key,'story-key');assert.throws(()=>a.get('missing'));
  rows[1].baseUrl='http://story.example/v1';assert.throws(()=>a.get('story'),/HTTPS/);
  h.__MAO_ACCOUNT_SCOPE__={...scope};assert.throws(()=>a.list(),/账号/);
});
test('malformed profiles and repository errors fail closed; missing result can be empty',()=>{
  const h=host([configRows[0],configRows[0]]);assert.throws(()=>createMAOApiAdapter(h).list(),/重复/);
  h.PhoneStorage.result.getApiProfiles=()=>({ok:false,error:{code:'CORRUPT_DATA'}});assert.throws(()=>createMAOApiAdapter(h).list(),/读取失败/);
  h.PhoneStorage.result.getApiProfiles=()=>({ok:false,error:{code:'NOT_FOUND'}});assert.deepEqual(createMAOApiAdapter(h).list(),[]);
});
test('saved profile selection pins ID, endpoint, and model; global config does not change',async()=>{
  const rows=clone(configRows),store=new Store(),h=host(rows),apiLibrary=createMAOApiAdapter(h);let calls=[];
  const c=new StudioController({roles,store,apiLibrary,fetchImpl:async(url,opts)=>{calls.push({url,header:opts.headers.Authorization});return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify(modelReply)}}],usage:{total_tokens:20}})}}});
  await c.connectSaved('story',profile);
  const first=c.connection().profileRef;
  await c.create({title:'人生',worlds:spec.worlds,campaignId:'saved'});
  await c.chat({actorId:'actor',input:'初见'});assert.deepEqual(calls,[{url:'https://story.example/v1/chat/completions',header:'Bearer story-key'}]);
  rows[1].apiKey='rotated-key';
  await c.chat({actorId:'actor',input:'再见'});assert.equal(calls[1].header,'Bearer rotated-key');
  rows[1].model='changed-model';
  await assert.rejects(c.chat({actorId:'actor',input:'不会发出'}));assert.equal(calls.length,2);
  assert.equal(c.view().historyCount,2);
  const saved=await store.read(accountId,'saved');assert.equal(saved.checkpoint.profile.profileRef,first);assert.ok(!JSON.stringify(saved).includes('story-key'));assert.ok(!JSON.stringify(saved).includes('rotated-key'));
  assert.equal(rows[0].apiKey,'daily-key');
});
test('backup round trip creates copy with same plot and usage; original remains unchanged',async()=>{
  const store=new Store(),q=new QuickTravel({accountId,campaignId:'original',spec,profile,isCurrentAccount:owns,transport:async()=>({text:JSON.stringify(modelReply),usage:25})});
  await q.chat({actorId:'actor',input:'第一次见面'});q.confirmObjective('mission');await store.write(accountId,'original',null,q.checkpoint());
  const original=await store.read(accountId,'original');
  const raw=await exportCampaign({store,accountId,campaignId:'original',isCurrentAccount:owns});
  const result=await importCampaignCopy({store,accountId,raw,newCampaignId:'copy',isCurrentAccount:owns});
  assert.equal(result.title,'人生');const restored=QuickTravel.restore({checkpoint:(await store.read(accountId,'copy')).checkpoint,accountId,campaignId:'copy',isCurrentAccount:owns,transport:async()=>{throw Error('must not call')}});
  assert.equal(restored.view().budget.used,25);assert.equal(restored.history()[0].input,'第一次见面');assert.equal(restored.view().objectives[0].done,true);
  assert.deepEqual(await store.read(accountId,'original'),original);
});
test('backup explicit new ID and same account, rejects malformed command, pending, duplicate, and failed writes',async()=>{
  const store=new Store(),q=new QuickTravel({accountId,campaignId:'original',spec,profile,isCurrentAccount:owns,transport:async()=>({text:JSON.stringify(modelReply),usage:25})});
  await q.chat({actorId:'actor',input:'你好'});await store.write(accountId,'original',null,q.checkpoint());
  const raw=await exportCampaign({store,accountId,campaignId:'original',isCurrentAccount:owns});
  const opts={store,accountId,raw,newCampaignId:'copy',isCurrentAccount:owns};
  await assert.rejects(importCampaignCopy({...opts,newCampaignId:'original'}));
  await assert.rejects(importCampaignCopy({...opts,accountId:'MAO-BBBBBBBBBBBB',isCurrentAccount:()=>true}),/账号/);
  const corrupt=JSON.parse(raw);corrupt.checkpoint.commands[0].type='delete';await assert.rejects(importCampaignCopy({...opts,raw:JSON.stringify(corrupt)}));
  const pending=JSON.parse(raw);pending.checkpoint.budget.pending=[['q2',100]];await assert.rejects(importCampaignCopy({...opts,raw:JSON.stringify(pending)}));
  store.fail=true;await assert.rejects(importCampaignCopy(opts),/disk full/);assert.equal(await store.read(accountId,'copy'),null);store.fail=false;
  await importCampaignCopy(opts);await assert.rejects(importCampaignCopy(opts),/conflict/);
  const old=store.data.get(accountId+':original');old.pending={requestId:'q2',until:100};await assert.rejects(exportCampaign({store,accountId,campaignId:'original',isCurrentAccount:owns}),/未确认/);
});
test('desktop insertion is explicitly gated, idempotent, and preserves removed shortcut',()=>{
  const layout={v:14,pages:[['a'],['app_dreamtravel','b']],dock:['d'],removed:['x'],custom:{foo:true}};
  assert.equal(insertSecondChapter(layout).changed,false);
  const next=insertSecondChapter(layout,{featureReady:true});assert.deepEqual(next.layout.pages,[['a'],['app_dreamtravel',DESKTOP_ENTRY.id,'b']]);assert.deepEqual(layout.pages,[['a'],['app_dreamtravel','b']]);assert.deepEqual(next.layout.custom,layout.custom);
  assert.equal(insertSecondChapter(next.layout,{featureReady:true}).changed,false);
  assert.equal(insertSecondChapter({...layout,removed:[DESKTOP_ENTRY.id]},{featureReady:true}).changed,false);
  assert.throws(()=>insertSecondChapter({v:1},{featureReady:true}));
});
