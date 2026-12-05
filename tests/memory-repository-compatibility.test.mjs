import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const phoneSource=readFileSync(new URL('../shared/js/phone/phone_storage.js',import.meta.url),'utf8');
const baseSource=readFileSync(new URL('../shared/js/phone/storage/repository.js',import.meta.url),'utf8');
const memorySource=readFileSync(new URL('../shared/js/phone/storage/memory-repository.js',import.meta.url),'utf8');
const K='chat_memories_A', ROOT='phone_data_v2', B='chat_memories_B';
const prior={id:'keep',content:'fixed memory',status:'fixed',custom:{flag:true}};
const priorBytes=JSON.stringify([prior]), other='[{"id":"other"}]';
const legacy=JSON.stringify({A:{memories:{items:[prior]},chat:{history:[{mid:'stay'}]}},B:{memories:{items:[{id:'other'}]}}});
function fixture(seed={},options={}) {
  const data=new Map(),writes=[];
  const storage={
    getItem(k){if(k===options.readThrows)throw new Error('unavailable');return data.has(k)?data.get(k):null;},
    setItem(k,v){writes.push(k);if(!(k===K&&options.drop))data.set(k,String(v));},
    removeItem(k){data.delete(k);},get length(){return data.size;},key(i){return [...data.keys()][i];}
  };
  const quiet={warn(){},error(){},log(){}},window={console:quiet,localStorage:storage,dispatchEvent(){},CustomEvent:function(){}};
  const ctx=vm.createContext({window,localStorage:storage,console:quiet});
  for(const src of [phoneSource,baseSource,memorySource])vm.runInContext(src,ctx);
  for(const [k,v] of Object.entries(seed))data.set(k,v);
  writes.length=0;
  return {repo:new window.PhoneStorage.MemoryRepository(),make:(adapter)=>new window.PhoneStorage.MemoryRepository(adapter),data,writes};
}
test('repository reads real legacy memory rather than an empty list',()=>{
  const f=fixture({[ROOT]:legacy});
  assert.equal(f.repo.list('A').value[0]?.id,'keep');
});
test('repository append preserves old legacy entries and unknown fields',()=>{
  const f=fixture({[ROOT]:legacy,[B]:other});
  assert.equal(f.repo.saveMemory('A',{id:'new',content:'new'}).ok,true);
  const records=JSON.parse(f.data.get(K));
  assert.equal(records.length,2);assert.equal(records[0].custom.flag,true);
  assert.equal(JSON.parse(f.data.get(ROOT)).A.chat.history[0].mid,'stay');
  assert.equal(f.data.get(B),other);
});
test('repository invalid list never becomes destructive empty list',()=>{
  const f=fixture({[K]:priorBytes});
  assert.equal(f.repo.save('A',null).error?.code,'VALIDATION_FAILED');
  assert.equal(f.data.get(K),priorBytes);assert.equal(f.writes.length,0);
});
test('repository overwrite and import cannot overwrite corrupt primary',()=>{
  const f=fixture({[K]:'{broken',[ROOT]:legacy});
  assert.equal(f.repo.import('A',[{id:'new'}],true).error?.code,'CORRUPT_DATA');
  assert.equal(f.data.get(K),'{broken');assert.equal(f.writes.length,0);
});
test('repository append refuses unreadable legacy root',()=>{
  const f=fixture({[ROOT]:legacy},{readThrows:ROOT});
  assert.equal(f.repo.saveMemory('A',{id:'new'}).error?.code,'DB_UNAVAILABLE');
  assert.equal(f.data.has(K),false);assert.equal(f.data.get(ROOT),legacy);
});
test('repository reports dropped write without deleting legacy',()=>{
  const f=fixture({[ROOT]:legacy},{drop:true});
  assert.equal(f.repo.saveMemory('A',{id:'new'}).error?.code,'DB_UNAVAILABLE');
  assert.equal(f.data.get(ROOT),legacy);assert.equal(f.data.has(K),false);
});
test('explicit clear uses authoritative empty domain and cannot revive legacy data',()=>{
  const f=fixture({[K]:priorBytes,[ROOT]:legacy,[B]:other});
  assert.equal(f.repo.clearScope('A').ok,true);
  assert.equal(f.data.get(K),'[]');
  assert.equal(f.repo.list('A').value.length,0);
  assert.equal(JSON.parse(f.data.get(ROOT)).A.chat.history[0].mid,'stay');
  assert.equal(f.data.get(B),other);
});
test('explicit clear on unreadable primary cannot destroy data',()=>{
  const f=fixture({[K]:priorBytes},{readThrows:K});
  assert.equal(f.repo.clearScope('A').error?.code,'DB_UNAVAILABLE');
  assert.equal(f.data.get(K),priorBytes);
});
test('repository normal revision checks remain active',()=>{
  const f=fixture({[K]:JSON.stringify([{...prior,revision:2}])});
  assert.equal(f.repo.update('A','keep',{content:'bad'},1).error?.code,'CONFLICT');
  assert.equal(f.repo.update('A','keep',{content:'updated'},2).ok,true);
  const record=JSON.parse(f.data.get(K))[0];
  assert.equal(record.revision,3);assert.equal(record.custom.flag,true);
});
test('injected raw adapters remain compatible and verify writes',()=>{
  const f=fixture();let bytes=priorBytes,drop=false;
  const adapter={rawGet(){return {ok:true,value:JSON.parse(bytes)};},rawSet(k,list){if(!drop)bytes=JSON.stringify(list);return {ok:true};}};
  const repo=f.make(adapter);
  assert.equal(repo.save('A',[prior,{id:'new'}]).ok,true);
  drop=true;assert.equal(repo.save('A',[]).error?.code,'DB_UNAVAILABLE');
  assert.equal(JSON.parse(bytes).length,2);
});
test('invalid role ids cannot create a phantom domain',()=>{
  const f=fixture();
  for(const id of [{},'  ',null,0])assert.equal(f.repo.save(id,[prior]).error?.code,'VALIDATION_FAILED');
  assert.equal(f.writes.length,0);
});
