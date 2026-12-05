import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const sources=['shared/js/phone/phone_storage.js','shared/js/phone/storage/repository.js','shared/js/phone/storage/memory-repository.js','shared/js/phone/memory_recall.js'].map(read);
const K='chat_memories_A',ROOT='phone_data_v2';
const old={id:'old',content:'original',status:'confirmed',sourceRoleId:'A',revision:1},newer={id:'new',content:'other page'};
function fixture(seed={[K]:JSON.stringify([old])},opts={}){
 const data=new Map(Object.entries(seed)),writes=[];let reads=0;
 const localStorage={getItem(k){if(k===K){reads++;if(opts.changeAt===reads)data.set(K,JSON.stringify([old,newer]));}return data.get(k)??null;},setItem(k,v){writes.push(k);data.set(k,String(v));},removeItem(k){data.delete(k);},get length(){return data.size;},key:i=>[...data.keys()][i]};
 const quiet={warn(){},error(){},log(){}},window={localStorage,console:quiet,dispatchEvent(){},CustomEvent:function(){}};
 for(const source of sources)new Function('window','localStorage','console',source)(window,localStorage,quiet);
 writes.length=0;reads=0;
 return {storage:window.PhoneStorage,repo:new window.PhoneStorage.MemoryRepository(),recall:window.MemoryRecall,data,writes,records:()=>JSON.parse(data.get(K))};
}
test('both memory save interfaces reject stale caller snapshots',()=>{const f=fixture();const baseline=JSON.stringify([old]);f.data.set(K,JSON.stringify([old,newer]));assert.equal(f.storage.saveMemories('A',[],baseline),false);assert.equal(f.storage.result.saveMemories('A',[],baseline).error.code,'CONFLICT');assert.deepEqual(f.records(),[old,newer]);assert.equal(f.writes.length,0);});
test('result writer rechecks primary immediately before write',()=>{const f=fixture(undefined,{changeAt:2});assert.equal(f.storage.result.saveMemories('A',[],JSON.stringify([old])).error.code,'CONFLICT');assert.deepEqual(f.records(),[old,newer]);});
test('legacy writer rechecks primary before write',()=>{const f=fixture(undefined,{changeAt:2});assert.equal(f.storage.saveMemories('A',[],JSON.stringify([old])),false);assert.deepEqual(f.records(),[old,newer]);});
test('legacy recovery source changed since caller read cannot be overwritten',()=>{const f=fixture({[ROOT]:JSON.stringify({A:{memories:{items:[old,newer]}}})});assert.equal(f.storage.result.saveMemories('A',[],JSON.stringify([old])).error.code,'CONFLICT');assert.equal(f.storage.saveMemories('A',[],JSON.stringify([old])),false);assert.equal(f.data.has(K),false);});
for(const op of ['update','saveMemory','removeMemory','migrate','import'])test('repository '+op+' rejects stale full-array snapshot',()=>{const f=fixture();const original=f.repo.save.bind(f.repo);f.repo.save=(id,list,expected)=>{f.data.set(K,JSON.stringify([old,newer]));return original(id,list,expected);};let result;
 if(op==='update')result=f.repo.update('A','old',{content:'updated'},1);
 if(op==='saveMemory')result=f.repo.saveMemory('A',{id:'candidate',content:'candidate'});
 if(op==='removeMemory')result=f.repo.removeMemory('A','old');
 if(op==='migrate')result=f.repo.migrate('A');
 if(op==='import')result=f.repo.import('A',[{id:'candidate'}],false);
 assert.equal(result.error.code,'CONFLICT');assert.deepEqual(f.records(),[old,newer]);});
test('ordinary compatible writes still work with fresh snapshots',()=>{const f=fixture();assert.equal(f.storage.result.saveMemories('A',[old,newer],JSON.stringify([old])).ok,true);assert.equal(f.repo.update('A','old',{content:'changed'},1).ok,true);assert.equal(f.records()[1].id,'new');});
test('recall append rejects concurrent change between source read and write',()=>{const f=fixture();const save=f.storage.saveMemories;f.storage.saveMemories=(id,list,expected)=>{f.data.set(K,JSON.stringify([old,newer]));return save(id,list,expected);};assert.equal(f.recall.upsertMemory('A',{content:'different memory'}).ok,false);assert.deepEqual(f.records(),[old,newer]);});
test('repository merge preserves ordinary records without IDs',()=>{const f=fixture({[K]:JSON.stringify(['legacy text',{content:'idless'},old])});assert.equal(f.repo.import('A',[newer],false).ok,true);assert.deepEqual(f.records().slice(0,2),['legacy text',{content:'idless'}]);});

test('legacy and result raw memory writes use the domain validation and retain ordinary key behavior',()=>{
 const f=fixture();
 assert.equal(f.storage.rawSet(K,'{"broken":true}'),false);
 assert.equal(f.storage.result.rawSet(K,'[broken').error.code,'VALIDATION_FAILED');
 assert.equal(f.storage.rawSet(K,JSON.stringify([old,newer]),JSON.stringify([old])),true);
 assert.equal(f.storage.result.rawSet(K,[],JSON.stringify([old])).error.code,'CONFLICT');
 assert.equal(f.storage.rawSet(K,[],JSON.stringify([old])),false);
 assert.deepEqual(f.records(),[old,newer]);
 assert.equal(f.storage.rawSet('ordinary','text'),true);
 assert.equal(f.storage.result.rawSet('ordinary',{ok:true}).ok,true);
 assert.equal(f.storage.result.rawRemove('ordinary').ok,true);
});
test('raw setters cannot overwrite corrupt primary bytes or discard protected revision records',()=>{
 const corrupt=fixture({[K]:'{"broken":true}'});
 assert.equal(corrupt.storage.rawSet(K,[]),false);
 assert.equal(corrupt.storage.result.rawSet(K,[]).error.code,'CORRUPT_DATA');
 assert.equal(corrupt.data.get(K),'{"broken":true}');
 const superseded={...old,status:'superseded-confirmed'},revision={id:'r',status:'confirmed',source:'user-correction',sourceRoleId:'A',sourceMemoryIds:['old'],content:'replacement'};
 const f=fixture({[K]:JSON.stringify([superseded,revision])});
 assert.equal(f.storage.rawSet(K,[]),false);
 assert.equal(f.storage.result.rawSet(K,[old]).error.code,'CONFLICT');
 assert.deepEqual(f.records(),[superseded,revision]);
});
test('raw removal cannot reveal a stale legacy fallback; domain clear remains available',()=>{
 const f=fixture({[K]:JSON.stringify([old]),[ROOT]:JSON.stringify({A:{memories:{items:[newer]}}})});
 f.storage.rawRemove(K);
 assert.equal(f.storage.result.rawRemove(K).error.code,'CONFLICT');
 assert.deepEqual(f.records(),[old]);
 assert.equal(f.repo.clearScope('A').ok,true);
 assert.deepEqual(f.records(),[]);
 assert.equal(f.storage.getMemories('A').length,0);
 assert.deepEqual(JSON.parse(f.data.get(ROOT)).A.memories.items,[newer]);
});
test('whole-scope repository removal refuses a change after reading the source',()=>{
 const f=fixture(),save=f.storage.result.saveMemories;
 f.storage.result.saveMemories=(id,list,expected)=>{f.data.set(K,JSON.stringify([old,newer]));return save(id,list,expected);};
 assert.equal(f.repo.clearScope('A').error.code,'CONFLICT');
 assert.deepEqual(f.records(),[old,newer]);
});
