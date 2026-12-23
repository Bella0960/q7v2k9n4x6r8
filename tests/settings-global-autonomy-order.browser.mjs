import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit';const browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));const server=await startPwaBuiltServer();
const origin=server.origin;const writeOrder=[];let remote=false, statusGate=null, putGate=null, statusSeen=false, putSeen=false, failNext=false;
const defer=()=>{let release;return {promise:new Promise(r=>release=r),release:()=>release()};};
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
 await ctx.route('**/*',async route=>{
   const u=new URL(route.request().url()); if(u.origin!==origin)return route.abort();
   if(u.pathname.endsWith('/cloud-push-client.js'))return route.fulfill({contentType:'application/javascript',body:`window.MaomaoCloud={getStatus(){return fetch('/fixture/status').then(r=>r.json())},getGlobalAutonomy(){return fetch('/fixture/autonomy').then(r=>r.json())},setGlobalAutonomy(enabled){return fetch('/fixture/autonomy',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({enabled})}).then(async r=>{if(!r.ok)throw new Error('fixture');return r.json()})}};`});
   if(u.pathname==='/fixture/status'){
     if(statusGate){const gate=statusGate;statusGate=null;statusSeen=true;await gate.promise;}
     return route.fulfill({json:{deviceRegistered:true,serverReachable:true,permission:'denied',currentBrowserMatched:false}});
   }
   if(u.pathname==='/fixture/autonomy'&&route.request().method()==='PUT'){
     let value=JSON.parse(route.request().postData()).enabled;writeOrder.push(value);
     if(putGate){const gate=putGate;putGate=null;putSeen=true;await gate.promise;}
     if(failNext){failNext=false;return route.fulfill({status:503,json:{error:'fixture'}});}
     remote=value;return route.fulfill({json:{enabled:value}});
   }
   if(u.pathname==='/fixture/autonomy')return route.fulfill({json:{enabled:remote}});
   if(u.pathname==='/api/accounts/me')return route.fulfill({json:{ok:true,account:{id:'FIXTURE-A',role:'user',status:'active'}}});
   return route.continue();
 });
 await ctx.addInitScript(()=>{if(!localStorage.getItem('__autonomy_seed')){localStorage.setItem('__autonomy_seed','1');localStorage.setItem('cloud_devices',JSON.stringify({contact:false,autonomous:false,push:false,start:'08:00',end:'23:00'}));localStorage.setItem('cloud_device_v1',JSON.stringify({deviceId:'fixture',secret:'synthetic'}));}});
 async function open04(){const p=await ctx.newPage();await p.goto(origin+'/settings/settings.html');const row=p.locator('.lp-item[data-idx="3"]');await row.tap();await p.waitForFunction(()=>currentIdx===3&&!isAnimating&&!!document.querySelector('.v9-shadow-host[data-v9-page="04"]')?.shadowRoot?.getElementById('contactSwitch'));await p.waitForTimeout(250);return p;}
 const a=await open04();assert.equal(await a.evaluate(()=>!!navigator.locks),true,'native Web Locks on both engines');
 async function setContact(p,desired){const b=p.locator('.v9-shadow-host[data-v9-page="04"]').locator('#contactSwitch');const pressed=await b.getAttribute('aria-pressed');if((pressed==='true')!==desired)await b.tap();await p.locator('.v9-shadow-host[data-v9-page="04"]').locator('#saveSettings').tap();}
 const localContact=p=>p.evaluate(()=>JSON.parse(localStorage.getItem('cloud_devices')).contact);
 const wait=async(cond,timeout=10000)=>{const end=Date.now()+timeout;while(!cond()&&Date.now()<end)await new Promise(r=>setTimeout(r,30));assert.ok(cond(),'fixture condition timed out');};
 // ON's status is held while the user chooses OFF. No stale ON may dispatch.
 const heldStatus=defer();statusGate=heldStatus;await setContact(a,true);await wait(()=>statusSeen);await setContact(a,false);assert.equal(await localContact(a),false);heldStatus.release();await wait(()=>writeOrder.length===1);await wait(()=>remote===false);assert.deepEqual(writeOrder,[false]);
 // An ON already dispatched may still settle. The next saved OFF follows it.
 writeOrder.length=0;const heldPut=defer();putGate=heldPut;putSeen=false;await setContact(a,true);await wait(()=>putSeen);await setContact(a,false);assert.equal(await localContact(a),false);heldPut.release();await wait(()=>writeOrder.length===2);await wait(()=>remote===false);assert.deepEqual(writeOrder,[true,false]);assert.equal(await localContact(a),false);
 // Another same-origin account page must serialize against the real outstanding PUT.
 writeOrder.length=0;const secondPut=defer();putGate=secondPut;putSeen=false;await setContact(a,true);await wait(()=>putSeen);const b=await open04();await setContact(b,false);assert.equal(await localContact(b),false);secondPut.release();await wait(()=>writeOrder.length===2);await wait(()=>remote===false);assert.deepEqual(writeOrder,[true,false]);assert.equal(await localContact(a),false);assert.equal(await localContact(b),false);
 // Saving unrelated settings cannot restart an old contact preference in A.
 writeOrder.length=0;await a.locator('.v9-shadow-host[data-v9-page="04"]').locator('#saveSettings').tap();await a.waitForTimeout(300);assert.equal(await localContact(b),false);assert.equal(writeOrder.length,0);
 // Actual failed network write must preserve latest preference and not fake success.
 failNext=true;await setContact(b,true);await wait(()=>writeOrder.length===1);await b.waitForTimeout(200);assert.equal(remote,false);assert.equal(await localContact(b),true);await setContact(b,false);await wait(()=>writeOrder.length===2);assert.equal(remote,false);assert.equal(await localContact(b),false);
 console.log(apple?'webkit':'chromium','actual Settings 04 reverse status, pending PUT, two tabs, unrelated save, failure and retry PASS');await ctx.close();
}finally{await browser.close();await server.close();}
