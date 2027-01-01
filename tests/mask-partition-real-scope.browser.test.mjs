// Synthetic identities only. Prove the same browser's real storage partitions
// and explicit switching; no deployment, no credentials, no model generation.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium,webkit} from 'playwright';
const runtime=readFileSync(new URL('../shared/js/mao-account-scope.js',import.meta.url),'utf8');
const sw=readFileSync(new URL('../sw.js',import.meta.url),'utf8');
const helperStart=sw.indexOf('const MASK_PUSH_WIRE='),helperEnd=sw.indexOf('function pushTargetUrl(');
const capStart=sw.indexOf('self.addEventListener(\'message\', event => {'),capEnd=sw.indexOf('// Retry only idempotent',capStart);
assert.ok(helperStart>=0&&helperEnd>helperStart&&capStart>=0&&capEnd>capStart);
const testWorker=sw.slice(helperStart,helperEnd)+sw.slice(capStart,capEnd)+
 "\nself.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));self.addEventListener('message',e=>{if(e.data?.type==='FIXTURE_ROUTE')e.waitUntil((async()=>{const r=await readMaskPushRouting(e.data.account,'user');e.ports[0].postMessage({state:r?.state||'none',activeId:r?.activeId||null,legacy:await pushRoleMatchesMask('same_role',r),wire:await pushRoleMatchesMask(await pushMaskWire('next_mask','same_role'),r)});})());});";

const account='MAO-MASKSCOPE000001',p='__mao_account_v1__'+account+'__',P=p+p;
let navFence=null;
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname;
 res.setHeader('Cache-Control','no-store');
 if(path==='/seed'){res.setHeader('Content-Type','text/html');return res.end('<html><body>seed</body></html>');}
 if(path==='/api/accounts/me'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({ok:true,account:{id:account,role:'user',status:'active'}}));}
 if(path==='/fixture-worker.js'){res.setHeader('Content-Type','application/javascript');return res.end(testWorker);}
 if(path==='/shared/js/mao-account-scope.js'){res.setHeader('Content-Type','application/javascript');return res.end(runtime);}
 if(path==='/chat/v21/home.html'&&navFence)await navFence;
 if(path==='/app'||path==='/chat/v21/home.html'){res.setHeader('Content-Type','text/html');return res.end('<html><head><meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><meta name="mao-storage-generation" content="dual-v1"><script src="/shared/js/mao-account-scope.js?v=5"></script></head><body>protected</body></html>');}
 res.statusCode=404;res.end();
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
async function switchWithAssertions(page,action){let release;navFence=new Promise(r=>{release=r});try{await page.evaluate(action);}finally{release();navFence=null;}}
const ready=(page,id)=>page.waitForFunction(id=>window.__MAO_ACCOUNT_SCOPE__?.ready===true&&window.__MAO_ACCOUNT_SCOPE__.maskId===id,id);
try{for(const [name,type] of [['chromium',chromium],['webkit',webkit]]){
 const dir=mkdtempSync(join(tmpdir(),'mao-mask-switch-'));const ctx=await type.launchPersistentContext(dir);const page=await ctx.newPage();
 try{
  await page.goto(origin+'/seed');
  await page.evaluate(P=>{localStorage.setItem(P+'user_masks',JSON.stringify([{id:'default_mask'},{id:'next_mask'}]));localStorage.setItem(P+'active_mask_id','default_mask');localStorage.setItem(P+'myProfile','old-profile');localStorage.setItem(P+'chat_history_same','old-history');},P);
  await page.goto(origin+'/app');await ready(page,null);
  await page.evaluate(async()=>{await navigator.serviceWorker.register('/fixture-worker.js',{scope:'/'});await navigator.serviceWorker.ready;});
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  const routing=()=>page.evaluate(account=>new Promise((resolve,reject)=>{const channel=new MessageChannel();const timeout=setTimeout(()=>reject(Error('SW routing timeout')),5000);channel.port1.onmessage=e=>{clearTimeout(timeout);channel.port1.close();resolve(e.data);};navigator.serviceWorker.controller.postMessage({type:'FIXTURE_ROUTE',account},[channel.port2]);}),account);
  assert.deepEqual(await routing(),{state:'none',activeId:null,legacy:true,wire:false});

  const seed=await page.evaluate(async()=>{
   const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('media',1);r.onupgradeneeded=()=>r.result.createObjectStore('photos');r.onsuccess=()=>resolve(r.result);r.onerror=reject});
   await new Promise((resolve,reject)=>{const t=db.transaction('photos','readwrite');t.objectStore('photos').put('old-photo','same');t.oncomplete=resolve;t.onerror=reject});db.close();
   const c=await caches.open('media');await c.put(new Request(location.origin+'/image'),new Response('old-image'));
   return [localStorage.getItem('myProfile'),localStorage.getItem('chat_history_same')];
  });assert.deepEqual(seed,['old-profile','old-history']);
  const oldTab=await ctx.newPage();await oldTab.goto(origin+'/app');await ready(oldTab,null);
  await switchWithAssertions(page,async()=>{const scope=window.__MAO_ACCOUNT_SCOPE__;if(await scope.switchMaskPartition('next_mask','default_mask',null)!==false)throw Error('missing owner accepted');if(!await scope.switchMaskPartition('next_mask','default_mask','default_mask'))throw Error('switch failed');if(scope.ready)throw Error('old scope still ready');try{localStorage.setItem('chat_history_same','late');throw Error('late write succeeded')}catch(e){if(e.message==='late write succeeded')throw e;}});
  await ready(page,'next_mask');await ready(oldTab,'next_mask');
  assert.deepEqual(await routing(),{state:'active',activeId:'next_mask',legacy:false,wire:true});
  const empty=await page.evaluate(async()=>({history:localStorage.getItem('chat_history_same'),profile:localStorage.getItem('myProfile'),dbNames:(await indexedDB.databases()).map(x=>x.name),caches:await caches.keys(),keys:Object.keys(localStorage)}));
  assert.deepEqual(empty,{history:null,profile:null,dbNames:[],caches:[],keys:[]});
  const scopedKeys=await page.evaluate(P=>{const scope=window.__MAO_ACCOUNT_SCOPE__,key='chat_history_same',own=P+'__mao_mask_v1__9_next_mask__'+key;return [scope.storageEventKey(key),scope.decodeStorageEventKey(own),scope.decodeStorageEventKey(P+key),scope.decodeStorageEventKey(P+'__mao_mask_v1__12_default_mask__'+key),scope.decodeStorageEventKey(null),scope.storageEventKey('__mao_mask_partition_v1__')];},P);
  assert.deepEqual(scopedKeys,[P+'__mao_mask_v1__9_next_mask__chat_history_same','chat_history_same','','','',null]);

  await page.evaluate(async()=>{localStorage.setItem('chat_history_same','new-history');localStorage.setItem('myProfile','new-profile');const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('media',1);r.onupgradeneeded=()=>r.result.createObjectStore('photos');r.onsuccess=()=>resolve(r.result);r.onerror=reject});await new Promise((resolve,reject)=>{const t=db.transaction('photos','readwrite');t.objectStore('photos').put('new-photo','same');t.oncomplete=resolve;t.onerror=reject});db.close();const c=await caches.open('media');await c.put(new Request(location.origin+'/image'),new Response('new-image'));});
  await switchWithAssertions(page,async()=>{if(!await window.__MAO_ACCOUNT_SCOPE__.switchMaskPartition('default_mask','next_mask'))throw Error('return failed')});
  await ready(page,'default_mask');await ready(oldTab,'default_mask');
  assert.deepEqual(await routing(),{state:'active',activeId:'default_mask',legacy:true,wire:false});
  const restored=await page.evaluate(async()=>{const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('media',1);r.onsuccess=()=>resolve(r.result);r.onerror=reject});const photo=await new Promise((resolve,reject)=>{const r=db.transaction('photos').objectStore('photos').get('same');r.onsuccess=()=>resolve(r.result);r.onerror=reject});db.close();const c=await caches.open('media');return [localStorage.getItem('myProfile'),localStorage.getItem('chat_history_same'),photo,await(await c.match(new Request(location.origin+'/image'))).text()];});
  assert.deepEqual(restored,['old-profile','old-history','old-photo','old-image']);
  assert.equal(await oldTab.evaluate(()=>localStorage.getItem('chat_history_same')),'old-history');
  await switchWithAssertions(page,async()=>{if(!await window.__MAO_ACCOUNT_SCOPE__.switchMaskPartition('next_mask','default_mask'))throw Error('switch again failed')});await ready(page,'next_mask');
  assert.deepEqual(await page.evaluate(()=>[localStorage.getItem('myProfile'),localStorage.getItem('chat_history_same')]),['new-profile','new-history']);
  console.log('PASS '+name+' physical dual-generation mask switch, empty new scope, two-tab restart, original profile/chat/IDB/cache restored, new identity retained');
 }finally{await ctx.close();rmSync(dir,{recursive:true,force:true});}
}}finally{await new Promise(resolve=>{server.close(resolve);server.closeAllConnections?.()});}
