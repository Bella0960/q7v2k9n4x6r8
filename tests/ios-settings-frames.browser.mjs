// Run after npm run build. WebKit uses DOM gestures, Chromium uses CDP touch.
// OUT=../evidence node tests/ios-settings-frames.browser.mjs
// STALL=avatar-appearance or STALL=cloud-push-client delays an optional script.
// DEPENDENCIES=1 checks 04/05/09, optionally under STALL. ENGINE=chromium
// with DEVICE=android checks Pixel 7. ENGINE=chromium VERTICAL=1 checks vertical pan.
// STALL=sticker tests original single import before the optional bulk adapter arrives.
// STALL=bridge checks visible 08 before v9 loads and real interaction after it loads.
// Run delayed-script cases with PW_TEST_SCREENSHOT_NO_FONTS_READY=1 since
// document.fonts.ready may itself wait for the artificially delayed parser.
// HISTORY=1 checks a desktop round trip only. Use synthetic loopback requests only.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import {webkit,chromium,devices} from 'playwright';
import worker from '../worker.js';
const engine=process.env.ENGINE||'webkit';
const stall=process.env.STALL;
const cold=!!stall;
const noncancelable=process.env.CASE==='noncancelable';
let blockBridge=false, releaseBridge, pendingAsset;
const delayedPath=stall==='bridge'?'/settings/js/v9-real-bridge.js':
 stall==='sticker'?'/settings/js/sticker-url-bulk.js':'/shared/js/'+stall+'.js';
const bridgeDelay=new Promise(resolve=>{releaseBridge=resolve;});
const android=process.env.DEVICE==='android';
const folder=process.env.DIST||'dist';
const fixture={id:'MAO-TESTTESTTEST0001',username:'QA Synthetic',role:'user',status:'active'};
const assets={async fetch(request){
 const u=new URL(request.url);const name=u.pathname.replace(/^\//,'')||'index.html';
 if(name.includes('..'))return new Response(null,{status:400});
 if(blockBridge&&u.pathname===delayedPath){pendingAsset=u;await bridgeDelay;}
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
const device=devices[android?'Pixel 7':'iPhone 13'];
const out=process.env.OUT||'test-results/ios-settings';
await fs.mkdir(out,{recursive:true});
const ctx=await (engine==='webkit'?webkit:chromium).launchPersistentContext('',{...device,serviceWorkers:'allow',reducedMotion:process.env.MOTION||'no-preference',...(engine==='chromium'?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}:{})});
try{
 await ctx.addCookies([{name:'mao_synthetic',value:'1',url:origin}]);
 await ctx.route(/^https?:\/\/(?!127\.0\.0\.1:)/,r=>r.abort());
 const page=ctx.pages()[0]||await ctx.newPage();page.setDefaultTimeout(18000);const err=[];
 page.on('pageerror',e=>err.push(String(e)));page.on('console',m=>{if(m.type()==='error'&&/V9 page/.test(m.text()))err.push(m.text());});
 await page.goto(origin+'/index.html',{waitUntil:'load'});await page.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:18000});
 blockBridge=cold;
 await page.locator('[data-drag="app_settings"]').tap();
 await page.waitForURL('**/settings/settings.html',{waitUntil:cold?'commit':'load'});
 assert.equal(await page.getAttribute('meta[name=mao-account-id]','content'),fixture.id);
 const live=process.env.VIEWPORT==='3'||(!android&&!process.env.VIEWPORT);
 if(process.env.VIEWPORT==='3'){
  await page.evaluate(()=>location.replace('/settings/settings.html?qaSettingsViewport=3'));
  await page.waitForURL('**/settings/settings.html?qaSettingsViewport=3');
  assert.equal(await page.locator('#deck').getAttribute('data-mao-apple-viewport'),android?null:'live');
 }
 if(live&&!android)assert.equal(await page.locator('#deck').getAttribute('data-mao-apple-viewport'),'live');
const cases=[
 ['01','#nameTrigger','#glass','#glassClose'],
 ['02','#providerTrigger','#holo','#holoClose'],
 ['03','#openService','#servicePage','button[data-back="servicePage"]'],
 ['04','#openPermissions','#permissionsPage','button[data-close-sub]'],
 ['05','#motionSwitch',null,null],
 ['06','#addRuleButton','#editorOverlay','button[data-close-editor]:not(.glass-backdrop)'],
 ['07','#previewButton','#previewOverlay','button[data-close-preview]:not(.glass-backdrop)'],
 ['08','#addService','#serviceOverlay','button[data-close]:not(.overlay-close-area)'],
 ['09','#languageRow','#languageGlass','button[data-close-glass]:not(.glass-backdrop)'],
 ['10','#videoBgBtn','#videoOverlay','button[data-close="videoOverlay"]'],
 ['11','#addBtn','#createOverlay','button[data-close="createOverlay"]'],
 ['12','#chooseModuleBtn','#moduleOverlay','button[data-close="moduleOverlay"]'],
 ['13','#copyBtn','#reportOverlay','#closeReport']
];
const tap=async el=>el.tap();
const waitIndex=async idx=>page.waitForFunction(i=>currentIdx===i&&!isAnimating&&window.__V9_MOUNT__?.mounted.includes(PAGE_LABELS[i]),idx);
 const cdp=engine==='chromium'?await ctx.newCDPSession(page):null;
 async function gesture(dx,dy,end='touchend',selector=null){
   const rect=await page.locator('#deck').boundingBox();
   let x=Math.round(rect.width*(dx<0?0.82:0.18)),y=280;
   if(selector){const b=await page.locator(selector).boundingBox();x=Math.round(b.x+b.width/2);y=Math.round(b.y+b.height/2);}
   if(cdp){
    const send=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:/End|Cancel/.test(type)?[]:[{x,y}]});
    await send('touchStart',x,y);
    for(let i=1;i<=8;i++){await send('touchMove',Math.round(x+dx*i/8),Math.round(y+dy*i/8));await page.waitForTimeout(17);}
    await send(end==='touchcancel'?'touchCancel':'touchEnd',x+dx,y+dy);
   }else{
    await page.evaluate(async({x,y,dx,dy,end,selector,noncancelable})=>{
      const deck=document.querySelector('#deck');
      const el=selector?document.querySelector(selector):document.elementFromPoint(x,y);
      const fire=(type,a,b)=>{const t={identifier:21,target:el,clientX:a,clientY:b};const e=new Event(type,{bubbles:true,cancelable:!noncancelable||type!=='touchmove',composed:true});Object.defineProperties(e,{touches:{value:/end|cancel/.test(type)?[]:[t]},changedTouches:{value:[t]},targetTouches:{value:/end|cancel/.test(type)?[]:[t]}});el.dispatchEvent(e);};
      fire('touchstart',x,y);
      for(let i=1;i<=8;i++){fire('touchmove',x+dx*i/8,y+dy*i/8);await new Promise(r=>requestAnimationFrame(r));}
      fire(end,x+dx,y+dy);
    },{x,y,dx,dy,end,selector,noncancelable});
   }
 }
 const countInk=(...shots)=>page.evaluate(async shots=>Promise.all(shots.map(async data=>{
   const img=new Image();img.src='data:image/png;base64,'+data;await img.decode();
   const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;
   const c=canvas.getContext('2d');c.drawImage(img,0,0);
   const bytes=c.getImageData(16,84,img.width-32,275).data;
   let dark=0;for(let j=0;j<bytes.length;j+=4)if(bytes[j]+bytes[j+1]+bytes[j+2]<495)dark++;
   return dark;
  })),shots.map(b=>b.toString('base64')));
 if(stall==='bridge'){
  await page.locator('.lp-item[data-idx="6"]').tap();
  await page.waitForFunction(()=>currentIdx===6&&!isAnimating&&!deck.inert);
  await gesture(-240,0);
  await page.waitForFunction(()=>currentIdx===7&&!isAnimating);
  const host=page.locator('[data-v9-page="08"]');
  const [ink]=await countInk(await page.screenshot({scale:'css',path:out+'/pending.png'}));
  assert.ok(ink>100);
  assert.ok(await host.evaluate(h=>h.inert&&!window.MAOMAO_V9_BRIDGE));
  console.log('08 before bridge',ink);
  releaseBridge();await waitIndex(7);
  await host.locator('#addService').tap();
  await host.locator('#serviceOverlay[aria-hidden=false]').waitFor();
  console.log('08 after bridge interactive');
  assert.deepEqual(err,[]);
 }else if(process.env.VERTICAL){
  assert.ok(cdp,'Use ENGINE=chromium for native vertical input');
  await page.locator('.lp-item[data-idx="4"]').tap();
  await waitIndex(4);
  const scroll=()=>page.evaluate(()=>{
   const host=screens[4].firstElementChild;
   return Math.max(host.scrollTop,...Array.from(host.shadowRoot.querySelectorAll('*'),e=>e.scrollTop));
  });
  const before=await scroll();
  await gesture(0,-190);
  await page.waitForFunction(()=>{
   const h=screens[4].firstElementChild;
   return h.scrollTop>0||Array.from(h.shadowRoot.querySelectorAll('*')).some(el=>el.scrollTop>0);
  });
  console.log('vertical',before,await scroll());
  await gesture(-240,0);await waitIndex(5);
  await gesture(240,0);await waitIndex(4);
  console.log('vertical then 05→06→05',await scroll());
  assert.deepEqual(err,[]);
 }else if(process.env.DEPENDENCIES){
  const enter=async i=>{
   await page.locator('.lp-item[data-idx="'+i+'"]').tap();
   await page.waitForFunction(i=>currentIdx===i&&!deck.inert&&!isAnimating,i);
  };
  const back=async()=>{
   await page.locator('#deckUi > #backBtn').tap();
   await page.waitForFunction(()=>!opened&&!isAnimating);
  };
  if(cold){
   for(const i of [4,8,3]){
    await enter(i);
    const shell=await page.evaluate(i=>{
     const h=screens[i].firstElementChild;
     return [h.inert,h.shadowRoot.querySelectorAll('button').length];
    },i);
    console.log('pending',i+1,shell);
    assert.ok(shell[0]&&shell[1]>2);
    if(i!==3)await back();
   }
   releaseBridge();
   await page.waitForLoadState('load');
  }else await enter(3);
  for(const i of [3,4,8]){
   if(i!==3)await enter(i);
   await waitIndex(i);
   const [k,action,panel,close]=cases[i];
   const host=page.locator('[data-v9-page="'+k+'"]');
   await page.waitForFunction(()=>getComputedStyle(liquid).opacity==='0'&&getComputedStyle(deck).opacity==='1');
   await page.screenshot({path:out+'/'+k+'.png',scale:'css'});
   if(i===3){
    assert.ok(await page.evaluate(()=>typeof window.MaomaoCloud?.enablePush==='function'&&typeof window.MaomaoCloud?.getStatus==='function'));
    assert.ok(await host.locator('#pushSwitch').isEnabled());
    console.log('04 cloud runtime, status and switch OK');
   }
   if(i===4){
    const sw=host.locator('#ownAvatarGraySwitch');
    const orig=await sw.getAttribute('aria-checked');
    await sw.tap();assert.notEqual(await sw.getAttribute('aria-checked'),orig);
    await sw.tap();assert.equal(await sw.getAttribute('aria-checked'),orig);
    console.log('05 avatar restored',orig);
   }else{
    await host.locator(action).tap();
    const overlay=host.locator(panel+'[aria-hidden=false]');
    await overlay.waitFor();
    await overlay.locator(close).filter({visible:true}).first().tap();
    await overlay.waitFor({state:'hidden'});
    console.log(k,'open close OK');
   }
   await back();
  }
  assert.deepEqual(err,[]);
 }else if(cold){
  await page.locator('.lp-item[data-idx="1"]').tap();
  assert.equal(await page.locator('.lp-item').count(),13);
  await waitIndex(1);
  await page.locator('[data-v9-page="02"] #providerTrigger').tap();
  await page.locator('[data-v9-page="02"] #holo[aria-hidden=false]').waitFor();
  console.log('02 interactive before releasing',stall);
  if(stall==='sticker'){
   assert.equal(await page.evaluate(()=>!!window.MaoStickerBulk),false);
   await page.locator('[data-v9-page="02"] #holoClose').tap();
   await page.locator('#deckUi > #backBtn').tap();
   await page.waitForFunction(()=>!opened&&!isAnimating);
   await page.locator('.lp-item[data-idx="10"]').tap();
   await waitIndex(10);
   const host=page.locator('[data-v9-page="11"]');
   await host.locator('#addBtn').tap();
   await host.locator('#libName').fill('延迟测试');
   await host.locator('#createSave').tap();
   await host.locator('.upload-cell').tap();
   await host.locator('#chooseUrl').tap();
   await host.locator('#urlInput').fill(origin+'/assets/icon-192.png');
   await host.locator('#urlDesc').fill('原单张');
   await host.locator('#urlImport').tap();
   await host.getByText('原单张',{exact:true}).waitFor();
   await host.locator('.upload-cell').tap();
   assert.equal(await host.locator('#chooseUrlBulk').count(),0);
   const {release}=JSON.parse(await fs.readFile(folder+'/pwa-release.json','utf8'));
   assert.equal(pendingAsset?.searchParams.get('mao_rev'),release);
   console.log('11 original single URL OK while bulk pending',release);
   releaseBridge();
   await page.waitForLoadState('load');
   await host.locator('#chooseUrlBulk').tap();
   await host.locator('#urlBulkInput').fill('新批量：'+origin+'/assets/icon-512.png');
   await host.locator('#urlBulkImport').tap();
   await host.locator('#urlBulkResult').filter({hasText:'已导入 1 张'}).waitFor();
   await host.locator('#urlBulkClose').tap();
   await host.getByText('原单张',{exact:true}).waitFor();
   await host.getByText('新批量',{exact:true}).waitFor();
   await page.locator('#deckUi > #backBtn').tap();
   await page.waitForFunction(()=>!opened&&!isAnimating);
   await page.locator('.lp-item[data-idx="10"]').tap();
   await waitIndex(10);
   assert.equal(await host.locator('#chooseUrlBulk').count(),1);
   assert.equal(await host.locator('#urlBulkOverlay').count(),1);
   console.log('11 late bulk import and re-entry OK');
  }else{
   releaseBridge();
   await page.waitForLoadState('load');
   await page.locator('[data-v9-page="02"] #holoClose').tap();
   await page.locator('#deckUi > #backBtn').tap();
   await page.waitForFunction(()=>!opened&&!isAnimating);
   await page.locator('.lp-item[data-idx="4"]').tap();
   await waitIndex(4);
   const sw=page.locator('[data-v9-page="05"] #ownAvatarGraySwitch');
   const orig=await sw.getAttribute('aria-checked');
   await sw.tap();assert.notEqual(await sw.getAttribute('aria-checked'),orig);
   await sw.tap();assert.equal(await sw.getAttribute('aria-checked'),orig);
   console.log('05 avatar switch restored',orig);
  }
  assert.deepEqual(err,[]);
 }else{
 if(process.env.HISTORY){
  await page.locator('.lp-item[data-idx="12"]').tap();
  await waitIndex(12);
 }else{
 const audit=async(key,stage)=>{
  const metrics=await page.evaluate(()=>{
   const slot=screens[currentIdx],host=slot?.firstElementChild;
   const layer=host?.shadowRoot?.querySelector('[part~=mao-apple-arrival]')||host;
   return {ms:Math.round(performance.now()-window.lastTap),idx:currentIdx,num:backNum.textContent,
    liquid:liquid.offsetWidth,liquidAlpha:getComputedStyle(liquid).opacity,deckAlpha:getComputedStyle(deck).opacity,
    launch:getComputedStyle(launchpad).opacity,warp:getComputedStyle(backNum).animationName,
    pages:screens.filter(s=>s.getClientRects().length).length,
    top:layer?.getBoundingClientRect().top,alpha:layer&&getComputedStyle(layer).opacity};
  });
  const image=await shot(key+'-'+stage);
  const [ink]=await countInk(image);
  console.log('AUDIT',JSON.stringify({key,stage,ink,...metrics}));
  if(stage==='settled'||stage==='directory')assert.ok(ink>100,key+' '+stage);
  if(stage==='settled'&&!android)assert.equal(metrics.pages,1);
 };
 if(live)await page.evaluate(()=>document.addEventListener('click',()=>window.lastTap=performance.now(),true));
 const reset=()=>page.evaluate(()=>{
  window.framesSeen=[];
  if(window.sampling)return;
  window.sampling=true;
  function frame(t){
   if(opened&&currentIdx>=0&&!deck.inert&&framesSeen.length<250){
    const h=screens[currentIdx].firstElementChild;
    const layer=!deck.hasAttribute('data-mao-apple-paint')&&currentIdx!==0?screens[currentIdx]:h.shadowRoot?.querySelector('[part~=mao-apple-arrival]')||h;
    const a=layer.getAnimations().find(x=>['contentIn','appleForegroundIn'].includes(x.animationName));
    framesSeen.push([Math.round(t),currentIdx,deckPosition(),Number(getComputedStyle(layer).opacity),a?.currentTime??null,Number(getComputedStyle(deck).opacity),getComputedStyle(h).transform]);
   }
   requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
 });
 const shot=name=>page.screenshot({path:out+'/'+name+'.png',scale:'css'});
 async function record(key){
  const first=await shot(key+'-start');
  // Android retains .anim with a finished, filled animation.
  await page.waitForFunction(android=>{
   const slot=screens[currentIdx];
   const done=android?slot.getAnimations({subtree:true}).filter(a=>a.animationName==='contentIn').every(a=>a.playState==='finished'):!slot.classList.contains('anim');
   return done&&Number(getComputedStyle(deck).opacity)===1;
  },android);
  // Keep the early sample. At 740ms the foreground may have finished while
  // the original 65% liquid veil is still fading until 900–980ms.
  const veil=await page.evaluate(()=>({alpha:+getComputedStyle(liquid).opacity,width:liquid.offsetWidth,ms:Math.round(performance.now()-window.lastTap)}));
  const last=await shot(key+'-end');
  const pixels=await countInk(first,last);
  console.log('PIXELS',key,...pixels);
  if(live&&!android&&/^\d{2}$/.test(key)){
   console.log('EARLY',key,veil,pixels);
   if(pixels[1]<=100){
    assert.ok(veil.alpha>0&&veil.width>0,'Blank without a visible liquid veil '+key);
    const contrast=await page.evaluate(async data=>{
     const image=new Image();image.src='data:image/png;base64,'+data;await image.decode();
     const c=document.createElement('canvas');c.width=image.width;c.height=image.height;
     const ctx=c.getContext('2d');ctx.drawImage(image,0,0);
     const pixels=ctx.getImageData(16,84,c.width-32,275).data;
     let count=0;for(let i=0;i<pixels.length;i+=4)if(pixels[i]+pixels[i+1]+pixels[i+2]<645)count++;
     return count;
    },last.toString('base64'));
    console.log('VEILED',key,contrast);
    assert.ok(contrast>100,'No visible text underneath liquid '+key);
   }
   await page.waitForFunction(()=>liquid.hidden&&liquid.offsetWidth===0&&Number(getComputedStyle(liquid).opacity)===0,null,{timeout:1400});
   // audit('settled') below separately checks the original dark threshold.
  }else assert.ok(pixels[1]>100);
  if(key.startsWith('to-'))assert.ok(pixels[0]>100,'Blank arrival '+key);
  const f=await page.evaluate(()=>framesSeen);
  await fs.writeFile(out+'/'+key+'.json',JSON.stringify(f));
  console.log(key,f.length,Math.min(...f.map(x=>x[3])),f.filter(x=>x[3]>0&&x[3]<1).length,f.at(-1));
 }
 if(!process.env.DIRECTORY){
 await page.locator('.lp-item[data-idx="0"]').tap();
 await waitIndex(0);
 await reset();
 await gesture(-240,0);
 await gesture(240,0);
 await page.waitForFunction(()=>!isAnimating);
 assert.equal(await page.evaluate(()=>currentIdx),0);console.log('reverse OK');
 await record('reverse');
 for(const i of [...Array.from({length:13},(_,i)=>i),...Array.from({length:12},(_,i)=>11-i)]){
  const from=await page.evaluate(()=>currentIdx);
  if(i===from)continue;
  await reset();
  await gesture(i>from?-240:240,0);
  await waitIndex(i);
  await record('to-'+from+'-'+i);
  if(i===5)await page.setViewportSize({width:390,height:from===4?730:844});
 }
 }
 for(const [i,[key,action,panel,close]] of cases.entries()){
   if(await page.locator('#deck').evaluate(el=>el.classList.contains('active'))){
    await tap(page.locator('#deckUi > #backBtn'));
    await page.waitForFunction(()=>!opened&&!isAnimating);
   }
   await reset(); await tap(page.locator('.lp-item[data-idx="'+i+'"]'));
   if(live)await audit(key,'enter');
   await waitIndex(i);
   const host=page.locator('.screen[data-integrated-page="'+key+'"] .v9-shadow-host');
   await record(key);
   if(live){await page.waitForFunction(()=>getComputedStyle(liquid).opacity==='0');await audit(key,'settled');}
   const button=host.locator(action);
   if(panel) {
    await tap(button);
    const overlay=host.locator(panel);
    await page.waitForFunction(([k,p])=>document.querySelector('[data-v9-page="'+k+'"]').shadowRoot.querySelector(p)?.getAttribute('aria-hidden')==='false',[key,panel]);
    await overlay.waitFor({state:'visible'});
    const box=await overlay.boundingBox();
    assert.ok(box&&box.width>0&&box.height>0);
    if(i===10||i===11){
     await gesture(-240,0);await page.waitForFunction(()=>!isAnimating);
     assert.equal(await page.evaluate(()=>currentIdx),i);
     assert.equal(await overlay.getAttribute('aria-hidden'),'false');
    }
    if(live)await audit(key,'panel');
    const closeButton=overlay.locator(close).filter({visible:true}).first();
    if(android && key==='01'){
     // Avoid Playwright's automatic scrollIntoView in the native snap deck.
     await page.waitForFunction(()=>getComputedStyle(screens[0].firstElementChild.shadowRoot.getElementById('glass')).opacity==='1');
     const b=await closeButton.boundingBox();
     assert.ok(b&&b.x>=0&&b.x+b.width<=page.viewportSize().width,JSON.stringify(b));
     await page.touchscreen.tap(b.x+b.width/2,b.y+b.height/2);
    }else await tap(closeButton);
    await page.waitForFunction(([k,p])=>document.querySelector('[data-v9-page="'+k+'"]').shadowRoot.querySelector(p)?.getAttribute('aria-hidden')==='true',[key,panel]);
   }else{
    const orig=await button.getAttribute('aria-pressed');
    await tap(button);
    const updated=await button.getAttribute('aria-pressed');
    assert.notEqual(updated,orig);
    await tap(button);
    assert.equal(await button.getAttribute('aria-pressed'),orig);
   }
   if(i===10||i===11){
    await gesture(-240,0);await waitIndex(i+1);
    await gesture(240,0);await waitIndex(i);
    console.log(key,'modal lock and release OK');
   }
   console.log(key,'tap OK');
   if(live){
    await tap(page.locator('#deckUi > #backBtn'));
    await audit(key,'return');
    await page.waitForFunction(()=>!opened&&!isAnimating);
    await audit(key,'directory');
   }
  }
 }
 await page.goBack({waitUntil:'load'});
 await page.evaluate(async()=>{const registration=await navigator.serviceWorker.ready;await registration.update();});
 await page.locator('[data-drag="app_settings"]').tap();
 await page.locator('.lp-item[data-idx="1"]').tap();
 await waitIndex(1);
 await page.locator('[data-v9-page="02"] #providerTrigger').tap();
 await page.locator('[data-v9-page="02"] #holo[aria-hidden=false]').waitFor();
 console.log('history and warm OK',await page.evaluate(()=>!!navigator.serviceWorker.controller),err);
 assert.deepEqual(err,[]);
 }
}finally{releaseBridge();await ctx.close();server.close();}
