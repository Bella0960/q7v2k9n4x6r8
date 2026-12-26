// Real browser Service Worker and real Worker.fetch. Only identity and ASSETS bindings are synthetic/local.
// Optional PREVIOUS_LAUNCH_DIST points at a frozen original build for an actual old installation upgrade.
import test from 'node:test';import assert from 'node:assert/strict';
import http from 'node:http';import {chromium,webkit} from 'playwright';
import worker from '../worker.js';import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const A='MAO-AAAAAAAAAAAA';
for(const [name,engine] of Object.entries({chromium,webkit}))test('installed SW keeps original read-only offline shell, then rechecks identity on launch: '+name,{timeout:170000},async()=>{
 const previous=process.env.PREVIOUS_LAUNCH_DIST||'dist',assets=await startPwaBuiltServer({root:previous});let connected=true,active=true,auths=0;
 const binding={ASSETS:{fetch(request){const u=new URL(request.url);return fetch(assets.origin+u.pathname+u.search,{method:request.method,headers:request.headers,redirect:'manual'});}},CLOUD_DB:{idFromName:s=>s,get:()=>({async fetch(r){
  if(new URL(r.url).pathname==='/api/accounts/me'){auths++;
  if(active&&r.headers.get('cookie')?.includes('MAO_SESSION=test-launch'))return Response.json({ok:true,account:{id:A,role:'user',status:'active'}});
  return Response.json({ok:false,error:{code:'LOGIN_REQUIRED'}},{status:401});}return Response.json({ok:true});}})}};
 const host=http.createServer(async(req,res)=>{try{
  if(!connected){req.socket.destroy();return;}
  const uri='http://'+req.headers.host+req.url,method=req.method,headers=new Headers();
  for(const [k,v] of Object.entries(req.headers))if(k!=='host'&&v!==undefined)headers.set(k,String(v));
  const response=await worker.fetch(new Request(uri,{method,headers}),binding);
  const h=Object.fromEntries(response.headers);delete h['content-length'];delete h['content-encoding'];
  res.writeHead(response.status,h);res.end(method==='HEAD'?undefined:Buffer.from(await response.arrayBuffer()));
 }catch{if(!res.headersSent)res.writeHead(500);res.end();}});
 await new Promise(r=>host.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+host.address().port;
 const browser=await engine.launch({executablePath:name==='webkit'?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH,...(name==='chromium'?{args:['--no-sandbox']}:{} )});
 try{
  const ctx=await browser.newContext({serviceWorkers:'allow',viewport:{width:390,height:844}});await ctx.addCookies([{name:'MAO_SESSION',value:'test-launch',url:origin}]);
  const p=await ctx.newPage();p.setDefaultTimeout(15000);await p.goto(origin+'/pwa-release.json');
  await p.evaluate(async()=>{await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready;});await p.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:35000});
  async function documentVisit(path){const r=await p.goto(origin+path,{waitUntil:'domcontentloaded',timeout:25000});return r;}
  async function offlineVisit(path){connected=false;host.closeAllConnections();await ctx.setOffline(true);await documentVisit(path);await p.locator('meta[name="mao-offline-shell"][content="read-only"]').waitFor({state:'attached'});
   assert.equal(await p.locator('#homeScreen,#maoLaunchFace,meta[name="mao-account-id"]').count(),0);
   // The real generic shell reloads this same URL on the online event. Wait for that
   // authenticated restoration rather than racing it with the next navigation.
   await p.waitForLoadState('load');connected=true;await ctx.setOffline(false);
   const restored=path==='/index.html'?p.locator('#homeScreen'):p.locator('#maoLaunchFace[open]');
   await restored.waitFor({timeout:20000});assert.equal(await p.locator('meta[name="mao-account-id"]').getAttribute('content'),A);}
  await documentVisit('/index.html');await p.locator('#homeScreen').waitFor();assert.equal(await p.locator('meta[name="mao-account-id"]').getAttribute('content'),A);
  await offlineVisit('/index.html');const before=assets.release;assets.switchRoot('dist');
  // Each real Worker deployment receives a new immutable ASSETS binding; preserve the old release's guard.
  binding.ASSETS={...binding.ASSETS};
  await documentVisit('/pwa-release.json');const release=await p.evaluate(async()=>(await (await fetch('/pwa-release.json',{cache:'no-store'})).json()).release);assert.equal(release,assets.release);
  if(before!==release){await p.evaluate(async()=>{const reg=await navigator.serviceWorker.getRegistration();await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('SW update not active')),40000);
    const activated=()=>{clearTimeout(timer);resolve();};navigator.serviceWorker.addEventListener('controllerchange',activated,{once:true});reg.update().catch(reject);});});}
  await documentVisit('/launch.html');await p.locator('#maoLaunchFace[open]').waitFor();await p.getByRole('button',{name:'进入桌面'}).click();await p.waitForURL('**/index.html');await p.locator('#homeScreen').waitFor();
  const priv=await p.evaluate(async()=>{const out=[];for(const n of await caches.keys())for(const req of await (await caches.open(n)).keys()){if(!['/index.html','/launch.html'].includes(new URL(req.url).pathname))continue;const r=await (await caches.open(n)).match(req);if((await r.text()).includes('meta name="mao-account-id"'))out.push(req.url);}return out;});assert.deepEqual(priv,[]);
  await offlineVisit('/launch.html');await offlineVisit('/index.html');
  await documentVisit('/launch.html');await p.locator('#maoLaunchFace[open]').waitFor();active=false;const counter=auths;await documentVisit('/launch.html');await p.waitForURL('**/account/index.html**');assert.ok(auths>counter);assert.equal(await p.locator('#maoLaunchFace,#homeScreen').count(),0);
  console.log('real SW offline + recovery '+name+' old='+before+' new='+release);await ctx.close();
 }finally{await browser.close();host.closeAllConnections();await new Promise(r=>host.close(r));await assets.close();}
});
