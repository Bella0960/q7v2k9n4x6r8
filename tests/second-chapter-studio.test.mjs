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
const ret=(payload,usage)=>({ok:true,json:async()=>({choices:[{message:{content:JSON.stringify(payload)}}],usage:{total_tokens:usage}})});
test('independent profile binds endpoint/model, never key; refuses insecure or credential-bearing URL',async()=>{
  const a=await independentProfile(config),b=await independentProfile({...config,key:'changed'}),c=await independentProfile({...config,model:'different'});
  assert.equal(a.profile.profileRef,b.profile.profileRef);assert.notEqual(a.profile.profileRef,c.profile.profileRef);assert.ok(!JSON.stringify(a.profile).includes(config.key));
  for(const endpoint of ['http://a.example/chat/completions','https://x:y@a.example/chat/completions','https://a.example/chat/completions?key=x'])await assert.rejects(independentProfile({...config,endpoint}));
});
test('world authoring separates original fate and private knowledge, validates empty fields',()=>{
  assert.equal(worldA.originalEnding,'原结局秘密');assert.equal(worldA.player.privateKnowledge,'原著秘密');assert.equal(worldA.rules[0],'初始场景：王府');assert.throws(()=>draftWorld({title:''},1));assert.throws(()=>castProposal({name:'',identity:''}));
});
test('studio end-to-end: existing role -> model casting -> approval -> durable chat -> next world -> reload',async()=>{
  const store=new Store(),calls=[];
  const fetchImpl=async(url,opts)=>{const body=JSON.parse(opts.body);calls.push({url,body,header:opts.headers.Authorization});
    return body.messages[0].content.includes('选角编导')?ret(proposal,40):ret({dialogue:'初次见面。',narration:'他抬眼。',memories:[{kind:'promise',text:'旧城约定',importance:5,tags:['约定']}],relationshipDelta:1,suggestedObjectiveIds:body.messages[1].content.includes('救援')?['task1']:[]},25)};
  const c=new StudioController({roles,store,fetchImpl});await c.connect(config);
  const proposed=await c.suggest({world:worldA,roleId:'role-1',policy:'relationship-reset',desiredIdentity:'世子'});
  assert.equal(proposed.identity,'世子');assert.equal(c.connection().used,40);
  const castA=c.approve({world:worldA,roleId:'role-1',policy:'relationship-reset',proposal:proposed});
  const castB=c.approve({world:worldB,roleId:'role-2',policy:'world-native',proposal:{...proposal,name:'陆衡',identity:'舰长'}});
  await c.create({title:'两段人生',worlds:[{...worldA,roles:[castA]},{...worldB,roles:[castB]}],campaignId:'game'});
  assert.equal(c.view().budget.used,40);await c.chat({actorId:'actor',input:'我来了'});assert.equal(c.view().historyCount,1);
  assert.equal(c.view().budget.used,65);assert.equal(c.view().canTravel,false);await c.confirm('mission','已确认救援');await c.travel();
  assert.equal(c.view().worldId,'world-2');assert.equal(c.view().roles[0].sourceId,'role-2');assert.equal(c.view().historyCount,0);
  await c.chat({actorId:'actor',input:'你好'});assert.equal(c.view().budget.used,90);
  assert.ok(!JSON.stringify(calls[1].body).includes('原著秘密'));assert.ok(!JSON.stringify(calls[1].body).includes('原结局秘密'));
  assert.ok(!JSON.stringify(calls[2].body).includes('旧城约定'));assert.equal(calls[0].header,'Bearer synthetic-secret');
  c.leave();assert.equal((await c.listCampaigns()).length,1);
  const saved=await store.read(accountId,'game');assert.ok(!JSON.stringify(saved).includes('synthetic-secret'));
  const reopened=new StudioController({roles,store,fetchImpl});await reopened.connect(config);await reopened.open('game');assert.equal(reopened.view().budget.used,90);assert.equal(reopened.history()[0].input,'你好');
});
test('resume refuses a different endpoint/model and never sends request',async()=>{
  const store=new Store();let calls=0;const fetchImpl=async()=>{calls++;throw Error('unexpected')};
  const c=new StudioController({roles,store,fetchImpl});await c.connect(config);const a=c.approve({world:worldA,roleId:'role-1',policy:'relationship-reset',proposal});
  await c.create({title:'剧本',worlds:[{...worldA,roles:[a]}],campaignId:'game'});c.leave();
  const other=new StudioController({roles,store,fetchImpl});await other.connect({...config,model:'wrong'});await assert.rejects(other.open('game'),/profile mismatch/);assert.equal(calls,0);
});
test('candidate page is guarded, direct DOM rendering, no external artwork or framework',async()=>{
  const html=await readFile(new URL('../second-chapter/index.html',import.meta.url),'utf8'),js=await readFile(new URL('../second-chapter/studio.js',import.meta.url),'utf8'),css=await readFile(new URL('../second-chapter/studio.css',import.meta.url),'utf8');
  assert.match(html,/id="activate"[^>]*disabled/);assert.match(html,/id="studio" hidden/);assert.match(js,/get\('candidate'\)==='1'/);assert.match(js,/__MAO_ACCOUNT_SCOPE__\?\.ready/);
  assert.ok(!js.includes('innerHTML'));assert.ok(!html.includes('<iframe'));assert.ok(!html.includes('<img '));assert.match(css,/input:focus,textarea:focus,select:focus\{border-bottom-color:#333;outline:none;box-shadow:none/);
});
