import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',browser=await(apple?webkit:chromium).launch({executablePath:apple?undefined:process.env.CHROMIUM_PATH});
const server=await startPwaBuiltServer();
try{
const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'no-preference'});
await ctx.route('**/*',r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
await ctx.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}}));
await ctx.addInitScript(()=>{if(!location.pathname.endsWith('/chat/v21/home.html'))return;
let hidden=false;Object.defineProperties(document,{visibilityState:{configurable:true,get:()=>hidden?'hidden':'visible'},hidden:{configurable:true,get:()=>hidden}});window.__homeHidden=v=>{hidden=v;document.dispatchEvent(new Event('visibilitychange'))};
const set=window.setInterval.bind(window),clear=window.clearInterval.bind(window),handles=new Set();let ticks=0;
window.setInterval=(fn,ms,...a)=>{if(typeof fn==='function'&&fn.name==='tickMusic'&&ms===100){const id=set((...b)=>{ticks++;fn(...b)},ms,...a);handles.add(id);return id;}return set(fn,ms,...a)};
window.clearInterval=id=>{handles.delete(id);return clear(id)};
window.__homeProbe=()=>({ticks,active:handles.size,elapsed:state.elapsed,playing:state.playing,lyricOn:state.lyricOn});
});
const p=await ctx.newPage();await p.goto(server.origin+'/index.html');await p.locator('[data-drag=app_chat]').first().tap();await p.waitForURL('**/chat/v21/home.html');await p.waitForFunction(()=>typeof window.__homeProbe==='function'&&typeof state==='object');const read=()=>p.evaluate(()=>window.__homeProbe());
await p.waitForTimeout(1800);const vis=await read();console.log('visible',vis);assert.equal(vis.active,1);assert.ok(vis.ticks>=8);
await p.evaluate(()=>window.__homeHidden(true));const h1=await read();await p.waitForTimeout(3500);const h2=await read();console.log('hidden before/after',h1,h2);
if(process.env.BASELINE==='1'){assert.equal(h2.active,1);assert.ok(h2.ticks>h1.ticks+10);}
else{assert.equal(h2.active,0);assert.equal(h2.ticks,h1.ticks);assert.equal(h2.elapsed,h1.elapsed);assert.equal(h2.playing,true);
await p.evaluate(()=>{for(let i=0;i<10;i++){window.__homeHidden(false);window.__homeHidden(true);}window.__homeHidden(false);for(let i=0;i<10;i++)document.dispatchEvent(new Event('visibilitychange'));});await p.waitForTimeout(1400);const resume=await read();assert.equal(resume.active,1);assert.ok(resume.ticks>h2.ticks);assert.equal(resume.playing,true);
await p.evaluate(()=>window.dispatchEvent(new Event('pagehide')));const stop=await read();await p.waitForTimeout(800);assert.equal((await read()).ticks,stop.ticks);assert.equal((await read()).active,0);await p.evaluate(()=>window.dispatchEvent(new Event('pageshow')));await p.waitForTimeout(600);assert.equal((await read()).active,1);
await p.evaluate(()=>window.openDrawer());await p.locator('.track-row').tap();await p.locator('#lyricSheet[aria-hidden="false"]').waitFor();await p.locator('#lsPlay').tap();const pause=await read();await p.waitForTimeout(600);assert.equal((await read()).ticks,pause.ticks);assert.equal(pause.active,0);assert.equal(pause.playing,false);await p.locator('#lsPlay').tap();await p.waitForTimeout(600);assert.equal((await read()).active,1);console.log('PASS fake lyric display visibility and actual pause/resume state');}
await ctx.close();
}finally{await browser.close();await server.close();}
