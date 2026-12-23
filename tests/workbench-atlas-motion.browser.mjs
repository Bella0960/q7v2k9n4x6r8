import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit';const server=await startPwaBuiltServer();const browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'], viewport:{width:390,height:844},screen:{width:390,height:844},deviceScaleFactor:1,serviceWorkers:'block',reducedMotion:'no-preference'});
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});return r.continue();});
 const p=await ctx.newPage();await p.goto(server.origin+'/theme-studio/workbench.html');await p.locator('.atlas-wordmark').waitFor();
 await p.waitForFunction(()=>{const i=document.querySelector('.atlas-base');return i?.complete&&i.naturalWidth>0});const motion=()=>p.evaluate(()=>document.getAnimations().filter(a=>a.playState==='running').map(a=>({name:a.animationName||a.transitionProperty,iterations:a.effect?.getTiming().iterations,target:a.effect?.target?.className})));
 assert.ok((await motion()).every(a=>a.iterations!==Infinity),'no repeating animations');
 await p.waitForTimeout(1600);assert.deepEqual(await motion(),[],'entrance settled');
 for(let i=0;i<3;i++){
  const item=p.locator('.group-title').nth(i);await item.tap();await p.locator('.contents-spread.is-open').waitFor();await p.waitForTimeout(1000);assert.deepEqual(await motion(),[],'opening settled '+i);
  assert.equal(await p.locator('.atlas-art').isVisible(),false,'artwork stops while chapter open');
  await item.tap();await p.locator('.contents-spread:not(.is-open)').waitFor();await p.waitForTimeout(1650);assert.deepEqual(await motion(),[],'closing settled '+i);
 }
 // Synthetic page visibility event exercises the actual lifecycle handler; not a real browser/phone background assertion.
 await p.locator('.group-title').nth(0).tap();await p.locator('.contents-spread.is-open').waitFor();
 await p.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))});await p.waitForTimeout(60);assert.deepEqual(await motion(),[],'hidden lifecycle stops animations');
 await p.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))});await p.emulateMedia({reducedMotion:'reduce'});await p.waitForTimeout(80);assert.deepEqual(await motion(),[],'reduced motion');
 await p.locator('.group-title').nth(0).tap();await p.locator('.contents-spread:not(.is-open)').waitFor();
 for(const width of [360,375,390,393,412,430,600,768]){await p.setViewportSize({width,height:width>=600?960:844});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'overflow '+width);const targets=await p.locator('.group-title').evaluateAll(els=>els.map(e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,b:r.bottom}}));assert.ok(targets[0].b<=targets[1].y&&targets[1].b<=targets[2].y,'entry overlap '+width);assert.ok(targets.every(r=>r.x>=0&&r.x+r.w<=width+1&&r.h>=44),'touch targets '+width);assert.ok(targets[2].b<= (width>=600?960:844),'bottom target visible '+width)}
 console.log('PASS atlas real built page: local image, entrance, 3 chapter cycles, hidden lifecycle, reduced motion, 8 widths',apple?'WebKit':'Chromium');await ctx.close();
}finally{await browser.close();await server.close()}
