import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit';
const browser=await(apple?webkit:chromium).launch(apple?{}:{executablePath:process.env.CHROMIUM_PATH||undefined});
const server=await startPwaBuiltServer({root:process.env.DIST||'dist'});
const apps=[
 ['music','music/music.html','.tabbar','.tabbar .tab'],
 ['cafe','cafe/cafe.html','.cafe-nav','.cafe-nav button'],
 ['live_room','companion/live.html','.live-controls','.live-controls button,.live-controls input'],
 ['finance','wallet/finance.html','#sheet .modal-sheet','#sheet .sheet-btn'],
 ['shop','wallet/shop.html','#detailView .buy-bar','#detailView .buy-bar button'],
 ['takeout','wallet/takeout.html','#cartBar','#checkoutBtn']
];
try{
 const context=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
 await context.route('**/*',r=>new URL(r.request().url()).origin===server.origin?r.continue():r.abort());
 await context.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-LIFEVIEWTEST01',role:'user',status:'active'}}}));
 await context.addInitScript(()=>{
  localStorage.setItem('char_peek_enabled','0');localStorage.ai_custom_characters=JSON.stringify([{id:'test-role',name:'合成角色',persona:'合成',createdAt:1}]);
  const vv=visualViewport;let ratio=1;
  Object.defineProperty(vv,'height',{get:()=>Math.round(innerHeight*ratio),configurable:true});
  window.__lifeViewport=r=>{ratio=r;vv.dispatchEvent(new Event('resize'));};
 });
 const page=await context.newPage();page.setDefaultTimeout(24000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const tap=async selector=>{
  const point=await page.waitForFunction(sel=>{const el=document.querySelector(sel);if(!el||el.disabled)return null;const r=el.getBoundingClientRect(),x=(r.left+r.right)/2,y=(r.top+r.bottom)/2,hit=document.elementFromPoint(x,y);return r.width&&r.height&&y<=visualViewport.height&&(hit===el||el.contains(hit))?{x,y}:null},selector);
  const {x,y}=await point.jsonValue();await page.touchscreen.tap(x,y);
 };
 async function launch(id,url){
   await page.setViewportSize({width:390,height:844});
   await page.goto(server.origin+'/index.html',{waitUntil:'domcontentloaded'});
   const tile=page.locator('[data-drag="app_'+id+'"]').first();
   assert.equal(await tile.getAttribute('data-href'),url);
   // Resolve the actual app destination from the desktop's registered tile.
   // The app controls below are tapped at their observed hit-test positions.
   // Avoid coupling this viewport regression to the separately tested desktop transition.
   await page.goto(server.origin+'/'+url,{waitUntil:'domcontentloaded'});
   await page.waitForURL(u=>u.pathname.endsWith('/'+url));
 }
 const check=async (bar,controls,label)=>{
  const data=await page.evaluate(({bar,controls})=>{
   const rect=el=>{const r=el.getBoundingClientRect(),x=(r.left+r.right)/2,y=(r.top+r.bottom)/2,hit=document.elementFromPoint(x,y);return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,width:r.width,height:r.height,hit:hit===el||el.contains(hit)}};
   return {v:visualViewport.height,w:visualViewport.width,bar:rect(document.querySelector(bar)),controls:[...document.querySelectorAll(controls)].map(rect),overflow:document.documentElement.scrollWidth>innerWidth};
  },{bar,controls});
  assert.equal(data.overflow,false,label);assert.ok(data.bar.bottom<=data.v+1,label+JSON.stringify(data));
  assert.ok(data.controls.length>0&&data.controls.every(t=>t.top>=0&&t.bottom<=data.v+1&&t.left>=-1&&t.right<=data.w+1&&t.hit),label+JSON.stringify(data));
  console.log(label,JSON.stringify({visible:data.v,bottom:data.bar.bottom,controls:data.controls.length}));return data;
 };
 for(const [id,url,bar,controls] of apps.filter(app=>!process.env.LIFE_ONLY||process.env.LIFE_ONLY.split(',').includes(app[0]))){
   await launch(id,url);
   if(id==='finance')await tap('.side-btn');
   if(id==='shop')await tap('[onclick^="openDetail("]');
   if(id==='takeout'){await tap('.shop-card');await tap('.dish-card button[onclick^="addDish("]');}
   await page.locator(bar).waitFor({state:'visible'});
   for(const width of [360,390,430,600]){
      await page.setViewportSize({width,height:844});
      for(const ratio of [1,.84,.91]){
        await page.evaluate(r=>window.__lifeViewport(r),ratio);
        // Wait for the actual painted geometry, not an arbitrary timer: some
        // mobile engines commit a resized fixed layer on a later frame.
        await page.waitForFunction(({bar,controls})=>{
          const v=visualViewport.height, b=document.querySelector(bar)?.getBoundingClientRect();
          return b&&b.bottom<=v+1&&[...document.querySelectorAll(controls)].every(e=>{const r=e.getBoundingClientRect();return r.top>=0&&r.bottom<=v+1;});
        },{bar,controls},{timeout:2000});
        await check(bar,controls,id+' '+width+' '+ratio);
      }
   }
   // Keyboard-like shrink leaves the shell unchanged; do not use that as a toolbar measurement.
   const before=await check(bar,controls,id+' before keyboard');
   await page.evaluate(()=>window.__lifeViewport(.5));await page.waitForTimeout(150);
   assert.ok(Math.abs(await page.locator(bar).evaluate(el=>el.getBoundingClientRect().bottom)-before.bar.bottom)<2);
   await page.evaluate(()=>window.__lifeViewport(.84));await page.waitForTimeout(150);
   if(id==='music'){for(const key of ['search','library','hotlist','home']){await tap('.tabbar [data-tab="'+key+'"]');await page.locator('#page-'+key+'.active').waitFor();await check(bar,controls,id+' '+key);}}
   if(id==='cafe'){for(const key of ['menu','stock','shop','partner','overview']){const selector='.cafe-nav [data-tab="'+key+'"]';await tap(selector);await page.locator(selector+'.active').waitFor();await check(bar,controls,id+' '+key);}}
   if(id==='live_room'){await tap('#likeBtn');await page.waitForFunction(()=>Number(document.querySelector('#likeCount').textContent)>0);await tap('#giftBtn');await page.locator('#giftSheet.open').waitFor();await page.waitForFunction(()=>document.querySelector('#giftSheet .gift-panel').getBoundingClientRect().bottom<=visualViewport.height+1);await check('#giftSheet .gift-panel','#giftSheet .gift-item',id+' gifts');await tap('#giftMask');}
   if(id==='finance'){await tap('#sheet .btn-cancel');await page.locator('#sheet').waitFor({state:'hidden'});}
   if(id==='shop'){await tap('#detailView .buy-btn');await page.locator('#payView:visible').waitFor();await check('#payView .buy-bar','#payView .buy-btn',id+' payment confirmation (not submitted)');}
   if(id==='takeout'){await tap('#checkoutBtn');await page.locator('#checkoutOverlay.open').waitFor();await check('#checkoutOverlay .sheet','#checkoutOverlay .primary-btn',id+' confirmation (not submitted)');await tap('#checkoutOverlay .sheet-close');}
 }
 assert.deepEqual(errors,[]);
 console.log('PASS life app bottom controls',apple?'WebKit':'Chromium');
}finally{await browser.close();await server.close();}
