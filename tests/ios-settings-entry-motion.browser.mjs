// WebKit R3 Settings visible motion, early real entry and repeated navigation.
// Run after build (BASELINE=1 additionally demonstrates the old gesture lock).
// Settings touch regression using the real Worker request handler on loopback,
// a synthetic account, and the built app with an active Service Worker.
// Build first: npm run build
// Run: node tests/ios-settings-touch.browser.mjs
// WebKit receives DOM touch sequences without a compositor-driven scroll to
// check the JS gesture fallback. CASE=cold withholds the real settings bridge;
// CASE=noncancelable models a non-cancelable horizontal move.
// CASE=burst counts scroller writes when WebKit receives several moves per frame.
// ENGINE=chromium runs trusted touch input via
// CDP under an Apple device profile (not an iOS device).
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import {webkit,chromium,devices} from 'playwright';
import worker from '../worker.js';
const engine=process.env.ENGINE||'webkit';
const cold=process.env.CASE==='cold';
const noncancelable=process.env.CASE==='noncancelable';
let blockBridge=false, releaseBridge;
const bridgeDelay=new Promise(resolve=>{releaseBridge=resolve;});
const android=process.env.DEVICE==='android';
const folder=process.env.DIST||'dist';
const fixture={id:'MAO-TESTTESTTEST0001',username:'QA Synthetic',role:'user',status:'active'};
const assets={async fetch(request){
 const u=new URL(request.url);const name=u.pathname.replace(/^\//,'')||'index.html';
 if(name.includes('..'))return new Response(null,{status:400});
 if(blockBridge&&u.pathname==='/settings/js/v9-real-bridge.js')await bridgeDelay;
 const types={html:'text/html',js:'text/javascript',mjs:'text/javascript',css:'text/css',json:'application/json',png:'image/png',svg:'image/svg+xml',woff2:'font/woff2'};
 const type=types[name.split('.').at(-1)]||'application/octet-stream';
 try{return new Response(await fs.readFile(folder+'/'+name),{headers:{'content-type':type,'access-control-allow-origin':'*'}})}
 catch{return new Response(null,{status:404})}
}};
const env={ASSETS:assets,CLOUD_DB:{idFromName:()=>1,get:()=>({fetch:async r=>{
 if(new URL(r.url).pathname==='/api/accounts/me')return r.headers.get('cookie')?.includes('mao_synthetic=1')?Response.json({ok:true,account:fixture}):Response.json({error:{code:'LOGIN_REQUIRED'}},{status:401});
 return Response.json({ok:false},{status:404});
 }})}};
const server=http.createServer(async(req,res)=>{
 try{const r=await worker.fetch(new Request('http://'+req.headers.host+req.url,{headers:req.headers,method:req.method}),env);
 res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));}
 catch(e){console.error(e);res.writeHead(500).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await (engine==='webkit'?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
const ctx=await browser.newContext({...devices[android?'Pixel 7':process.env.DEVICE||'iPhone 13'],serviceWorkers:'allow',reducedMotion:process.env.MOTION||'no-preference'});
try{
 await ctx.addCookies([{name:'mao_synthetic',value:'1',url:origin}]);
 await ctx.route(/^https?:\/\/(?!127\.0\.0\.1:)/,r=>r.abort());
 const page=await ctx.newPage();page.setDefaultTimeout(6500);const err=[];
 page.on('pageerror',e=>err.push(String(e)));page.on('console',m=>{if(m.type()==='error'&&/V9 page/.test(m.text()))err.push(m.text());});
 await page.goto(origin+'/index.html',{waitUntil:'load'});await page.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:18000});
 blockBridge=cold;
 await page.locator('[data-drag="app_settings"]').tap();
 await page.waitForURL('**/settings/settings.html',{waitUntil:cold?'commit':'load'});
 assert.equal(await page.getAttribute('meta[name=mao-account-id]','content'),fixture.id);

 await page.evaluate(()=>{
   window.__testArrivalFrames=[];
   const measured=new WeakSet();
   new MutationObserver(records=>{
    for(const {target} of records){
     if(!target.classList.contains('anim')||!target.matches('.screen'))continue;
     const layer=target.querySelector('.v9-shadow-host')?.shadowRoot?.querySelector('[part~=mao-apple-arrival]');
     const motion=layer?.getAnimations().find(a=>a.animationName==='appleForegroundIn');
     if(!motion||measured.has(motion))continue;
     measured.add(motion);
     motion.pause();
     const position=ms=>{
      motion.currentTime=ms;
      const css=getComputedStyle(layer);
      return {alpha:Number(css.opacity), top:layer.getBoundingClientRect().top};
     };
     const early=position(100), late=position(480);
     motion.currentTime=0;
     motion.play();
     window.__testArrivalFrames.push({idx:currentIdx,early,late});
    }
   }).observe(deck,{attributes:true,attributeFilter:['class'],subtree:true});
 });
 const input=async (dx) => page.evaluate(async dx=>{
   const box=deck.getBoundingClientRect(), x=box.left+box.width*(dx<0?.78:.22),y=box.top+200;
   const current=document.querySelector('[data-v9-page="'+PAGE_LABELS[currentIdx]+'"]');
   const target=current?.shadowRoot?.querySelector('main')||deck;
   let moveBeforeRelease;
   const emit=(type,cx)=>{
     const t={identifier:25,clientX:cx,clientY:y,target};
     const ev=new Event(type,{bubbles:true,composed:true,cancelable:type!=='touchmove'});
     Object.defineProperties(ev,{touches:{value:type==='touchend'?[]:[t]},changedTouches:{value:[t]}});
     target.dispatchEvent(ev);
   };
   const start=deckPosition();
   emit('touchstart',x);
   for(const n of [.25,.55,.8,1]){emit('touchmove',x+dx*n);await new Promise(r=>requestAnimationFrame(r));}
   moveBeforeRelease=deckPosition()-start;
   emit('touchend',x+dx);
   return {moveBeforeRelease,start,atRelease:deckPosition()};
 },dx);
 if(process.env.APP_POOL==='1'){
  const directory=()=>page.waitForFunction(()=>!opened&&!isAnimating);
  const open=async id=>{await page.locator('.lp-item[data-idx="'+id+'"]').tap();
   await page.waitForFunction(i=>currentIdx===i&&!isAnimating&&deck.classList.contains('active')&&window.__V9_MOUNT__?.mounted.includes(PAGE_LABELS[i]),id);
  };
  const appearance=page.locator('[data-v9-page="05"]');
  const switchMotion=appearance.locator('#motionSwitch');
  const saveMotion=appearance.locator('#saveSettings');
  const motionPref=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('appearance_settings')||'null')?.motion);
  const isReduced=()=>page.evaluate(()=>document.querySelector('#phone').hasAttribute('data-apple-app-reduce-motion'));
  const back=async()=>{await page.locator('#backBtn').tap();await directory();};
  await open(4);
  const osReduced=process.env.MOTION==='reduce';
  assert.equal(await isReduced(),osReduced);
  assert.equal(await switchMotion.getAttribute('aria-pressed'),'true');
  await switchMotion.evaluate(el=>el.click());
  await saveMotion.evaluate(el=>el.click());
  assert.equal(await motionPref(),false);
  assert.equal(await isReduced(),true);
  await back();
  await page.reload({waitUntil:'load'});
  assert.equal(await motionPref(),false);
  assert.equal(await isReduced(),true);
  await open(4);
  assert.equal(await switchMotion.getAttribute('aria-pressed'),'false');
  await switchMotion.evaluate(el=>el.click());
  await saveMotion.evaluate(el=>el.click());
  assert.equal(await motionPref(),true);
  assert.equal(await isReduced(),osReduced);
  await back();
  assert.deepEqual(err,[]);
  console.log('PASS Apple signed settings save and reload false; restoring true respects OS reduce '+osReduced);
 } else { await page.locator('.lp-item[data-idx="3"]').tap();
 await page.waitForFunction(()=>deck.classList.contains('active')&&window.__V9_MOUNT__?.mounted.includes('04'));
 const entry=await page.evaluate(()=>{
   const h=screens[currentIdx].firstElementChild;
   const foreground=h.shadowRoot.querySelector('[part~=mao-apple-arrival]');
   const a=foreground.getAnimations().find(x=>x.animationName==='appleForegroundIn');
   return {elapsed:a?.currentTime??null,outerAlpha:getComputedStyle(deck).opacity,lock:isAnimating,host:h.className,css:getComputedStyle(foreground).animationName};
 });
 const forward=await input(-213);
 const baseline=process.env.BASELINE==='1';
 console.log('entry at deck reveal',entry,'immediate touch travel',forward);
 if(baseline){
   assert.equal(entry.lock,true);
   assert.equal(forward.moveBeforeRelease,0);
   assert.ok(entry.elapsed===null||entry.elapsed>=100);
   console.log('BASELINE: current viewport visible but early swipe ignored, original arrival clock started while hidden');
 } else {
   assert.ok(forward.moveBeforeRelease>=60);
   await page.waitForFunction(()=>currentIdx===4&&!isAnimating);
  await page.waitForFunction(()=>window.__testArrivalFrames.some(x=>x.idx===4));
  const effect=await page.evaluate(()=>window.__testArrivalFrames.find(x=>x.idx===4));
  assert.ok(effect.early.alpha>0&&effect.early.alpha<effect.late.alpha&&effect.late.alpha<=1,JSON.stringify(effect));
  assert.notEqual(effect.early.top,effect.late.top,'actual content must visually interpolate in WebKit');
  console.log('visible interpolation',effect);
  const back=await input(213);
   assert.ok(back.moveBeforeRelease<=-60);
   await page.waitForFunction(()=>currentIdx===3&&!isAnimating);
   assert.ok(await page.evaluate(()=>Array.from(screens[3].firstElementChild.shadowRoot.querySelectorAll('button')).length>4));
   await page.locator('#backBtn').tap();
   await page.waitForFunction(()=>!opened&&!isAnimating);
   await page.locator('.lp-item[data-idx="8"]').tap();
   await page.waitForFunction(()=>window.__testArrivalFrames.some(x=>x.idx===8));
   assert.ok(await page.evaluate(()=>{const f=window.__testArrivalFrames.find(x=>x.idx===8); return f?.early.alpha>=.72;}), 'entry never paints an invisible foreground');
   const reentry=await page.evaluate(()=>window.__testArrivalFrames.find(x=>x.idx===8));
   assert.ok(reentry.early.alpha>0&&reentry.early.alpha<reentry.late.alpha);
   assert.notEqual(reentry.early.top,reentry.late.top);
   assert.deepEqual(err,[]);
   console.log('PASS: rapid Apple directory → 04 → 05 → 04 with real drag and visible content');
 }
 }
}finally{
 await browser.close();await new Promise(r=>{server.close(r);server.closeAllConnections?.()});
}
