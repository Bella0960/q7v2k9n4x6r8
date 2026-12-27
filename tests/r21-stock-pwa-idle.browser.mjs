// The fixture's static origin marks its three hashed, publicly packaged JPGs
// cacheable (the generic test helper sends no-store for all unstamped URLs).
import assert from 'node:assert/strict';
import http from 'node:http';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const a=process.env.ENGINE==='webkit',engine=a?webkit:chromium,b=await engine.launch({executablePath:a?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH}),s=await startPwaBuiltServer();
const pic=/\/r21-(snow|forest|ridge)-[\w-]+\.jpg$/;
const proxy=http.createServer((req,res)=>{const u=new URL(req.url,s.origin);const up=http.request(u,{method:req.method,headers:{...req.headers,host:u.host}},r=>{const h={...r.headers};if(pic.test(u.pathname))h['cache-control']='public,max-age=86400';res.writeHead(r.statusCode,h);r.pipe(res)});up.on('error',()=>{if(!res.headersSent)res.writeHead(502);res.end()});req.pipe(up);});
await new Promise(ok=>proxy.listen(0,'127.0.0.1',ok));const origin='http://127.0.0.1:'+proxy.address().port;
try{for(const mode of ['paused','save-data','natural']){
 const saveData=mode==='save-data';const c=await b.newContext({...devices[a?'iPhone 13':'Pixel 7'],serviceWorkers:'allow'}),p=await c.newPage();p.setDefaultTimeout(20000);
 try{
  await c.addInitScript(({save,mode})=>{performance.setResourceTimingBufferSize?.(2000);localStorage.ai_custom_characters=JSON.stringify([{id:'r',name:'甲'}]);localStorage.chat_history_r=JSON.stringify([{mid:'x',role:'user',text:'合成记录',time:1}]);if(save)Object.defineProperty(navigator,'connection',{configurable:true,value:{saveData:true}});
  // Delay only the routine's idle callback so rendering order is deterministic;
  // do not replace fetch, ServiceWorker, CacheStorage or actual image decoding.
  if(mode!=='natural'&&location.pathname.endsWith('/r21.html')){
   if(window.requestIdleCallback){const orig=window.requestIdleCallback.bind(window);window.requestIdleCallback=(fn,opts)=>{if(fn.name==='resume'){window.__testResume=fn;return 1}return orig(fn,opts);};}
   else{const orig=window.setTimeout.bind(window);window.setTimeout=(fn,delay,...args)=>{if(fn?.name==='resume'&&delay===400){window.__testResume=fn;return 1}return orig(fn,delay,...args);};}
  }
  },{save:saveData,mode});
  await p.goto(origin+'/index.html');await p.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:35000});
  await p.goto(origin+'/chat/v21/r21.html?chat=r&type=role');await p.waitForFunction(()=>document.querySelector('#p-chat.active #chatStream .msg-body')?.textContent.includes('合成记录'));
  const count=()=>p.evaluate(()=>performance.getEntriesByType('resource').filter(r=>/\/r21-(snow|forest|ridge)-[\w-]+\.jpg$/.test(new URL(r.name).pathname)).length);
  if(mode!=='natural'){assert.equal(await count(),0);assert.equal(await p.locator('html').getAttribute('data-mao-stock-ready'),null);}
  if(saveData){await p.waitForTimeout(500);assert.equal(await count(),0);assert.equal(await p.evaluate(()=>typeof window.__testResume),'undefined');}
  else{
    if(mode!=='natural'){await p.waitForFunction(()=>typeof __testResume==='function');await p.evaluate(()=>__testResume());}await p.waitForFunction(async()=>{const all=(await Promise.all((await caches.keys()).map(async name=>(await (await caches.open(name)).keys()).map(x=>new URL(x.url).pathname)))).flat();return new Set(all.filter(x=>/\/r21-(snow|forest|ridge)-[\w-]+\.jpg$/.test(x))).size===3;});await p.waitForFunction(()=>performance.getEntriesByType('resource').filter(r=>/\/r21-(snow|forest|ridge)-[\w-]+\.jpg$/.test(new URL(r.name).pathname)).length===3);assert.equal(await count(),3);const times=await p.evaluate(()=>[performance.getEntriesByType('navigation')[0].loadEventEnd,...performance.getEntriesByType('resource').filter(r=>/\/r21-(snow|forest|ridge)-[\w-]+\.jpg$/.test(new URL(r.name).pathname)).map(r=>r.startTime)]);assert.ok(times[0]>0&&times.slice(1).every(t=>t>=times[0]),JSON.stringify(times));
    await c.setOffline(true);await p.locator('#p-chat .chat-head > button').last().tap();await p.waitForFunction(()=>!!document.querySelector('#p-chatSettings.active .hero .forest'));
    const dimensions=await p.locator('#p-chatSettings.active .hero .forest').evaluate(async el=>{const u=getComputedStyle(el).backgroundImage.match(/^url\(["']?(.+?)["']?\)$/)[1];const resp=await fetch(u);const blob=await resp.blob();const mem=URL.createObjectURL(blob),img=new Image();img.src=mem;try{await img.decode();return[resp.status,img.naturalWidth,img.naturalHeight]}finally{URL.revokeObjectURL(mem)}});assert.deepEqual(dimensions,[200,800,533]);
  }
  console.log(JSON.stringify({engine:engine.name(),mode,saveData,stockBeforeLoad:0,idleStock:saveData?0:3,offlineSettingsOriginal:!saveData}));
 }finally{await c.close();}
}}finally{await b.close();proxy.closeAllConnections();await new Promise(ok=>proxy.close(ok));await s.close();}
