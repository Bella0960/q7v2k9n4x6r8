import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {runInNewContext} from 'node:vm';import {webcrypto} from 'node:crypto';
const source=readFileSync(new URL('../shared/js/cloud-push-client.js',import.meta.url),'utf8');
test('foreground role presence has no hidden renew timer or requests and stops on route exit',async()=>{
  const values=new Map([['cloud_device_v1',JSON.stringify({deviceId:'synthetic-device',secret:'s'.repeat(40)})]]),events=[],docEvents=new Map(),winEvents=new Map(),timers=new Map();let next=0,active=true;
  const document={currentScript:{src:'https://fixture.test/shared/js/cloud-push-client.js'},visibilityState:'visible',addEventListener(k,f){docEvents.set(k,f);},removeEventListener(k){docEvents.delete(k);}};
  const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k),get length(){return values.size;},key:i=>[...values.keys()][i]};
  const fetch=async(path)=>{events.push(path);return {ok:true,json:async()=>path==='/api/presence/config'?{ok:true,heartbeatTtlMs:9000,leaseDurationMs:12000}:{ok:true}};};
  const window={document,navigator:{},crypto:webcrypto,AbortController,__MAO_ACCOUNT_SCOPE__:{ready:true,accountId:'MAO-ABCDEFGHIJKL',role:'user'},addEventListener(k,f){winEvents.set(k,f);},removeEventListener(k){winEvents.delete(k);},setInterval(fn){timers.set(++next,fn);return next;},clearInterval(id){timers.delete(id);}};
  runInNewContext(source,{window,document,navigator:window.navigator,localStorage:storage,URL,fetch,console:{warn(){}}});
  const flush=()=>new Promise(r=>setImmediate(r));const manager=await window.MaomaoCloud.startCharacterPresence('role',()=>active);await flush();assert.equal(timers.size,1);assert.deepEqual(events,['/api/presence/config','/api/presence/heartbeat','/api/characters/role/lease']);
  const previous=[...timers.values()][0];document.visibilityState='hidden';docEvents.get('visibilitychange')();assert.equal(timers.size,0);previous();winEvents.get('online')();await flush();assert.equal(events.length,3);
  document.visibilityState='visible';docEvents.get('visibilitychange')();await flush();assert.equal(timers.size,1);assert.equal(events.length,5);
  active=false;const last=[...timers.values()][0];manager.stop();last();await flush();assert.equal(timers.size,0);assert.equal(events.length,5);
});
