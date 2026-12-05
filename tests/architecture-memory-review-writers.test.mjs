import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const storageSource=read('shared/js/phone/phone_storage.js'),recallSource=read('shared/js/phone/memory_recall.js'),page=read('worldbook/memory/memory.html');
const K='chat_memories_A',H='chat_history_A',C='chat_summary_processed_A',ARCH='chat_memory_archive_v1_A';
const old=[1,2,3].map(i=>({id:'m'+i,content:'original '+i,status:'confirmed',category:'detail',sourceRoleId:'A',source:'manual'}));
const history=[{role:'sent',text:'visible',mid:'1'},{role:'assistant',text:'reply',mid:'2'},{role:'assistant',text:'PRIVATE',privateFromGroup:true,mid:'3'},{role:'assistant',text:'FOREIGN',sourceRoleId:'B',mid:'4'}];
const proposal={content:'candidate',category:'detail',importance:5};
function fixture(opts={}){
 const data=new Map(),writes=[],requests=[],alerts=[],buttons=new Map();
 const localStorage={getItem:k=>data.get(k)??null,setItem(k,v){writes.push(k);if(!(opts.drop&&k===K)&&!(opts.dropCursor&&k===C))data.set(k,String(v));},removeItem:k=>data.delete(k),get length(){return data.size;},key:i=>[...data.keys()][i]};
 const quiet={warn(){},error(){},log(){}},window={localStorage,console:quiet,dispatchEvent(){},CustomEvent:function(){},__MAO_ACCOUNT_SCOPE__:{ready:true,accountId:'fixture'}};
 new Function('window','localStorage','console',storageSource)(window,localStorage,quiet);new Function('window',recallSource)(window);
 if(!opts.noLock) window.navigator={locks:{request(_name,options,work){assert.equal(options.mode,'exclusive');return Promise.resolve().then(work);}}};
 new Function('window',read('shared/js/phone/chat-history-atomic.js'))(window);
 data.set(K,JSON.stringify(opts.records||old));data.set(H,JSON.stringify(history));data.set('ai_custom_characters',JSON.stringify([{id:'A'}]));if(opts.archive!=null)data.set(ARCH,opts.archive);
 writes.length=0;
 window.PhoneAPI={complete:async req=>{requests.push(req);if(opts.switchAccount)window.__MAO_ACCOUNT_SCOPE__.accountId='other';if(opts.editHistory)data.set(H,'[]');if(opts.editMemory)data.set(K,JSON.stringify([...old,{id:'external',content:'external'}]));return JSON.stringify(opts.items||[proposal]);}};
 const document={getElementById:id=>{if(!buttons.has(id))buttons.set(id,{disabled:false,textContent:'',innerHTML:'',addEventListener(n,fn){this.fn=fn;}});return buttons.get(id);}};
 const section=(a,b)=>page.slice(page.indexOf(a),page.indexOf(b,page.indexOf(a)));
 const code=section('    function revisionProtected','    function renderLib()')+section('    async function runSummary(','    // ---- 记忆工具 ----')+section('    function mergeEligible(','    // ---- 折叠卡片 ----');
 const run=new Function('window','localStorage','document','_storage','currentMemId','getAiConfig','getSelectedCats','CAT_LABEL','sumConfig','alert','refreshManual','renderLib','loadMemories',code+'\nreturn {runSummary,doMerge};');
 const api=run(window,localStorage,document,window.PhoneStorage,'A',()=>({apiKey:'fixture'}),()=>['detail'],{detail:'细节'},{},x=>alerts.push(x),()=>{},()=>{},id=>window.PhoneStorage.getMemories(id));
 return {window,data,writes,requests,alerts,buttons,api,records:()=>JSON.parse(data.get(K)),review:window.MemoryRecall.appendReviewCandidates};
}
test('manual summary appends only pending records with original data unchanged',async()=>{const f=fixture();await f.api.runSummary(history,true,4);assert.deepEqual(f.records().slice(0,3),old);assert.equal(f.records()[3].status,'pending');assert.equal(f.data.get(C),'4');assert.doesNotMatch(JSON.stringify(f.requests[0].messages),/PRIVATE|FOREIGN/);});
test('recent manual summary never advances chronological cursor',async()=>{const f=fixture();await f.api.runSummary(history.slice(-2),false);assert.equal(f.data.has(C),false);assert.equal(f.requests.length,0);await f.api.runSummary(history,false);assert.equal(f.records()[3].status,'pending');assert.equal(f.data.has(C),false);});
for(const opts of [{switchAccount:true},{editHistory:true},{drop:true},{archive:'{bad'},{items:[proposal,{content:''}]}])test('manual summary failure is non-destructive '+JSON.stringify(opts),async()=>{const f=fixture(opts);await f.api.runSummary(history,true,4);assert.deepEqual(f.records(),old);assert.equal(f.data.has(C),false);});
test('stale selected messages are not sent',async()=>{const f=fixture();await f.api.runSummary([{role:'sent',text:'other source'}],true,4);assert.equal(f.requests.length,0);assert.deepEqual(f.records(),old);});
test('cursor readback failure can retry without duplicate pending record',async()=>{const f=fixture({dropCursor:true});await f.api.runSummary(history,true,4);await f.api.runSummary(history,true,4);assert.equal(f.records().length,4);assert.equal(f.data.has(C),false);});
test('merge handler retains all original source records and adds pending proposal with IDs',async()=>{const f=fixture();await f.api.doMerge();await f.buttons.get('btnMergeConfirm').fn();assert.deepEqual(f.records().slice(0,3),old);assert.deepEqual(f.records()[3].sourceMemoryIds,['m1','m2','m3']);assert.equal(f.records()[3].status,'pending');});
test('merge rejects stale preview before calling model',async()=>{const f=fixture();await f.api.doMerge();f.data.set(K,JSON.stringify([...old,{id:'changed',content:'change'}]));await f.buttons.get('btnMergeConfirm').fn();assert.equal(f.requests.length,0);assert.equal(f.records()[3].id,'changed');});
test('merge refuses switched account or edited source',async()=>{for(const o of [{switchAccount:true},{editMemory:true}]){const f=fixture(o);await f.api.doMerge();await f.buttons.get('btnMergeConfirm').fn();assert.equal(f.records().some(m=>m.source==='merge-candidate'),false);}});
test('merge excludes foreign, private, protected and nonconfirmed source records',async()=>{for(const patch of [{sourceRoleId:'B'},{privateFromGroup:true},{source:'user-correction'},{status:'withdrawn'},{status:'fixed'}]){const f=fixture({records:[old[0],old[1],{...old[2],...patch}]});await f.api.doMerge();assert.equal(f.buttons.has('btnMergeConfirm'),false);assert.equal(f.requests.length,0);}});
test('direct merge writer validates provenance, capacity and exact retry',()=>{const f=fixture();const base={source:'merge-candidate',sourceMemoryIds:['m1','m2','m3'],isCurrent:()=>true};assert.equal(f.review('A',[proposal],{...base,sourceMemoryIds:['m1','m2','missing']}).ok,false);assert.equal(f.review('A',[proposal],base).added,1);assert.equal(f.review('A',[proposal],base).duplicates,1);assert.deepEqual(f.records().slice(0,3),old);const g=fixture({records:Array.from({length:300},(_,i)=>({...old[0],id:'m'+i}))});assert.equal(g.review('A',[proposal],base).reason,'capacity');assert.equal(g.writes.length,0);});

test('actual manual summary refuses unavailable lock and preserves original memory and cursor',async()=>{const f=fixture({noLock:true});await f.api.runSummary(history,true,4);assert.deepEqual(f.records(),old);assert.equal(f.data.has(C),false);assert.equal(f.writes.length,0);});
test('actual merge refuses unavailable lock without deleting source records',async()=>{const f=fixture({noLock:true});await f.api.doMerge();await f.buttons.get('btnMergeConfirm').fn();assert.deepEqual(f.records(),old);assert.equal(f.writes.length,0);});
