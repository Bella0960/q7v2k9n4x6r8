import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../shared/js/phone/phone_storage.js', import.meta.url), 'utf8');
const K = 'chat_memories_A', B = 'chat_memories_B', ROOT = 'phone_data_v2';
const old = '[{"id":"old","status":"fixed","content":"retain"}]';
const other = '[{"id":"other"}]';
const legacy = JSON.stringify({A:{memories:{items:JSON.parse(old)},chat:{history:[{mid:'keep'}]}},B:{memories:{items:JSON.parse(other)}}});
const added = [{id:'new',content:'new'}];
function fixture(seed={}, options={}) {
  const data = new Map(), writes = [];
  const storage = {
    getItem(k) { if (k===options.readThrows) throw new Error('read unavailable'); return data.has(k)?data.get(k):null; },
    setItem(k,v) {
      writes.push(k);
      if(k===K && options.quota) { const e=new Error('quota');e.name='QuotaExceededError';throw e; }
      if(k===K && options.drop) return;
      data.set(k,String(v));
    },
    removeItem(k){data.delete(k);},get length(){return data.size;},key(i){return [...data.keys()][i];}
  };
  const quiet={warn(){},error(){},log(){}};
  const window={console:quiet,dispatchEvent(){},CustomEvent:function(){},localStorage:storage};
  vm.runInNewContext(source,{window,localStorage:storage,console:quiet});
  for(const [k,v] of Object.entries(seed)) data.set(k,v);
  writes.length=0;
  return {api:window.PhoneStorage.result,data,writes};
}
test('wrong primary shape cannot fall back or be overwritten',()=>{
  const f=fixture({[K]:'{}',[ROOT]:legacy});
  assert.equal(f.api.getMemories('A').error?.code,'CORRUPT_DATA');
  assert.equal(f.api.saveMemories('A',added).error?.code,'CORRUPT_DATA');
  assert.equal(f.data.get(K),'{}');assert.equal(f.data.get(ROOT),legacy);assert.equal(f.writes.length,0);
});
test('corrupt primary preserves original bytes',()=>{
  const f=fixture({[K]:'{broken',[ROOT]:legacy});
  assert.equal(f.api.saveMemories('A',added).error?.code,'CORRUPT_DATA');
  assert.equal(f.data.get(K),'{broken');assert.equal(f.writes.length,0);
});
test('primary unavailable is not a missing record',()=>{
  const f=fixture({[K]:old,[ROOT]:legacy},{readThrows:K});
  assert.equal(f.api.getMemories('A').error?.code,'DB_UNAVAILABLE');
  assert.equal(f.api.saveMemories('A',added).error?.code,'DB_UNAVAILABLE');
  assert.equal(f.data.get(K),old);assert.equal(f.writes.length,0);
});
test('legacy root unavailable with no primary prevents initialization',()=>{
  const f=fixture({[ROOT]:legacy},{readThrows:ROOT});
  assert.equal(f.api.getMemories('A').error?.code,'DB_UNAVAILABLE');
  assert.equal(f.api.saveMemories('A',added).error?.code,'DB_UNAVAILABLE');
  assert.equal(f.data.has(K),false);assert.equal(f.data.get(ROOT),legacy);
});
test('malformed legacy root prevents initialization',()=>{
  const f=fixture({[ROOT]:'{broken'});
  assert.equal(f.api.getMemories('A').error?.code,'CORRUPT_DATA');
  assert.equal(f.api.saveMemories('A',added).error?.code,'CORRUPT_DATA');
  assert.equal(f.writes.length,0);
});
test('malformed legacy items prevents initialization',()=>{
  const f=fixture({[ROOT]:'{"A":{"memories":{"items":{}}}}'});
  assert.equal(f.api.getMemories('A').error?.code,'CORRUPT_DATA');
  assert.equal(f.api.saveMemories('A',added).error?.code,'CORRUPT_DATA');
  assert.equal(f.writes.length,0);
});
test('bad outgoing list never becomes an empty array',()=>{
  const f=fixture({[K]:old});
  assert.equal(f.api.saveMemories('A',null).error?.code,'VALIDATION_FAILED');
  assert.equal(f.api.saveMemories('A',{}).error?.code,'VALIDATION_FAILED');
  assert.equal(f.data.get(K),old);assert.equal(f.writes.length,0);
});
test('invalid target never creates phantom keys',()=>{
  const f=fixture();
  for(const id of [null,undefined,'','  ',{},0]) {
    assert.equal(f.api.saveMemories(id,added).error?.code,'VALIDATION_FAILED');
  }
  assert.equal(f.writes.length,0);
});
test('dropped write preserves recovery copy and does not report success',()=>{
  const f=fixture({[ROOT]:legacy},{drop:true});
  assert.equal(f.api.saveMemories('A',added).error?.code,'DB_UNAVAILABLE');
  assert.equal(f.data.has(K),false);assert.equal(f.data.get(ROOT),legacy);
});
test('quota is surfaced and recovery copy preserved',()=>{
  const f=fixture({[ROOT]:legacy},{quota:true});
  assert.equal(f.api.saveMemories('A',added).error?.code,'QUOTA_EXCEEDED');
  assert.equal(f.data.has(K),false);assert.equal(f.data.get(ROOT),legacy);
});
test('valid legacy data migrates after readback while unrelated role and chat remain',()=>{
  const f=fixture({[ROOT]:legacy,[B]:other});
  assert.equal(f.api.getMemories('A').value[0].id,'old');
  const updated=[...f.api.getMemories('A').value,...added];
  assert.equal(f.api.saveMemories('A',updated).ok,true);
  assert.equal(JSON.parse(f.data.get(K)).length,2);
  const root=JSON.parse(f.data.get(ROOT));assert.equal(root.A.memories,undefined);
  assert.equal(root.A.chat.history[0].mid,'keep');assert.equal(root.B.memories.items[0].id,'other');
  assert.equal(f.data.get(B),other);
});
test('empty primary is authoritative and genuine missing records can be created',()=>{
  const f=fixture({[K]:'[]',[ROOT]:legacy});
  assert.equal(f.api.getMemories('A').value.length,0);
  assert.equal(f.api.saveMemories('C',added).ok,true);
  assert.equal(JSON.parse(f.data.get('chat_memories_C'))[0].id,'new');
});
test('numeric legacy role id remains compatible',()=>{
  const f=fixture();assert.equal(f.api.saveMemories(123,added).ok,true);
  assert.equal(f.api.getMemories(123).value[0].id,'new');
});
