import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../chat/date/date.html',import.meta.url),'utf8');
const a=source.indexOf('var newArrivalStarted=false,unverifiedDateArrival=false;');
const b=source.indexOf('    // 本地模拟流式',a);
const c=source.indexOf('    function dateHistoryLine(m) {');
const d=source.indexOf('    function selectOfflineSceneHistory',c);
assert.ok(a>=0&&b>a&&c>=0&&d>c);
const make=new Function('options',`
'use strict';var {isPreview=false,roleId='A',sceneName='',journeyId='',arrived=false,history=[],state=null,saveOK=true}=options;
var vals=new Map; if(state)vals.set('chat_journey_state_'+roleId,JSON.stringify(state));let writes=0;
var localStorage={getItem:k=>vals.get(k)||null,setItem:(k,v)=>vals.set(k,v),removeItem:k=>vals.delete(k)};
var window={__MAO_ACCOUNT_SCOPE__:{accountId:'acct'},dispatchEvent(){}},document={documentElement:{dataset:{}}},Event=class{},charName='角色',toast=()=>{};
async function saveHistory(list,prev){writes++;if(!saveOK){history=prev;return false}return true}
${source.slice(c,d)}\n${source.slice(a,b)}
return {check:()=>confirmDateArrival(history),phase:dateVisitPhase,init:initScene,h:()=>history,st:()=>dateJourneyState(),rawState:()=>vals.get('chat_journey_state_'+roleId)||null,writes:()=>writes,newArrival:()=>newArrivalStarted}`);
const mid={role:'user',mode:'date',scene:'咖啡馆',arrivalStart:true,arrivalJourneyId:'old',dateSceneSessionId:'old',text:'旧见面'};
const online=[{role:'user',text:'改天见'}];
const start=Date.now()-100;
const travel={status:'travelling',startedAt:start,scene:'咖啡馆'};
const arrived={...travel,status:'arrived'};
async function verify(options,fn){const f=make(options);f.check();await f.init();fn(f)}
test('opening the real long story without meeting leaves the primary history untouched',async()=>verify({history:[...online]}, f=>{assert.equal(f.phase(),'not-started');assert.equal(f.writes(),0);assert.deepEqual(f.h(),online)}));
test('a same-name past venue cannot authenticate the current travelling visit',async()=>verify({sceneName:'咖啡馆',arrived:true,journeyId:String(start),history:[...online,mid],state:travel},f=>{assert.equal(f.phase(),'travelling');assert.equal(f.writes(),0);assert.deepEqual(f.st(),travel)}));
test('reviewing a recorded prior visit never consumes the current journey',async()=>verify({sceneName:'咖啡馆',arrived:true,journeyId:'old',history:[...online,mid],state:travel},f=>{assert.equal(f.phase(),'story');assert.equal(f.writes(),0);assert.deepEqual(f.st(),travel)}));
test('a mismatched arrived route does not mutate history or an already saved journey state',async()=>verify({sceneName:'咖啡馆',arrived:true,journeyId:'wrong',history:[...online,mid],state:arrived},f=>{assert.equal(f.phase(),'not-started');assert.equal(f.writes(),0);assert.deepEqual(f.st(),arrived)}));
test('verified arrival is saved only once and repeated navigation is idempotent',async()=>{
  const f=make({sceneName:'咖啡馆',arrived:true,journeyId:String(start),history:[...online],state:arrived});f.check();await f.init();
  assert.equal(f.phase(),'story');assert.equal(f.writes(),1);assert.equal(f.newArrival(),true);assert.equal(f.rawState(),null);
  const list=f.h();assert.equal(list.length,2);assert.deepEqual(list[0],online[0]);assert.equal(list[1].arrivalJourneyId,String(start));
  await verify({sceneName:'咖啡馆',arrived:true,journeyId:String(start),history:list},again=>{assert.equal(again.phase(),'story');assert.equal(again.writes(),0);assert.equal(again.newArrival(),false);assert.equal(again.h().length,2)});
});
test('expired travelling state never turns into an arrived story',async()=>{
  const expired=Date.now()-100000;
  await verify({sceneName:'车站',arrived:true,journeyId:String(expired),history:[...online,mid],state:{status:'travelling',startedAt:expired,scene:'车站'}},f=>{assert.equal(f.phase(),'not-started');assert.ok(f.rawState());assert.equal(f.writes(),0)});
});
test('a failed primary-history write leaves the genuine arrival available to retry',async()=>verify({sceneName:'咖啡馆',arrived:true,journeyId:String(start),history:[...online],state:arrived,saveOK:false},f=>{assert.equal(f.phase(),'not-started');assert.ok(f.rawState());assert.equal(f.writes(),1);assert.equal(f.newArrival(),false);assert.deepEqual(f.h(),online)}));
test('a foreign-account history row is not proof of a recorded arrival',async()=>verify({sceneName:'咖啡馆',journeyId:'old',arrived:true,history:[...online,{...mid,ownerAccountId:'other'}]},f=>{assert.equal(f.phase(),'not-started');assert.equal(f.writes(),0)}));
