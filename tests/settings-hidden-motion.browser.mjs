import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',browser=await(apple?webkit:chromium).launch({executablePath:apple?undefined:process.env.CHROMIUM_PATH});
const server=await startPwaBuiltServer();
try{
const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'no-preference'});
await ctx.route('**/*',r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
await ctx.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}}));
await ctx.addInitScript(()=>{if(!location.pathname.endsWith('/settings/settings.html'))return;let hidden=false;Object.defineProperties(document,{visibilityState:{configurable:true,get:()=>hidden?'hidden':'visible'},hidden:{configurable:true,get:()=>hidden}});window.__settingsHidden=v=>{hidden=v;document.dispatchEvent(new Event('visibilitychange'))};});
const p=await ctx.newPage();p.setDefaultTimeout(20000);await p.goto(server.origin+'/settings/settings.html');
const tap=async idx=>{const item=p.locator('.lp-item[data-idx="'+idx+'"]');await item.scrollIntoViewIfNeeded();await item.tap();await p.waitForFunction(i=>currentIdx===i&&!isAnimating&&window.__V9_MOUNT__?.mounted.includes(PAGE_LABELS[i]),idx)};
const scan=()=>p.evaluate(()=>{const rows=[];for(const host of document.querySelectorAll('[data-v9-page]')){if(!host.shadowRoot)continue;for(const el of host.shadowRoot.querySelectorAll('.snow i,.sound-mark.active i,.routing,.orbit .orbit-dash,.archive-glyph .dash')){const s=getComputedStyle(el);if(s.animationName!=='none'&&s.animationIterationCount.includes('infinite'))rows.push({page:host.getAttribute('data-v9-page'),name:s.animationName,play:s.animationPlayState});}}return rows;});
for(const idx of [2,3,9,11]){
 await tap(idx);const page=String(idx+1).padStart(2,'0');await p.waitForTimeout(150);
 let rows=await scan();console.log('opened',page,JSON.stringify(rows.reduce((a,x)=>(a[x.page+'/'+x.play]=(a[x.page+'/'+x.play]||0)+1,a),{})));
 assert.ok(rows.some(x=>x.page===page&&x.play==='running'),'visible original decoration remains');
 if(process.env.BASELINE!=='1')assert.ok(rows.filter(x=>x.page!==page).every(x=>x.play==='paused'));
 await p.locator('#deckUi > #backBtn').tap();await p.waitForFunction(()=>!opened&&!isAnimating);await p.waitForTimeout(100);
 rows=await scan();console.log('index',page,JSON.stringify(rows.reduce((a,x)=>(a[x.page+'/'+x.play]=(a[x.page+'/'+x.play]||0)+1,a),{})));
 if(process.env.BASELINE==='1')assert.ok(rows.some(x=>x.play==='running'),'observed original offscreen running decorations');else assert.ok(rows.every(x=>x.play==='paused'));
}
if(process.env.BASELINE!=='1'){
 await tap(2);await p.evaluate(()=>window.__settingsHidden(true));await p.waitForTimeout(100);assert.ok((await scan()).every(x=>x.play==='paused'));
 await p.evaluate(()=>window.__settingsHidden(false));await p.waitForTimeout(150);assert.ok((await scan()).some(x=>x.page==='03'&&x.play==='running'));
 await p.evaluate(()=>window.dispatchEvent(new Event('pagehide')));await p.waitForTimeout(100);assert.ok((await scan()).every(x=>x.play==='paused'));
 await p.evaluate(()=>window.dispatchEvent(new Event('pageshow')));await p.waitForTimeout(150);assert.ok((await scan()).some(x=>x.page==='03'&&x.play==='running'));
 console.log('PASS settings infinite decorations only on visible panels');
}
await ctx.close();
}finally{await browser.close();await server.close();}
