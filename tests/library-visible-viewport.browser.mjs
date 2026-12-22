import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit';
const engine=apple?webkit:chromium;
const browser=await engine.launch({executablePath:apple?(process.env.WEBKIT_PATH||undefined):(process.env.CHROMIUM_PATH||undefined)});
const server=await startPwaBuiltServer({root:process.env.DIST||'dist'});
try {
  const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
  await ctx.route(/^https?:\/\//,r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
  await ctx.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}}));
  await ctx.addInitScript(()=>{
    if(!location.pathname.endsWith('/library/library.html')) return;
    const vv=visualViewport, original=vv.height;
    let ratio=.84;
    Object.defineProperty(vv,'height',{get:()=>Math.round(innerHeight*ratio),configurable:true});
    window.__setReadingTestViewport=(next)=>{ratio=next;vv.dispatchEvent(new Event('resize'));};
    window.__readingOriginalViewport=original;
  });
  const page=await ctx.newPage(); page.setDefaultTimeout(20000);
  await page.goto(server.origin+'/index.html');
  const tap=async selector=>{
    const point=await page.waitForFunction(sel=>{
      const el=document.querySelector(sel);if(!el)return null;
      const r=el.getBoundingClientRect(),x=(r.left+r.right)/2,y=(r.top+r.bottom)/2;
      const hit=document.elementFromPoint(x,y);
      return r.width&&r.height&&(hit===el||el.contains(hit))?{x,y}:null;
    },selector);
    const {x,y}=await point.jsonValue(); await page.touchscreen.tap(x,y);
  };
  const tile=page.locator('[data-drag=app_library]').first();
  await tile.scrollIntoViewIfNeeded();
  await tap('[data-drag=app_library]');
  await page.waitForURL('**/library/library.html');
  await page.locator('#homeView:not(.is-hidden)').waitFor();
  const geometry=()=>page.evaluate(()=>{
    const shell=document.querySelector('.phone-mockup').getBoundingClientRect(),bar=document.querySelector('#tabbar').getBoundingClientRect();
    const tabs=[...document.querySelectorAll('#tabbar button')].map(el=>{
      const r=el.getBoundingClientRect(),x=(r.left+r.right)/2,y=(r.top+r.bottom)/2;
      const hit=document.elementFromPoint(x,y);
      return {route:el.dataset.route,top:r.top,bottom:r.bottom,hit:hit===el||el.contains(hit)};
    });
    return {visible:visualViewport.height,inner:innerHeight,shellBottom:shell.bottom,barBottom:bar.bottom,tabs};
  });
  const check=async name=>{const g=await geometry();console.log(name,JSON.stringify(g));assert.ok(g.visible>g.inner*.74-2);assert.ok(g.barBottom<=g.visible+1);assert.equal(g.tabs.length,3);assert.ok(g.tabs.every(t=>t.bottom<=g.visible+1&&t.top>=0&&t.hit));return g};
  if(process.env.BASELINE==='1'){
    const g=await geometry();console.log('BASELINE',JSON.stringify(g));assert.ok(g.barBottom>g.visible+30);assert.ok(g.tabs.every(t=>t.top>=g.visible));console.log('REPRO: all three original controls outside synthesized visible viewport');
  }else{
    await check('home');
    await tap('[data-route=shelf]');await page.waitForURL(u=>u.hash==='#shelf');await check('shelf');
    await tap('[data-route=settings]');await page.waitForURL(u=>u.hash==='#settings');await check('settings');
    await page.evaluate(()=>window.__setReadingTestViewport(.91));await page.waitForFunction(()=>Math.abs(document.querySelector('.phone-mockup').getBoundingClientRect().bottom-visualViewport.height)<2);
    const wider=await check('browser toolbar changed');
    await page.evaluate(()=>window.__setReadingTestViewport(.50));await page.waitForTimeout(100);
    assert.ok(Math.abs((await geometry()).shellBottom-wider.shellBottom)<2,'keyboard-like shrink must not compress reading shell');
    await page.evaluate(()=>window.__setReadingTestViewport(.91));
    await tap('[data-route=shelf]');await page.waitForURL(u=>u.hash==='#shelf');
    await tap('#shelfGrid [data-book-id]');
    await page.locator('#readerView:not(.is-hidden) #readerBody .reader-paragraph').first().waitFor();
    assert.ok((await geometry()).tabs.every(t=>!t.hit),'reader remains fullscreen; main navigation behind reader');
    await tap('#readerBack');await page.locator('#shelfView:not(.is-hidden)').waitFor();await check('reader back');
    await tap('[data-route=home]');await page.waitForURL(u=>u.hash==='#home');await check('home again');
    await tap('.maomao-global-home-indicator-hit-target');await page.waitForURL('**/index.html');
    console.log('PASS desktop→reading→three original tabs→reader→desktop, viewport changes');
  }
} finally{await browser.close();await server.close();}
