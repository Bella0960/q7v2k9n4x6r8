import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit';const server=await startPwaBuiltServer();const browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},screen:{width:390,height:844},deviceScaleFactor:1,serviceWorkers:'block',reducedMotion:'no-preference'});
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});return r.continue();});
 const p=await ctx.newPage();await p.goto(server.origin+'/theme-studio/workbench.html?area=overview');await p.locator('.object-spread').waitFor();
 const motion=()=>p.evaluate(()=>document.getAnimations().filter(a=>a.playState==='running').map(a=>({name:a.animationName||a.transitionProperty,iterations:a.effect?.getTiming().iterations,target:a.effect?.target?.className})));
 assert.ok((await motion()).every(a=>a.iterations!==Infinity),'no repeating animations');
 await p.waitForTimeout(800);assert.deepEqual(await motion(),[],'entrance settled');
 for(const area of ['chat','desktop','assets','works','overview']){
  await p.locator('[data-area="'+area+'"]').tap();await p.locator('[data-area-panel="'+area+'"]').waitFor();assert.equal(await p.locator('[data-area-panel]:not([hidden])').count(),1);
  await p.waitForTimeout(800);assert.deepEqual(await motion(),[],'navigation settled '+area);
 }
 await p.locator('[data-area="chat"]').tap();await p.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))});
 await p.waitForTimeout(60);assert.deepEqual(await motion(),[],'hidden lifecycle stops animations');
 await p.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))});await p.emulateMedia({reducedMotion:'reduce'});await p.waitForTimeout(80);assert.deepEqual(await motion(),[],'reduced motion');
 for(const width of [360,375,390,393,412,430,600,768]){await p.setViewportSize({width,height:width>=600?960:844});await p.locator('[data-area="overview"]').tap();assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'overflow '+width);
  const targets=await p.locator('.area-rail button').evaluateAll(els=>els.map(e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height,b:r.bottom}}));assert.ok(targets.every((r,i)=>!i||(r.x>=targets[i-1].x+targets[i-1].w&&Math.abs(r.y-targets[0].y)<1)),'no navigation overlap');assert.ok(targets.every(r=>r.x>=0&&r.x+r.w<=width+1&&r.h>=44&&r.w>=44),'touch targets '+width);assert.ok(targets[4].b<= (width>=600?960:844),'navigation visible '+width);
 }
 console.log('PASS workbench real built page: five areas, finite entrance, hidden lifecycle, reduced motion, 8 widths',apple?'WebKit':'Chromium');await ctx.close();
}finally{await browser.close();await server.close();}
