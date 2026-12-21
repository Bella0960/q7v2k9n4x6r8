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
 if(process.env.CASE==='api-rail'){
  await page.locator('.lp-item[data-idx="1"]').tap();
  await page.waitForFunction(()=>currentIdx===1&&!isAnimating&&window.__V9_MOUNT__?.mounted.includes('02'));
  const host=page.locator('[data-v9-page="02"]');
  const rail=await host.evaluate(h=>{
   const root=h.shadowRoot,guide=root.querySelector('.rail'),input=root.querySelector('.field'),control=root.querySelector('#providerTrigger');
   const box=guide.getBoundingClientRect();
   return {visibility:getComputedStyle(guide).visibility,width:box.width,height:box.height,x:box.x,
    underline:getComputedStyle(input).borderBottomStyle,provider:!!control};
  });
  if(process.env.SCREENSHOT)await page.screenshot({path:process.env.SCREENSHOT,animations:'disabled'});
  console.log('02 API guide and unchanged controls',rail);
  assert.equal(rail.visibility,android?'visible':'hidden');
  assert.equal(rail.width,1);
  assert.equal(rail.underline,'solid');
  assert.ok(rail.height>200&&rail.provider);
  await host.locator('#providerTrigger').tap();
  await host.locator('#holo[aria-hidden=false]').waitFor();
  assert.deepEqual(err,[]);
  console.log('PASS API page vertical guide visibility and provider dialog',engine,android?'android':'apple');
 }else{

 await page.locator('.lp-item[data-idx="0"]').tap();
 const waitIndex=async i=>page.waitForFunction(i=>currentIdx===i&&!isAnimating&&window.__V9_MOUNT__?.mounted.includes(PAGE_LABELS[i]),i);
 if(cold){
  await page.waitForFunction(()=>currentIdx===0&&!isAnimating);
  assert.ok(await page.evaluate(()=>!window.MAOMAO_V9_BRIDGE&&document.querySelector('[data-v9-page="01"]')?.shadowRoot?.querySelector('button')));
 }else await waitIndex(0);
 const cdp=engine==='chromium'?await ctx.newCDPSession(page):null;
 async function gesture(dx,dy,end='touchend',selector=null){
   const rect=await page.locator('#deck').boundingBox();
   let x=Math.round(rect.width*(dx<0?0.82:0.18)),y=76;
   if(selector){const b=await page.locator(selector).boundingBox();x=Math.round(b.x+b.width/2);y=Math.round(b.y+b.height/2);}
   if(cdp){
    const send=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:/End|Cancel/.test(type)?[]:[{x,y}]});
    await send('touchStart',x,y);
    for(let i=1;i<=8;i++){await send('touchMove',Math.round(x+dx*i/8),Math.round(y+dy*i/8));await page.waitForTimeout(17);}
    await send(end==='touchcancel'?'touchCancel':'touchEnd',x+dx,y+dy);
   }else{
    await page.evaluate(async({x,y,dx,dy,end,selector,noncancelable})=>{
      const deck=document.querySelector('#deck');
      const el=selector?document.querySelector(selector):deck;
      const fire=(type,a,b)=>{const t={identifier:21,target:el,clientX:a,clientY:b};const e=new Event(type,{bubbles:true,cancelable:!noncancelable||type!=='touchmove',composed:true});Object.defineProperties(e,{touches:{value:/end|cancel/.test(type)?[]:[t]},changedTouches:{value:[t]},targetTouches:{value:/end|cancel/.test(type)?[]:[t]}});el.dispatchEvent(e);};
      fire('touchstart',x,y);
      for(let i=1;i<=8;i++){fire('touchmove',x+dx*i/8,y+dy*i/8);await new Promise(r=>requestAnimationFrame(r));}
      fire(end,x+dx,y+dy);
    },{x,y,dx,dy,end,selector,noncancelable});
   }
 }
 const readSettingsState=()=>{
 const state=()=>page.evaluate(()=>({idx:currentIdx,left:deckPosition(),scrollWidth:deck.clientWidth,mounted:window.__V9_MOUNT__.mounted,animation:getComputedStyle(screens[currentIdx].firstElementChild.shadowRoot?.querySelector('[part~=mao-apple-arrival]')||screens[currentIdx]).animationName,children:screens[currentIdx].firstElementChild.shadowRoot?.querySelectorAll('button').length,controller:!!navigator.serviceWorker.controller}));
  return async()=>{
   const saved=await state();
   // Preserve the original assertions; the same arrival animation may now
   // live on the existing Apple content layer instead of the scrolling slot.
   if(saved.animation==='none' && !android) {
    saved.animation=await page.evaluate(()=>{
     const host=screens[currentIdx]?.firstElementChild;
     return host ? getComputedStyle(host).animationName : 'none';
    });
   }
   return saved;
  };
 };
 const state=readSettingsState();
 if(process.env.CASE==='paint'){
  await page.addStyleTag({content:'.screen.anim,.screen.anim > .v9-shadow-host{animation-play-state:paused!important}'});
  for(const [direction,expected] of [[-242,1],[-242,2],[-242,3],[-242,4],[242,3],[242,2]]){
   await gesture(direction,1);
   await waitIndex(expected);
   // Even if the CSS animation remains paused at opacity zero, retain the
   // current slot and surface its original controls after the motion window.
   await page.waitForFunction(i=>{
    const screen=screens[i],host=screen.firstElementChild,main=host.shadowRoot?.querySelector('main');
    if(!main||screen.classList.contains('anim'))return false;
    const visible=getComputedStyle(screen).opacity==='1'&&getComputedStyle(host).opacity==='1';
    const a=main.getBoundingClientRect(),v=deck.getBoundingClientRect();
    return visible&&a.width>0&&a.height>0&&a.left<v.right-20&&a.right>v.left+20;
   },expected,{timeout:2500});
  }
  assert.deepEqual(err,[]);
  console.log('PASS settings content reveals on 02–05 and back after paused arrival animation');
 }else{

 if (process.env.CASE === 'burst') {
  const counts = await page.evaluate(async () => {
   const getSet = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollLeft');
   const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
   let writes = 0;
   Object.defineProperty(deck, 'scrollLeft', { configurable: true,
    get() { return getSet.get.call(this); },
    set(value) { writes++; getSet.set.call(this, value); }
   });
   const initial = deckPosition();
   const original = window.placeDeck;
   if(window.__MAO_APPLE_VIEWPORT__)window.placeDeck=value=>{writes++;original(value);};
   const start = Math.round(deck.clientWidth * .82);
   const fire = (type, x) => {
    const touch = {identifier: 55, clientX: x, clientY: 76, target: deck};
    const event = new Event(type, {bubbles: true, cancelable: type !== 'touchmove'});
    Object.defineProperties(event, {
     touches: {value: type === 'touchend' ? [] : [touch]},
     changedTouches: {value: [touch]}
    });
    deck.dispatchEvent(event);
   };
   fire('touchstart', start);
   for (let i = 1; i <= 24; i++) fire('touchmove', start - i * 6);
   const beforePaint = writes;
   await frame();
   const afterPaint = writes;
   const following = deckPosition() - initial;
   // End before RAF of the second burst; the last position must still land.
   for (let i = 1; i <= 12; i++) fire('touchmove', start - i * 16);
   fire('touchend', start - 192);
   const atRelease = deckPosition() - initial;
   window.placeDeck=original;
   delete deck.scrollLeft;
   return {beforePaint, afterPaint, following, atRelease};
  });
  console.log('WebKit dense input scroll writes:', counts);
  assert.equal(counts.beforePaint, 0, 'no synchronous scrollLeft write per move');
  assert.equal(counts.afterPaint, 1, 'a burst of 24 touch moves uses one write for this paint');
  assert.ok(Math.abs(counts.following - 144) < 2, 'the deck must follow the newest move');
  assert.ok(Math.abs(counts.atRelease - 192) < 2, 'the last pending move is applied before settling');
 } else {
  await gesture(-242,1);
 }
 if(cold){
  await page.waitForFunction(()=>currentIdx===1&&!isAnimating);
  const prepared=await page.evaluate(()=>{
   const h=document.querySelector('[data-v9-page="02"]');
   return {loading:!window.MAOMAO_V9_BRIDGE, visible:h.getBoundingClientRect().width>0,
    controls:h.shadowRoot?.querySelectorAll('button').length??0, blocked:h.inert};
  });
  assert.ok(prepared.loading&&prepared.visible&&prepared.controls>2&&prepared.blocked,JSON.stringify(prepared));
  releaseBridge();
  await waitIndex(1);
  assert.equal(await page.locator('[data-v9-page="02"]').evaluate(h=>h.inert),false);
  await page.locator('[data-v9-page="02"] #providerTrigger').tap();
  await page.locator('[data-v9-page="02"] #holo[aria-hidden=false]').waitFor();
  assert.deepEqual(err,[]);
  console.log('PASS: no blank slot or lost horizontal gesture with real bridge withheld; current slot hydrates after release');
 }else{
 await waitIndex(1).catch(async e=>{console.log('after first horizontal gesture',await state());throw e;});
 const expected=process.env.MOTION==='reduce'?'none':'appleForegroundIn';
 // Apple starts the same effect on the first visible frame after hydration,
 // not while the settling gesture still owns the scrolling layer.
 if(!android && expected==='appleForegroundIn'){
  await page.waitForFunction(()=>{
   const screen=screens[currentIdx],host=screen?.querySelector('.v9-shadow-host');
   return screen && [screen,host,host?.shadowRoot?.querySelector('[part~=mao-apple-arrival]')].filter(Boolean).some(el=>getComputedStyle(el).animationName==='appleForegroundIn');
  },null,{timeout:3500});
 }
 if(!android)assert.equal((await state()).animation,expected,'swipe must keep original arrival animation');
 for(let i=2;i<13;i++){await gesture(-242,1);await waitIndex(i).catch(async e=>{console.log('forward expected',i,await state());throw e;});const s=await state();assert.ok(s.children>2&&Math.abs(s.left-i*s.scrollWidth)<2,JSON.stringify(s));}
 for(let i=11;i>=0;i--){await gesture(242,1);await waitIndex(i).catch(async e=>{console.log('back expected',i,await state());throw e;});}
 await gesture(-34,140); assert.equal((await state()).idx,0,'vertical swipe must stay on current page');
 await gesture(-170,0,'touchcancel');await waitIndex(0);
 await page.locator('[data-v9-page="01"] #nameTrigger').tap();
 await page.locator('[data-v9-page="01"] #glass[aria-hidden=false]').waitFor();
 // Verify an open modal survives an attempted horizontal swipe and is
 // still tappable without a test-driver scrollIntoView moving the deck.
 await gesture(-192,0);
 await waitIndex(0);
 const close=page.locator('[data-v9-page="01"] #glassClose');
 await close.waitFor({state:'visible'});
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('[data-v9-page="01"]').shadowRoot.getElementById('glass')).opacity==='1');
 const box=await close.boundingBox();
 assert.ok(box&&box.x>=0&&box.x+box.width<=await page.evaluate(()=>innerWidth));
 await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);
 await page.locator('[data-v9-page="01"] #glass[aria-hidden=true]').waitFor({state:'hidden'});
 assert.deepEqual(err,[]);
 console.log('PASS Worker verified browser + installed SW + settings slots 01–13 both directions + vertical/cancel + active controls',engine,process.env.MOTION||'normal',await state());
 }
 }
 }
}finally{releaseBridge();await browser.close();await new Promise(r=>server.close(r));}
