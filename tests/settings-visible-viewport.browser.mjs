import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit'; const engine=apple?webkit:chromium;
const browser=await engine.launch({executablePath:apple?undefined:process.env.CHROMIUM_PATH});const server=await startPwaBuiltServer({root:'dist'});
try{
 for (const width of (process.env.WIDS||"360,375,390,393,412,430,600,768").split(",").map(Number)){
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
 await ctx.route(/^https?:\/\//,r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
 await ctx.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}}));
 await ctx.addInitScript(()=>{if(!location.pathname.endsWith('/settings/settings.html'))return;
  let ratio=.84; const vv=visualViewport; Object.defineProperty(vv,'height',{get:()=>Math.round(innerHeight*ratio),configurable:true});window.__setAdapterTestRatio=(x)=>{ratio=x;vv.dispatchEvent(new Event('resize'));};
 });
 const page=await ctx.newPage();page.setDefaultTimeout(18000);
 const tap=async selector=>{const p=await page.waitForFunction(sel=>{const e=document.querySelector(sel);if(!e)return null;const r=e.getBoundingClientRect(),x=(r.left+r.right)/2,y=(r.top+r.bottom)/2,hit=document.elementFromPoint(x,y);return r.width&&r.height&&(hit===e||e.contains(hit))?{x,y}:null},selector);const {x,y}=await p.jsonValue();await page.touchscreen.tap(x,y);};
 await page.goto(server.origin+'/index.html');const tile=page.locator('[data-drag="app_settings"]');await tile.scrollIntoViewIfNeeded();await tap('[data-drag="app_settings"]');await page.waitForURL('**/settings/settings.html');
 await page.locator('.lp-item[data-idx="0"]').waitFor();
 const read=()=>page.evaluate(()=>{const shell=document.querySelector('#phone').getBoundingClientRect(),deck=document.querySelector('#deck').getBoundingClientRect(); return {visible:visualViewport.height,inner:innerHeight,shell:shell.bottom,deck:deck.bottom,bodyW:document.documentElement.scrollWidth,winW:innerWidth,active:window.currentIdx};});
 const check=async name=>{const g=await read();console.log(JSON.stringify({width,name,...g}));if(process.env.BASELINE==='1'){assert.ok(g.shell>g.visible+20);}else{assert.ok(g.shell<=g.visible+1);assert.ok(g.deck<=g.visible+1);assert.ok(g.bodyW<=g.winW+1);}return g;};
 await check('directory');
 for (const idx of [0,1,4,11]){
   await page.locator('.lp-item[data-idx="'+idx+'"]').scrollIntoViewIfNeeded();await tap('.lp-item[data-idx="'+idx+'"]');
   await page.waitForFunction(i=>currentIdx===i&&!isAnimating&&window.__V9_MOUNT__?.mounted.includes(PAGE_LABELS[i]),idx);
   await check('page '+(idx+1));
   await tap('#deckUi > #backBtn');await page.waitForFunction(()=>!opened&&!isAnimating);
 }
 await page.evaluate(()=>window.__setAdapterTestRatio(.92));await page.waitForTimeout(200);await check('directory toolbar resize');
 await ctx.close();
 }
}finally{await browser.close();await server.close();}
