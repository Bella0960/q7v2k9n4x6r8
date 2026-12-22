import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',browser=await(apple?webkit:chromium).launch({executablePath:apple?undefined:process.env.CHROMIUM_PATH});
const server=await startPwaBuiltServer();
try{for(const width of (process.env.WIDS||'360,390,430,600,768').split(',').map(Number)){
const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width,height:width>=600?960:844},screen:{width,height:width>=600?960:844},serviceWorkers:'block',reducedMotion:'reduce'});
await ctx.route(/^https?:\/\//,r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
await ctx.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}}));
await ctx.addInitScript(()=>{if(!location.pathname.endsWith('/novel/workshop.html'))return;let ratio=.84;Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>Math.round(innerHeight*ratio)});window.__novelTestV=x=>{ratio=x;visualViewport.dispatchEvent(new Event('resize'))};});
const page=await ctx.newPage();page.setDefaultTimeout(20000);
const tap=async sel=>{const p=await page.waitForFunction(sel=>{const e=document.querySelector(sel);if(!e)return null;const r=e.getBoundingClientRect(),x=(r.left+r.right)/2,y=(r.top+r.bottom)/2,h=document.elementFromPoint(x,y);return r.width&&r.height&&(h===e||e.contains(h))?{x,y}:null},sel);const {x,y}=await p.jsonValue();await page.touchscreen.tap(x,y)};
await page.goto(server.origin+'/index.html');const tile=page.locator('[data-drag=app_novelstudio]').first();
const path=await tile.getAttribute('data-href');assert.equal(path,'novel/workshop.html');
if(!await tile.evaluate(el=>{const r=el.getBoundingClientRect();return r.width&&r.height&&r.left>=0&&r.right<=innerWidth})){const idx=await tile.evaluate(el=>Number(el.closest('.home-page')?.dataset.page||el.closest('.home-page')?.id.match(/\d+/)?.[0]||0));const dot=page.locator('#dots .dot,.page-dots .dot,.page-dot').nth(idx);if(await dot.count())await dot.tap();}
await tap('[data-drag=app_novelstudio]');await page.waitForURL('**/novel/workshop.html');
const geom=()=>page.evaluate(()=>{const root=document.querySelector('#novelApp');const b=root.getBoundingClientRect(),v=visualViewport.height,consoleBox=document.querySelector('.page-studio .console-area').getBoundingClientRect();return{visible:v,shell:b.bottom,height:b.height,ime:parseFloat(root.style.getPropertyValue('--ime'))||0,keyboard:root.hasAttribute('data-keyboard'),consoleBottom:consoleBox.bottom,consoleStyle:getComputedStyle(document.querySelector(".page-studio .console-area")).bottom,buttons:[...root.querySelectorAll('.global-nav button')].map(e=>{const r=e.getBoundingClientRect(),h=document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2);return{target:e.dataset.target,top:r.top,bottom:r.bottom,hit:h===e||e.contains(h)}})}});
const check=async(name)=>{const g=await geom();console.log(JSON.stringify({width,name,...g}));assert.ok(g.shell<=g.visible+1);assert.equal(g.buttons.length,4);assert.ok(g.buttons.every(x=>x.bottom<=g.visible+1&&x.hit));return g};
await page.locator('.page-view.active').waitFor();await check('launch');
for(const name of ['studio','readers','author','library']){await tap('.global-nav button[data-target="'+name+'"]');await page.locator('.page-view.active[data-page="'+name+'"]').waitFor();await check(name);}
await page.evaluate(()=>window.__novelTestV(.91));await page.waitForTimeout(100);const wide=await check('toolbar restored portion');
await tap('.global-nav button[data-target="studio"]');await page.locator('.page-studio.active').waitFor();
const input=page.locator('#ai-input');await input.focus();await page.evaluate(()=>window.__novelTestV(.50));await page.waitForFunction(()=>{const root=document.querySelector("#novelApp"),box=document.querySelector(".page-studio .console-area");return root.hasAttribute("data-keyboard")&&box.getBoundingClientRect().bottom<=visualViewport.height+1},null,{timeout:5000}).catch(()=>{});
const kb=await geom();console.log(JSON.stringify({width,name:'keyboard',...kb}));assert.ok(kb.keyboard);assert.ok(Math.abs(kb.height-wide.height)<2);assert.ok(Math.abs(kb.ime-(wide.shell-kb.visible))<2);assert.ok(kb.consoleBottom<=kb.visible+1);
await input.evaluate(el=>el.blur());await page.evaluate(()=>window.__novelTestV(.91));await page.waitForFunction(()=>{const root=document.querySelector("#novelApp"),box=document.querySelector(".page-studio .console-area");return !root.hasAttribute("data-keyboard")&&Math.abs(root.getBoundingClientRect().bottom-box.getBoundingClientRect().bottom-62)<2;},null,{timeout:5000});const back=await check('keyboard restored');assert.equal(back.ime,0);
await tap('.global-nav button[data-target="library"]');await page.locator('.page-library.active').waitFor();await ctx.close();
}}finally{await browser.close();await server.close();}
