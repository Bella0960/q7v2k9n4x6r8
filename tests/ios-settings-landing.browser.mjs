import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import {webkit,chromium,devices} from 'playwright';
import worker from '../worker.js';
const engine=process.env.ENGINE||'webkit';
const folder=process.env.DIST||'dist';
const fixture={id:'MAO-TESTTESTTEST0001',username:'QA Synthetic',role:'user',status:'active'};
const assets={async fetch(request){
 const u=new URL(request.url);const name=u.pathname.replace(/^\//,'')||'index.html';
 if(name.includes('..'))return new Response(null,{status:400});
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
const device=devices[process.env.MODEL||'iPhone 13'];
const out=process.env.OUT||'test-results/ios-settings';
await fs.mkdir(out,{recursive:true});
const ctx=await (engine==='webkit'?webkit:chromium).launchPersistentContext('',{...device,serviceWorkers:'allow',reducedMotion:process.env.MOTION||'no-preference',...(engine==='chromium'?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}:{})});
try{
 await ctx.addCookies([{name:'mao_synthetic',value:'1',url:origin}]);
 await ctx.route(/^https?:\/\/(?!127\.0\.0\.1:)/,r=>r.abort());
 const page=ctx.pages()[0]||await ctx.newPage();page.setDefaultTimeout(18000);const err=[];
 page.on('pageerror',e=>err.push(String(e)));page.on('console',m=>{if(m.type()==='error'&&/V9 page/.test(m.text()))err.push(m.text());});
 await page.goto(origin+'/index.html',{waitUntil:'load'});await page.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:18000});
 await page.locator('[data-drag="app_settings"]').tap();
 await page.waitForURL('**/settings/settings.html',{waitUntil:'load'});
 const variant = process.env.VIEWPORT || '3';
 const standalone = ['1','2','3'].includes(variant), trace = process.env.TRACE==='1';
 const directEntry = process.env.DIRECT_ENTRY==='1';
 if (process.env.VIEWPORT || trace || directEntry) {
  const flags=new URLSearchParams();
  if(directEntry)flags.set('page','02');
  if(process.env.VIEWPORT)flags.set('qaSettingsViewport',variant);
  if(trace)flags.set('qaSettingsTrace','1');
  await page.goto(origin+'/settings/settings.html?'+flags);
 }
 assert.equal(await page.getAttribute('meta[name=mao-account-id]','content'),fixture.id);
 assert.equal(await page.evaluate(()=>!!window.__MAO_APPLE_VIEWPORT__),standalone);
 assert.equal(await page.getByLabel('设置本机诊断').count(),trace?1:0);
const cases=[
 ['01','#nameTrigger','#glass','#glassClose'],
 ['02','#providerTrigger','#holo','#holoClose'],
 ['03','#openService','#servicePage','button[data-back="servicePage"]'],
 ['04','#openPermissions','#permissionsPage','button[data-close-sub]'],
];
const tap=async el=>el.tap();
const waitIndex=async idx=>page.waitForFunction(i=>currentIdx===i&&!isAnimating&&window.__V9_MOUNT__?.mounted.includes(PAGE_LABELS[i]),idx);
 const cdp=engine==='chromium'?await ctx.newCDPSession(page):null;
 const countInk=(...shots)=>page.evaluate(async shots=>Promise.all(shots.map(async data=>{
   const img=new Image();img.src='data:image/png;base64,'+data;await img.decode();
   const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;
   const c=canvas.getContext('2d');c.drawImage(img,0,0);
   const bytes=c.getImageData(16,84,img.width-32,275).data;
   let dark=0;for(let j=0;j<bytes.length;j+=4)if(bytes[j]+bytes[j+1]+bytes[j+2]<495)dark++;
   return dark;
  })),shots.map(b=>b.toString('base64')));
 const sleep=ms=>new Promise(r=>setTimeout(r,Math.max(0,ms)));
 const route=process.env.RUN||'normal';
 const compareVoice=route==='direct-and-swipe';
 const wholeDeck=route==='all-touch';
 const retarget=route==='retarget';
 let voiceDirect;
 const inkAgreement=(a,b)=>page.evaluate(async imgs=>{
   const images=await Promise.all(imgs.map(async src=>{const image=new Image();image.src='data:image/png;base64,'+src;await image.decode();return image;}));
   const canvas=document.createElement('canvas');canvas.width=images[0].width;canvas.height=images[0].height;
   const ctx=canvas.getContext('2d');
   const samples=images.map(i=>{ctx.drawImage(i,0,0);return ctx.getImageData(16,92,canvas.width-32,265).data;});
   let union=0,same=0;
   for(let i=0;i<samples[0].length;i+=4){const flags=samples.map(p=>p[i]+p[i+1]+p[i+2]<495);if(flags.some(Boolean))union++;if(flags.every(Boolean))same++;}
   return union?same/union:0;
 },[a,b].map(x=>x.toString('base64')));
 if(!directEntry)await tap(page.locator('.lp-item[data-idx="1"]'));await waitIndex(1);
 await page.waitForFunction(()=>getComputedStyle(liquid).opacity==='0');
 await page.evaluate(()=>{
  window.logTouch=[];
  for(const k of ['touchstart','touchend','touchcancel'])document.addEventListener(k,e=>logTouch.push([k,e.isTrusted,e.touches.length,e.changedTouches.length]),true);
 });
 const snap=async (name,t0=Date.now())=>{
  const meta=await page.evaluate(()=>{
   const h=screens[currentIdx].firstElementChild;
   const css=getComputedStyle(h),ss=getComputedStyle(screens[currentIdx]);
   const hit=document.elementFromPoint(innerWidth/2,184),host=hit?.closest('[data-v9-page]');
   const n=screens[2].firstElementChild,root=n.shadowRoot;
   const shell=root?.querySelector('.shell'),back=root?.querySelector('.backdrop');
   return {voice:[getComputedStyle(n).overflowY,shell&&getComputedStyle(shell).paddingTop,back?.getBoundingClientRect().top,n.scrollTop],phone:[phone.scrollLeft,phone.scrollTop,phone.scrollWidth,phone.scrollHeight],deckBox:[deck.getBoundingClientRect().left,deck.getBoundingClientRect().top],root:[scrollX,scrollY,document.body.scrollLeft],slotScroll:[screens[currentIdx].scrollLeft,screens[currentIdx].scrollTop],deckTop:deck.scrollTop,host:[h.scrollLeft,h.scrollTop],i:currentIdx,num:backNum.textContent,lock:isAnimating,left:deck.scrollLeft,logical:deckPosition(),visible:deck.querySelectorAll("[data-mao-slot-visible]").length,w:deck.clientWidth,vv:[visualViewport.width,visualViewport.height,visualViewport.offsetLeft],box:Math.round(h.getBoundingClientRect().left),slot:ss.transform,contain:ss.contain,layer:css.transform,alpha:css.opacity,inert:[deck.inert,screens[currentIdx].inert,h.inert],snap:getComputedStyle(deck).scrollSnapType,hit:host?.dataset.v9Page||hit?.id,child:host?.shadowRoot.elementFromPoint(innerWidth/2,184)?.tagName,touch:logTouch.at(-1)};
  });
  const start=Date.now()-t0;
  const bytes=await page.screenshot({scale:'css',path:out+'/'+name+'.png'});
  if(compareVoice&&name==='voice-direct')voiceDirect=bytes;
  if(compareVoice&&name==='forward-2000'){const score=await inkAgreement(voiceDirect,bytes);assert.ok(score>.92,'Visible 03 must match direct entry: '+score);}
  const result={name,start,end:Date.now()-t0,...meta};
  result.ink=(await countInk(bytes))[0];
  console.log(JSON.stringify(result));return result;
 };
 const gesture=async(name,dir,terminal='end',resize=false)=>{
  const width=await page.evaluate(()=>deck.clientWidth);
  const x=dir>0?width-14:14,y=184;
  await page.evaluate(()=>window.seq=(window.seq||0)+1);
  async function fire(type,n){
   const pos=Math.round(x-dir*width*.74*n/12);
   if(cdp)return cdp.send('Input.dispatchTouchEvent',{type:'touch'+type[0].toUpperCase()+type.slice(1),touchPoints:['cancel','end'].includes(type)?[]:[{x:pos,y}]});
   return page.evaluate(({type,pos,y})=>{
    if(type==='start'){
     const hit=document.elementFromPoint(pos,y);
     window.targetNode=hit.shadowRoot?.elementFromPoint(pos,y)||hit;
    }
    const t={identifier:window.seq,clientX:pos,clientY:y,target:targetNode},ev=new Event('touch'+(type==='empty'?'end':type),{bubbles:true,cancelable:false,composed:true});
    Object.defineProperties(ev,{touches:{value:['start','move'].includes(type)?[t]:[]},changedTouches:{value:type==='empty'?[]:[t]}});
    (type==='end'&&window.__testRetargetEnd?window:targetNode).dispatchEvent(ev);
   },{type,pos,y});
  }
  await fire('start',0);
  for(let n=1;n<=12;n++){
   await fire('move',n);await sleep(compareVoice?7:42);
   if(resize&&n===6)await page.setViewportSize({width,height:575});
  }
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
  const preview=await snap(name+'-drag');
  if(name==='forward'||name==='empty')assert.deepEqual(preview.voice.slice(0,2),['auto','84px']);
  assert.ok(preview.ink>100,name+' preview');
  if(variant==='3'){
   assert.equal(preview.visible,2);
   assert.ok(Math.abs(preview.box+dir*width*.74)<2,'Finger tracking '+preview.box);
  }
  if((compareVoice&&name==='forward')||wholeDeck)assert.equal(preview.snap,'none');
  if(retarget&&name==='forward')await page.evaluate(()=>{
   window.__testRetargetEnd=true;
   window.__testRequestFrame=window.requestAnimationFrame;
   window.requestAnimationFrame=()=>-1;
  });
  const t=Date.now();await fire(terminal,12);
  if(retarget&&name==='forward'){
   await page.waitForFunction(()=>currentIdx===2&&!isAnimating,null,{polling:40,timeout:1600});
   await page.evaluate(()=>{
    window.requestAnimationFrame=window.__testRequestFrame;
    delete window.__testRequestFrame;delete window.__testRetargetEnd;
   });
  }

  let r;
  for(const ms of (wholeDeck?(variant==='3'?[900,1750]:[900]):[100,500,900,2000,3000])){
   await sleep(t+ms-Date.now());
   r=await snap(name+'-'+ms,t);
   assert.ok(r.ink>100,r.name+' blank');
   if(standalone)assert.equal(r.left,0,'variant does not use the native horizontal scroll layer');
   if((variant==='2'||variant==='3')&&ms>=900) {
    assert.equal(r.visible,1,'recovery keeps exactly one layout participant');
    assert.equal(r.contain,'none','the current page must not be layout-contained');
    if(variant==='3'&&ms>=1500)assert.deepEqual(await page.evaluate(()=>{
     const active=screens[currentIdx],css=getComputedStyle(active);
     return [screens.filter(s=>s.getClientRects().length).length,css.visibility,css.overflow,css.transform,getComputedStyle(deck).overflow,liquid.offsetWidth];
    }),[1,'visible','visible','none','visible',0]);
   }
   if(trace&&name==='forward'&&ms===3000){
    const line=await page.getByLabel('设置本机诊断').textContent();
    assert.match(line,/1500ms 03 \/ 03.*P 11/);
    assert.doesNotMatch(line,new RegExp(fixture.id));
   }
   if(compareVoice||wholeDeck||retarget)assert.equal(r.snap,'none','Apple native snap must not resume after release');
   // Fault injection only. Check recovery without moving the deck itself.
   if(ms===500&&route==='offset'&&name==='forward')await page.evaluate(()=>{phone.scrollLeft=deck.clientWidth});
  }
  return r;
 };
 async function clickPanel(i){
  const [key,action,panel,close]=cases[i],host=page.locator('[data-v9-page="'+key+'"]');
  const press=async el=>{
   if(process.env.AUTO)return el.tap({timeout:5000});
   await el.waitFor({state:'visible',timeout:5000});
   if((await el.boundingBox()).y+22>page.viewportSize().height)await el.evaluate(e=>e.scrollIntoView({block:'nearest',inline:'nearest'}));
   const b=await el.boundingBox();
   assert.ok(b&&b.x+b.width/2>0&&b.x+b.width/2<page.viewportSize().width&&b.y+b.height/2<page.viewportSize().height,JSON.stringify(b));
   await page.touchscreen.tap(b.x+b.width/2,b.y+b.height/2);
  };
  await press(host.locator(action));
  const modal=host.locator(panel+'[aria-hidden=false]');
  await modal.waitFor({timeout:5000});
  if(!process.env.AUTO)await modal.evaluate(async el=>{await Promise.all(el.getAnimations().filter(a=>a.effect.getTiming().iterations===1).map(a=>a.finished.catch(()=>{})))});
  if(!process.env.AUTO)await snap('opened-'+key);
  await press(modal.locator(close).filter({visible:true}).first());
  await modal.waitFor({state:'hidden',timeout:5000});
  await snap('closed-'+key);
  console.log('TAP',key,action,'OK');
 }
 if(compareVoice){
  const index=async()=>{await tap(page.locator('#deckUi > #backBtn'));await page.waitForFunction(()=>!opened&&!isAnimating);};
  await index();
  await tap(page.locator('.lp-item[data-idx="2"]'));await waitIndex(2);
  await page.waitForFunction(()=>!screens[2].classList.contains('anim')&&getComputedStyle(liquid).opacity==='0');
  const direct=await snap('voice-direct');
  assert.ok(direct.i===2&&direct.num==='03'&&Math.abs(direct.box)<2&&direct.ink>100&&direct.hit==='03');
  await clickPanel(2);
  await index();
  await tap(page.locator('.lp-item[data-idx="1"]'));await waitIndex(1);
  await page.waitForFunction(()=>getComputedStyle(liquid).opacity==='0');
 }
 if(wholeDeck){
  await tap(page.locator('#deckUi > #backBtn'));await page.waitForFunction(()=>!opened&&!isAnimating);
  await tap(page.locator('.lp-item[data-idx="0"]'));await waitIndex(0);
  await page.waitForFunction(()=>getComputedStyle(liquid).opacity==='0');
  const progress=[...Array.from({length:12},(_,i)=>[i+1,1]),...Array.from({length:12},(_,i)=>[11-i,-1])];
  for(const [idx,dir] of progress){
   const key=String(idx+1).padStart(2,'0');
   const pic=await gesture((dir===1?'forward-':'reverse-')+key,dir);
   assert.ok(pic.i===idx&&pic.num===key&&!pic.lock&&Math.abs(pic.box)<2&&!pic.inert.some(Boolean)&&pic.hit===key,key+' '+JSON.stringify(pic));
  }
  assert.deepEqual(err,[]);
  console.log('PASS all 13 pages traversed horizontally, in both directions');
 }else{
 const startFrame=await snap('start');
 if(variant==='3')assert.ok(startFrame.ink>100,'directory entrance must finish visible');
 let bad=false;
 // WPE WebKit exposes taps but no trusted drag API. Chromium runs CDP
 // touch events with the iPhone profile. Only WebKit injects missing IDs.
 assert.ok(!cdp || (route!=='empty'&&!retarget));
 for(const [label,dir,end,i,resize] of route==='empty'?[['empty',1,'empty',2],['again',1,'end',3]]:
    [['forward',1,'end',2,route==='resize'],['next',1,'end',3],['reverse',-1,'end',2],['cancel',-1,'cancel',2],['back',-1,'end',1]]){
  const r=await gesture(label,dir,end,resize);
  const ok=r.i===i&&r.num===cases[i][0]&&!r.lock&&Math.abs(r.box)<2&&r.ink>100&&!r.inert.some(Boolean)&&r.hit===r.num;
  if(!ok)bad=true;
  else if(!process.env.SWIPEONLY&&route!=='scroll')await clickPanel(i);
  if(label==='forward'&&route==='scroll'){
   await page.evaluate(()=>{screens[2].firstElementChild.scrollTop=220;});
  }
  if(label==='reverse'&&route==='scroll'){
   assert.equal(r.voice[3],220);
   const bounds=await page.evaluate(()=>{
    const a=screens[2],h=a.firstElementChild,b=h.shadowRoot.querySelector('.backdrop'),s=h.shadowRoot.querySelector('#servicePage');
    const main=h.shadowRoot.querySelector('[part~=mao-apple-arrival]');
    const sample=()=>[main.getBoundingClientRect().top,h.getBoundingClientRect().top,b.getBoundingClientRect().top,s.getBoundingClientRect().top];
    const result=[sample()];a.classList.add('anim');const m=main.getAnimations()[0];m.pause();
    for(const n of [0,140,320,630]){m.currentTime=n;result.push(sample())}
    a.classList.remove('anim');return result;
   });
   console.log('fixed bounds',bounds);
   for(const f of bounds)assert.deepEqual(f.slice(1),bounds[0].slice(1));
   assert.equal(bounds[1][0]-bounds[0][0],14);break;
  }
  if(process.env.SHORT&&label==='next')break;
  if(resize)await page.setViewportSize({width:390,height:844});
 }
 console.log('END',route,engine,bad,err);assert.ok(!bad);assert.deepEqual(err,[]);
 }
}finally{await ctx.close();server.closeAllConnections();server.close();}
