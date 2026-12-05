import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const storageSource=read('shared/js/phone/phone_storage.js');
const recallSource=read('shared/js/phone/memory_recall.js');
const chatSource=read('chat/chat/chat-detail.html');
const prior={id:'old',content:'existing fact',status:'fixed',sourceRoleId:'A',source:'manual'};
const item={content:'new detail',importance:5};
const K='chat_memories_A', H='chat_history_A', C='chat_summary_processed_A', ARCH='chat_memory_archive_v1_A';
function fixture(opts={}){
 const data=new Map(),writes=[],requests=[];
 const history=opts.history||[{role:'sent',text:'visible message'},{role:'assistant',text:'reply'}];
 const localStorage={getItem:k=>data.get(k)??null,setItem(k,v){writes.push(k);if((opts.drop&&k===K)||(opts.dropCursor&&k===C))return;data.set(k,String(v));},removeItem:k=>data.delete(k),get length(){return data.size;},key:i=>[...data.keys()][i]};
 const quiet={warn(){},error(){},log(){}},window={localStorage,console:quiet,dispatchEvent(){},CustomEvent:function(){},__MAO_ACCOUNT_SCOPE__:{ready:true,accountId:'fixture'}};
 new Function('window','localStorage','console',storageSource)(window,localStorage,quiet);
 new Function('window',recallSource)(window);
 if(!opts.noLock) window.navigator={locks:{request(_name,options,work){assert.equal(options.mode,'exclusive');return Promise.resolve().then(work);}}};
 new Function('window',read('shared/js/phone/chat-history-atomic.js'))(window);
 data.set(K,opts.raw??JSON.stringify(opts.records||[prior]));data.set(H,JSON.stringify(history));
 data.set('ai_custom_characters',JSON.stringify([{id:'A'}]));data.set('api_settings',JSON.stringify({apiKey:'fixture'}));
 if(opts.archive!=null)data.set(ARCH,opts.archive);
 writes.length=0;
 const location={search:'?id=A'},btnConfirm={disabled:false},overlay={style:{}},toasts=[];
 window.PhoneAPI={complete:async request=>{requests.push(request);if(opts.edit)data.set(H,'[]');if(opts.accountChange)window.__MAO_ACCOUNT_SCOPE__.accountId='changed';if(opts.archiveChange)data.set(ARCH,JSON.stringify({revision:'changed',hidden:[]}));return JSON.stringify(opts.items??[item]);}};
 const start=chatSource.indexOf('  async function doSummarize()'),end=chatSource.indexOf("  btnDismiss.addEventListener('click', snooze);",start);
 const run=new Function('window','localStorage','location','URLSearchParams','rid','btnConfirm','overlay','sumToast','getProcessedCount','getInterval','getHistory',chatSource.slice(start,end)+'\nreturn doSummarize;');
 const summarize=run(window,localStorage,location,URLSearchParams,'A',btnConfirm,overlay,msg=>toasts.push(msg),()=>Number(data.get(C)||0),()=>20,()=>JSON.parse(data.get(H)));
 return {window,data,writes,requests,summarize,records:()=>JSON.parse(data.get(K)),toasts};
}
test('batch appends pending records and preserves original facts',()=>{const f=fixture();const result=f.window.MemoryRecall.appendPendingSummary('A',[item],{start:0,end:1});assert.equal(result.ok,true);assert.equal(f.records()[1].status,'pending');assert.deepEqual(f.records()[0],prior);});
test('identical batch retry does not write again',()=>{const f=fixture();const r=f.window.MemoryRecall;assert.equal(r.appendPendingSummary('A',[item],{start:0,end:1}).ok,true);const count=f.writes.length;assert.equal(r.appendPendingSummary('A',[item],{start:0,end:1}).duplicates,1);assert.equal(f.writes.length,count);});
test('malformed batch is atomic',()=>{const f=fixture();assert.equal(f.window.MemoryRecall.appendPendingSummary('A',[item,{content:''}],{start:0,end:1}).ok,false);assert.deepEqual(f.records(),[prior]);assert.equal(f.writes.length,0);});
test('actual handler persists pending memory and verified cursor',async()=>{const f=fixture();await f.summarize();assert.equal(f.data.get(C),'2');assert.equal(f.records()[1].status,'pending');assert.deepEqual(f.records()[0],prior);assert.equal(f.requests.length,1);});
test('actual handler excludes private and foreign messages before model request',async()=>{const f=fixture({history:[{role:'sent',text:'visible'},{role:'assistant',text:'PRIVATE',privateFromGroup:true},{role:'assistant',text:'FOREIGN',sourceRoleId:'B'}]});await f.summarize();const sent=JSON.stringify(f.requests[0].messages);assert.match(sent,/visible/);assert.doesNotMatch(sent,/PRIVATE|FOREIGN/);});
for(const opts of [{edit:true},{accountChange:true},{archiveChange:true},{drop:true},{raw:'{broken'},{items:[item,{content:''}]},{archive:'{broken'}]){
 test('handler rejects invalid or stale source '+JSON.stringify(opts),async()=>{const f=fixture(opts);const original=f.data.get(K);await f.summarize();assert.equal(f.data.has(C),false);assert.equal(f.data.get(K),original);});
}
test('full memory store is not evicted and cursor stays unchanged',async()=>{const f=fixture({records:Array.from({length:300},(_,i)=>({...prior,id:'old'+i}))});await f.summarize();assert.equal(f.records().length,300);assert.equal(f.data.has(C),false);});
test('dropped cursor write is recoverable without duplicate memory',async()=>{const f=fixture({dropCursor:true});await f.summarize();assert.equal(f.data.has(C),false);assert.equal(f.records().length,2);await f.summarize();assert.equal(f.records().length,2);assert.match(f.toasts.at(-1),/进度未确认/);});

test('actual automatic summary fails closed without a lock and leaves cursor and memory unchanged',async()=>{const f=fixture({noLock:true});await f.summarize();assert.deepEqual(f.records(),[prior]);assert.equal(f.data.has(C),false);assert.equal(f.writes.length,0);});
