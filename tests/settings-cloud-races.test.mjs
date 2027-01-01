import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync('settings/js/v9-real-bridge.js','utf8');
function start(client) {
  const nodes=new Map(),timers=[],notices=[];
  const document={getElementById(id){
    if(!nodes.has(id)) nodes.set(id,{id,value:'',style:{},classList:{toggle(k,v){this[k]=v;}}});
    return nodes.get(id);
  }};
  const global={__MAO_ACCOUNT_SCOPE__:{ready:true,maskId:'first'}};
  const api={document,global,cloudClient:()=>client,toast:(_,s)=>notices.push(s),setTimeout:f=>timers.push(f)};
  vm.runInNewContext(source.slice(source.indexOf('  var pairingRequest'),source.indexOf('  function disconnectCloud'))+
    source.slice(source.indexOf('  function rsTime'),source.indexOf('  function rsBuild')),api);
  return {...api,el:document.getElementById,timers,notices};
}

test('two requests share one pairing token and preserve its exact bytes until expiry',async()=>{
  let calls=0;
  const token='Ab-_'+'7'.repeat(39);
  const ui=start({createDevicePairingToken:async()=>{calls++;return {pairingToken:token,ttlMs:60000};}});
  await Promise.all([ui.requestPairingCode(ui.document),ui.requestPairingCode(ui.document)]);
  assert.equal(calls,1);
  for(const suffix of ['','Sub']){
    assert.equal(ui.el('pairCode'+suffix).textContent,token);
    assert.ok(ui.el('pairBox'+suffix).classList.show);
  }
  ui.global.__MAO_ACCOUNT_SCOPE__.maskId='second';
  ui.timers[0]();
  assert.equal(ui.el('pairCode').textContent,'');
});

test('stale A cannot populate B, saves preserve midnight and secondary windows',async()=>{
  const pending={},writes=[];
  const ui=start({getCharacterSchedule:id=>new Promise(resolve=>pending[id]=resolve),
    setCharacterSchedule:async(id,tz,schedule)=>{writes.push({id,tz,schedule});return {configured:true,schedule};}});
  const role=ui.el('rsRole');
  role.value='A';const a=ui.rsLoad();await Promise.resolve();
  role.value='B';const b=ui.rsLoad();await Promise.resolve();
  assert.equal(ui.el('rsSave').disabled,true);
  await ui.rsSave();assert.equal(writes.length,0);
  const extra={startMinute:500,endMinute:550};
  pending.B({configured:true,timeZone:'Asia/Shanghai',schedule:{
    active:[{startMinute:0,endMinute:1440}],busy:[{startMinute:60,endMinute:75},extra],
    asleep:[{startMinute:1320,endMinute:420}],away:true}});
  await b;
  pending.A({configured:false,schedule:null});await a;
  assert.equal(ui.el('rsActiveStart').value,'00:00');
  assert.equal(ui.el('rsActiveEnd').value,'24:00');
  assert.equal(ui.el('rsBusyEnd').value,'01:15');
  assert.equal(ui.el('rsAsleepStart').value,'22:00');
  await Promise.all([ui.rsSave(),ui.rsSave()]);
  assert.equal(writes.length,1);assert.equal(writes[0].id,'B');
  assert.equal(writes[0].schedule.busy[1],extra);
  assert.equal(writes[0].schedule.away,true);
  ui.global.__MAO_ACCOUNT_SCOPE__.maskId='second';
  await ui.rsSave();assert.equal(writes.length,1);
});

test('unreadable schedules cannot be saved as empty fields',async()=>{
  const ui=start({getCharacterSchedule:async()=>({configured:true,schedule:null})});
  ui.el('rsRole').value='role';await ui.rsLoad();
  assert.equal(ui.el('rsSave').disabled,true);
  assert.match(ui.el('rsState').textContent,/读取失败/);
});
