import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
import {installLifeFixture} from './life-browser-scope.mjs';
const apple=process.env.ENGINE==='webkit';
const browser=await(apple?webkit:chromium).launch(apple?{executablePath:process.env.WEBKIT_PATH||undefined}:{executablePath:process.env.CHROMIUM_PATH||undefined});
const server=await startPwaBuiltServer({root:process.env.DIST||'dist'});
try{
 const context=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
 await context.route('**/*',r=>new URL(r.request().url()).origin===server.origin?r.continue():r.abort());
 await context.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-TEST0000000001',role:'user',status:'active'}}}));
 await installLifeFixture(context);
 await context.addInitScript(()=>{
  localStorage.ai_custom_characters=JSON.stringify([{id:'role-a',name:'合成甲',description:'普通测试角色'},{id:'role-b',name:'合成乙',description:'第二个测试角色'}]);
  let ratio=1;Object.defineProperty(visualViewport,'height',{get:()=>Math.round(innerHeight*ratio),configurable:true});
  window.__inspectVisible=r=>{ratio=r;visualViewport.dispatchEvent(new Event('resize'));};
 });
 const page=await context.newPage();page.setDefaultTimeout(24000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 async function tap(sel){
  const pt=await page.waitForFunction(sel=>{const el=document.querySelector(sel);if(!el)return null;const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,hit=document.elementFromPoint(x,y);return r.width&&r.height&&y<=visualViewport.height&&(hit===el||el.contains(hit))?{x,y}:null},sel);
  const {x,y}=await pt.jsonValue();await page.touchscreen.tap(x,y);
 }
 async function unlock(id,all){
  await page.goto(server.origin+'/inspect-phone/select.html',{waitUntil:'domcontentloaded'});
  await tap('[data-id="'+id+'"]');await page.waitForURL(u=>u.pathname.endsWith('/inspect-phone/phone.html')&&u.searchParams.get('id')===id);
  await page.locator('#lock:not(.hide)').waitFor();await tap('#lock');await page.locator('#appLayer.open').waitFor();
  await page.locator('[data-action=grant],[data-action=start]').first().waitFor();
  const grant=page.locator('[data-action=grant]');if(await grant.count()){await grant.waitFor();await page.waitForTimeout(320);await tap('[data-action=grant]');}
  await page.locator('[data-action=start]').waitFor();
  if(all)await tap('[data-action=all]');
  else{const cb=page.locator('[data-choose=chat]');if(!await cb.isChecked())await cb.check();}
  await tap('[data-action=start]');await page.locator('#appLayer.open').waitFor({state:'hidden'});await page.locator('#phone.show').waitFor();
 }
 const check=async(sel,label)=>{
  const g=await page.evaluate(sel=>{
   const out=[...document.querySelectorAll(sel)].map(el=>{const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,hit=document.elementFromPoint(x,y);return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,hit:hit===el||el.contains(hit)};});
   const dock=document.querySelector('.dock'),db=dock.getBoundingClientRect(),r=[...dock.querySelectorAll('.app')].map(e=>e.getBoundingClientRect());const outer=(r[0].left+r[r.length-1].right)/2,center=(db.left+db.right)/2,home=document.querySelector('.home').getBoundingClientRect();
   return {v:visualViewport.height,w:visualViewport.width,device:document.querySelector('.device').getBoundingClientRect().bottom,over:document.documentElement.scrollWidth>innerWidth,buttons:out,dockCentered:Math.abs(outer-center)<1&&Math.abs(center-(home.left+home.right)/2)<1&&db.width>=home.width-84};
  },sel);
  assert.equal(g.over,false,label);assert.ok(g.device<=g.v+1,label+JSON.stringify(g));if(sel.includes('.dock')||sel==='.home .app')assert.ok(g.dockCentered,label+' dock geometry '+JSON.stringify(g));assert.ok(g.buttons.length&&g.buttons.every(r=>r.top>=0&&r.bottom<=g.v+1&&r.left>=-1&&r.right<=g.w+1&&r.hit),label+JSON.stringify(g));console.log(label,JSON.stringify(g));return g;
 };
 await page.goto(server.origin+'/index.html');assert.equal(await page.locator('[data-drag=app_inspect]').getAttribute('data-href'),'inspect-phone/select.html');
 await unlock('role-a',true);
 const white=await page.evaluate(()=>{
  const bg=e=>{const cs=getComputedStyle(e);return [cs.backgroundColor,cs.backgroundImage]};
  const home=document.querySelector('.home'),apps=[...home.querySelectorAll('.app[data-app]')];
  return {skin:document.documentElement.dataset.inspectLook,wallpaper:bg(document.querySelector('.wallpaper')),lock:bg(document.querySelector('.lock')),surfaces:[...home.querySelectorAll('.icon,.widget,.home-clock,.dock')].map(bg),apps:apps.map(a=>a.dataset.app),dock:home.querySelectorAll('.dock .app').length,clock:document.getElementById('desktopHourHand').getAttribute('transform')};
 });
 assert.equal(white.skin,'white');
 assert.deepEqual(white.wallpaper,['rgb(255, 255, 255)','none']);assert.deepEqual(white.lock,['rgb(255, 255, 255)','none']);
 assert.ok(white.surfaces.every(x=>x[0]==='rgb(255, 255, 255)'&&x[1]==='none'),'default surfaces must be pure white without images');
 assert.equal(white.dock,4);assert.deepEqual(white.apps.sort(),['album','browser','chat','device','forum','map','moments','music','notes','wallet']);assert.match(white.clock,/^rotate\(/);
 await check('.home .app','all ten app buttons');
 for(const width of [360,390,430,600]){
  await page.setViewportSize({width,height:844});
  for(const ratio of [1,.84,.91]){
   await page.evaluate(r=>window.__inspectVisible(r),ratio);await page.waitForTimeout(160);await check('.dock .app','dock '+width+' '+ratio);await check('.home .app','all app buttons '+width+' '+ratio);
  }
 }
 let old=await check('.dock .app','keyboard before');await page.evaluate(()=>window.__inspectVisible(.5));await page.waitForTimeout(120);assert.ok(Math.abs(await page.locator('.device').evaluate(el=>el.getBoundingClientRect().bottom)-old.device)<2);
 await page.setViewportSize({width:390,height:844});await page.evaluate(()=>window.__inspectVisible(.84));await page.waitForTimeout(160);
 await tap('.dock [data-app=chat]');await page.locator('[data-detail=chat]').first().waitFor();await check('#appHome','chat home gesture');await tap('#appHome');await page.locator('#appLayer.open').waitFor({state:'hidden'});await check('.dock .app','chat return');
 await tap('.dock [data-app=browser]');await page.locator('#appLayer.open').waitFor();await check('#appHome','browser home gesture');await tap('#appHome');await page.locator('#appLayer.open').waitFor({state:'hidden'});await check('.dock .app','browser return');
 const a=await page.evaluate(()=>localStorage.getItem(InspectPhoneAccountGuard.storyKey('role-a')));assert.ok(a);
 await unlock('role-b',false);await page.evaluate(()=>window.__inspectVisible(.84));await page.waitForTimeout(160);await tap('.dock [data-app=browser]');await page.locator('[data-choose=browser]').waitFor();assert.equal(await page.locator('[data-choose=browser]').isChecked(),false);
 const scope=await page.evaluate(()=>({a:localStorage.getItem(InspectPhoneAccountGuard.storyKey('role-a')),b:JSON.parse(localStorage.getItem(InspectPhoneAccountGuard.storyKey('role-b')))}));
 assert.equal(scope.a,a);assert.equal(scope.b.roleId,'role-b');assert.equal(scope.b.ownerAccountId,'MAO-TEST0000000001');assert.deepEqual(scope.b.selected,['chat']);
 assert.deepEqual(errors,[]);
 console.log('PASS inspect device viewport, unlock, dock, gestures, selected-role scope',apple?'WebKit':'Chromium');
}finally{await browser.close();await server.close();}
