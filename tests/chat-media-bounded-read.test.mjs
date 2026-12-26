import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../shared/js/chat-v21-chat-runtime.js',import.meta.url),'utf8');
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const id=i=>'as_'+alphabet[i%32]+alphabet[Math.floor(i/32)%32]+'A'.repeat(30);
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function runtime(reader){
  const account={content:'A'},scope={ready:true};
  const window={__MAO_ACCOUNT_SCOPE__:scope,document:{querySelector:()=>account,addEventListener(){}},PhoneStorage:{MediaRepository:class{toDataUrl(key){return reader(key);}}},addEventListener(){},localStorage:{getItem(){return null;}},setTimeout,clearTimeout};
  vm.runInNewContext(source,{window,setTimeout,clearTimeout,console,URL,Map,Set,Promise});
  return {window,account,get:window.MaoV21Chat.mediaDataUrl};
}
test('coalesces duplicate IDs and bounds concurrent repository reads',async()=>{
  let active=0,peak=0,calls=0;
  const {get}=runtime(async key=>{calls++;peak=Math.max(peak,++active);await tick();active--;return {ok:true,value:key};});
  const ids=Array.from({length:28},(_,i)=>id(i));
  const urls=await Promise.all([...ids,...ids].map(get));
  assert.deepEqual(urls,[...ids,...ids]);assert.equal(calls,28);assert.equal(peak,3);
});
test('recency and count cap evict only cached conversions, not the original',async()=>{
  const calls=new Map();
  const {get}=runtime(async key=>{calls.set(key,(calls.get(key)||0)+1);return {ok:true,value:'original:'+key};});
  for(let i=0;i<24;i++)await get(id(i));await get(id(0));await get(id(24));
  assert.equal(await get(id(0)),'original:'+id(0));assert.equal(calls.get(id(0)),1);
  assert.equal(await get(id(1)),'original:'+id(1));assert.equal(calls.get(id(1)),2);
});
test('byte cap evicts older large values and does not retain an oversized item',async()=>{
  let calls=0;const {get}=runtime(async key=>({ok:true,value:(calls++,'x'.repeat(key===id(3)?4194305:2100000))}));
  await get(id(0));await get(id(1));await get(id(0));assert.equal(calls,3);
  await get(id(3));await tick();await get(id(3));assert.equal(calls,5);
});
test('scope replacement discards both queued and in-flight results, including the same account ID',async()=>{
  const finishes=[];const {get,window}=runtime(key=>new Promise(resolve=>finishes.push(()=>resolve({ok:true,value:key}))));
  const old=[0,1,2,3,4].map(i=>get(id(i)));await tick();assert.equal(finishes.length,3);
  window.__MAO_ACCOUNT_SCOPE__={ready:true};
  const next=get(id(0));finishes.splice(0).forEach(f=>f());await tick();assert.equal(finishes.length,1);
  finishes.shift()();assert.deepEqual(await Promise.all(old),['','','','','']);assert.equal(await next,id(0));
});
test('invalid, unready and failed reads cannot seed successful cache entries',async()=>{
  let calls=0;const {get,window}=runtime(async()=>{if(++calls===1)throw Error('transient');return {ok:true,value:'restored'};});
  assert.equal(await get('invalid'),'');window.__MAO_ACCOUNT_SCOPE__.ready=false;assert.equal(await get(id(0)),'');assert.equal(calls,0);
  window.__MAO_ACCOUNT_SCOPE__.ready=true;assert.equal(await get(id(0)),'');await tick();
  assert.equal(await get(id(0)),'restored');assert.equal(calls,2);
});
