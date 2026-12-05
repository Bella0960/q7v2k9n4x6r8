import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const phoneSource = readFileSync(new URL('../shared/js/phone/phone_storage.js', import.meta.url), 'utf8');
const recallSource = readFileSync(new URL('../shared/js/phone/memory_recall.js', import.meta.url), 'utf8');
const KEY = 'chat_memories_r1';
const ROOT = 'phone_data_v2';
const oldItem = {id:'old',content:'原有长期记忆',status:'fixed'};
const initial = JSON.stringify([oldItem]);
const legacy = JSON.stringify({r1:{memories:{items:[oldItem]},chat:{history:[]}}});

function execute({entries=[],failKey=null,dropWrite=false,withoutAdapter=false,content='新增一条记忆'}={}) {
  const data = new Map();
  let failures=0, writes=0;
  const storage = {
    getItem(key) {
      if (key===failKey && failures>0) { failures--; throw new Error('transient read failure'); }
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key,value) { writes++; if (!dropWrite) data.set(key,String(value)); },
    removeItem(key) { data.delete(key); },
    get length() { return data.size; },
    key(index) { return [...data.keys()][index]; }
  };
  const quiet = {warn(){},error(){},log(){}};
  const window = {console:quiet,dispatchEvent(){},CustomEvent:function(){},Date,Set,localStorage:storage};
  const context = vm.createContext({window,localStorage:storage,console:quiet});
  if (!withoutAdapter) vm.runInContext(phoneSource,context);
  // Inject failures after startup compaction, so they exercise the mutation itself.
  for (const [key,value] of entries) data.set(key,value);
  failures=failKey?1:0; writes=0;
  vm.runInContext(recallSource,context);
  const result=window.MemoryRecall.upsertMemory('r1',{content});
  return {result,data,writes};
}

test('transient primary read failure must not erase fixed memory',()=>{
  const x=execute({entries:[[KEY,initial]],failKey:KEY});
  assert.equal(x.result.ok,false); assert.equal(x.result.reason,'read-failed');
  assert.equal(x.data.get(KEY),initial); assert.equal(x.writes,0);
});
for (const bytes of ['{broken','{}']) {
  test('invalid primary is preserved: '+bytes,()=>{
    const x=execute({entries:[[KEY,bytes]]});
    assert.equal(x.result.ok,false); assert.equal(x.data.get(KEY),bytes); assert.equal(x.writes,0);
  });
}
test('legacy root read failure cannot initialize an empty primary',()=>{
  const x=execute({entries:[[ROOT,legacy]],failKey:ROOT});
  assert.equal(x.result.ok,false); assert.equal(x.data.has(KEY),false);
  assert.equal(x.data.get(ROOT),legacy); assert.equal(x.writes,0);
});
for (const bytes of ['{broken',JSON.stringify({r1:{memories:{items:{}}}})]) {
  test('invalid legacy root is preserved: '+bytes,()=>{
    const x=execute({entries:[[ROOT,bytes]]});
    assert.equal(x.result.ok,false); assert.equal(x.data.has(KEY),false);
    assert.equal(x.data.get(ROOT),bytes); assert.equal(x.writes,0);
  });
}
test('normal update retains old fixed memory',()=>{
  const x=execute({entries:[[KEY,initial]]});
  assert.equal(x.result.ok,true); const records=JSON.parse(x.data.get(KEY));
  assert.equal(records.length,2); assert.equal(records[0].id,'old');
});
test('legacy migration retains memories and unrelated chat data',()=>{
  const x=execute({entries:[[ROOT,legacy]]});
  assert.equal(x.result.ok,true); assert.equal(JSON.parse(x.data.get(KEY)).length,2);
  assert.equal(JSON.parse(x.data.get(ROOT)).r1.chat.history.length,0);
});
test('genuinely missing records may initialize',()=>{
  const x=execute(); assert.equal(x.result.ok,true); assert.equal(JSON.parse(x.data.get(KEY)).length,1);
});
test('duplicate reinforcement does not create another entry',()=>{
  const x=execute({entries:[[KEY,initial]],content:oldItem.content});
  assert.equal(x.result.ok,true); assert.equal(x.result.duplicate,true);
  assert.equal(JSON.parse(x.data.get(KEY)).length,1);
});
test('direct legacy storage must not report a silently dropped write as success',()=>{
  const x=execute({withoutAdapter:true,dropWrite:true});
  assert.equal(x.result.ok,false); assert.equal(x.data.has(KEY),false);
});
test('other role data is untouched',()=>{
  const x=execute({entries:[[KEY,initial],['chat_memories_r2',initial]]});
  assert.equal(x.result.ok,true); assert.equal(x.data.get('chat_memories_r2'),initial);
});
