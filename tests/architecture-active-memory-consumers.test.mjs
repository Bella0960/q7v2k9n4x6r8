import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const storageSource=read('shared/js/phone/phone_storage.js');
const contextSource=read('shared/js/phone/phone_context.js');
const chatSource=read('chat/chat/chat-detail.html');
const dateSource=read('chat/date/date.html');
const valid={id:'ok',content:'confirmed fact',status:'confirmed',sourceRoleId:'A'};
const records=[valid,{id:'fixed',content:'pinned',status:'fixed'},{id:'legacy',content:'legacy'},
{...valid,id:'pending',status:'pending'},{...valid,id:'withdrawn',status:'withdrawn'},
{...valid,id:'superseded',status:'superseded-fixed'},{...valid,id:'foreign',sourceRoleId:'B'},
{...valid,id:'foreign-role',roleId:'B'},{...valid,id:'group-private',privateFromGroup:true},
{...valid,id:'hidden',type:'group_game_private'},{...valid,id:'visibility',visibility:'role_only'},
{...valid,id:'private',visibility:'private'},null,{id:'invalid',content:' '}];
const expected=['ok','fixed','legacy'];
function fixture(){
 const bytes=JSON.stringify(records), map=new Map([['chat_memories_A',bytes]]);
 const localStorage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k),get length(){return map.size;},key:i=>[...map.keys()][i]};
 const console={warn(){},log(){},error(){}};
 const window={localStorage,console,dispatchEvent(){},CustomEvent:function(){}};
 new Function('window','localStorage','console',storageSource)(window,localStorage,console);
 return {Storage:window.PhoneStorage,map,bytes};
}
const ids=list=>list.map(m=>m.id);
test('canonical projection excludes pending, superseded, foreign, private and malformed records without mutating input',()=>{
 const f=fixture(), snapshot=JSON.stringify(records);
 assert.deepEqual(ids(f.Storage.selectActiveMemories(records,'A')),expected);
 assert.equal(JSON.stringify(records),snapshot);assert.equal(f.map.get('chat_memories_A'),f.bytes);
});
test('canonical projection rejects missing target',()=>{
 const f=fixture();assert.deepEqual(f.Storage.selectActiveMemories(records,''),[]);
});
test('actual shared context reader applies canonical projection and retains role-scoped legacy',()=>{
 const f=fixture(), start=contextSource.indexOf('    function isPrivateGroupRecord('), end=contextSource.indexOf('    NS.buildPhoneRoleContext',start);
 assert.ok(start>=0&&end>start);
 const readMem=new Function('Storage',contextSource.slice(start,end)+'\nreturn readRoleMemories;')(f.Storage);
 assert.deepEqual(ids(readMem('A')),expected);
 f.map.set('chat_memories_A','{broken');
 assert.throws(()=>readMem('A'),/无法读取/);
});
test('actual chat weighted prompt passes only effective records to existing policy',()=>{
 const f=fixture(),start=chatSource.indexOf('        function buildWeightedMemoryText('),end=chatSource.indexOf('        // ================= R6',start);
 assert.ok(start>=0&&end>start);
 let captured;const window={ChatContextPolicy:{buildWeightedMemoryInjectionText(items){captured=items;return 'ok';}}};
 const fn=new Function('_storage','window','loadWeightMemories','memoryWeight',chatSource.slice(start,end)+'\nreturn buildWeightedMemoryText;')(f.Storage,window,()=>records,()=>1);
 assert.equal(fn('A',''),'ok');assert.deepEqual(ids(captured),expected);
});
test('actual offline prompt memory block has same projection',()=>{
 const f=fixture(),start=dateSource.indexOf('        var memLines = [];'),end=dateSource.indexOf('        var oldMem =',start);
 assert.ok(start>=0&&end>start);
 const lines=new Function('_storage','roleId',dateSource.slice(start,end)+'\nreturn memLines;')(f.Storage,'A');
 assert.deepEqual(lines,['· confirmed fact','· pinned','· legacy']);
});

test('only explicitly scoped legacy text is allowed in the shared context',()=>{
 const f=fixture();
 const start=contextSource.indexOf('    function isPrivateGroupRecord('),end=contextSource.indexOf('    NS.buildPhoneRoleContext',start);
 const make=storage=>new Function('Storage',contextSource.slice(start,end)+'\nreturn readRoleMemories;')(storage);
 f.map.set('chat_memories_A',JSON.stringify(['old text',valid]));
 assert.deepEqual(make(f.Storage)('A'),['old text',valid]);
 const adapter={getMemories:()=>['unknown owner',valid],selectActiveMemories:f.Storage.selectActiveMemories};
 assert.deepEqual(make(adapter)('A'),[valid]);
 assert.deepEqual(f.Storage.selectActiveMemories(['old text'],'A'),[]);
});
