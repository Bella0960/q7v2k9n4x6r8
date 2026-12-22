// A painted desktop tile responds before the secondary status bar script completes.
// Production build fixture; no app or identity requests use real accounts.
import assert from 'node:assert/strict';
import {chromium,devices,webkit} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

const apple=process.env.ENGINE==='webkit';
const keyboard=process.env.INPUT==='keyboard';
const browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined}));
const server=await startPwaBuiltServer();
let releaseStatic;
const held=new Promise(resolve=>releaseStatic=resolve);
try {
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'no-preference'});
 let pending=false, holdStarted=false, navigations=0;
 await ctx.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin!==server.origin)return route.abort();
  if(url.pathname==='/api/accounts/me')return route.fulfill({json:{ok:true,account:{id:'MAO-TESTTESTTEST0001',role:'user',status:'active'}}});
  if(url.pathname==='/shared/js/statusbar-control.js'&&!holdStarted) {
   holdStarted=pending=true;
   await held;
   pending=false;
   return route.continue().catch(()=>{});
  }
  if(url.pathname==='/chat/v21/home.html'&&route.request().isNavigationRequest())navigations++;
  return route.continue();
 });
 const page=await ctx.newPage();
 page.setDefaultTimeout(15000);
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto(server.origin+'/index.html',{waitUntil:'commit'});
 const tile=page.locator('.dock-item[data-drag="app_chat"]');
 await tile.waitFor();
 await page.waitForFunction(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));},await tile.elementHandle());
 assert.equal(pending,true,'static script is in flight while tile is hit-testable');
 const box=await tile.boundingBox();
 await Promise.all([
  page.waitForURL('**/chat/v21/home.html',{waitUntil:'commit',timeout:5000}),
  keyboard?tile.press('Enter'):page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2)
 ]);
 assert.equal(pending,true,'first tap navigated without waiting for secondary script');
 assert.equal(navigations,1);
 releaseStatic();
 const back=page.locator('.r21-desktop-return');
 await back.waitFor();
 await back.evaluate(el=>{const rc=el.getBoundingClientRect();if(rc.top<0||rc.bottom>innerHeight)el.scrollIntoView({block:'center',behavior:'instant'});});
 await page.waitForFunction(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));},await back.elementHandle());
 const hit=await back.boundingBox();
 await Promise.all([page.waitForURL('**/index.html'),page.touchscreen.tap(hit.x+hit.width/2,hit.y+hit.height/2)]);
 await page.locator('.dock-item[data-drag=app_chat]').waitFor();
 assert.deepEqual(errors,[]);
 console.log('PASS '+(apple?'WebKit':'Chromium')+' first real desktop '+(keyboard?'keyboard Enter':'touch')+' while secondary script is held, one navigation, real chat return');
} finally {releaseStatic();await browser.close();await server.close();}
