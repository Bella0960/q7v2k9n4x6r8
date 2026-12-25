import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const raw=readFileSync(new URL('../memory-space/js/memory-business.js',import.meta.url),'utf8');
const start=raw.indexOf('  function init(){'),end=raw.indexOf('  function persist(kind)',start);
assert.ok(start>=0&&end>start);
const init=new Function('query','roster','current','failId',`
let requestedUnavailable=false,data={roles:{},active:'',config:{}},hits=[];
const scope={roles:()=>roster},PhoneStorage={getCurrentContactId:()=>current};
const location={search:query},settings=()=>({}),fields={},say=()=>{},load=id=>{hits.push(id);if(id===failId)throw Error();return {id}};
${raw.slice(start,end)}
init();return {active:data.active,requestedUnavailable,hits};`);
const roster=[{id:'one',name:'甲'},{id:'two',name:'乙'}];
test('stale, empty and removed deep links must not load another role archive',()=>{
  for(const query of ['?id=deleted','?id=','?id=__proto__'])assert.deepEqual(init(query,roster,'one'),{active:'',requestedUnavailable:true,hits:[]});
});
test('valid selected role remains authoritative and ordinary desktop retains current-role fallback',()=>{
  assert.deepEqual(init('?id=two',roster,'one'),{active:'two',requestedUnavailable:false,hits:['two']});
  assert.deepEqual(init('',roster,'one'),{active:'one',requestedUnavailable:false,hits:['one']});
  assert.deepEqual(init('',roster,'missing'),{active:'one',requestedUnavailable:false,hits:['one']});
});
test('a role load failure does not fall through to a different personal archive',()=>{
  assert.deepEqual(init('?id=two',roster,'one','two'),{active:'',requestedUnavailable:true,hits:['two']});
});
