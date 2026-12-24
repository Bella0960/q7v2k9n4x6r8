import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer(),browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});return r.continue();});
 const p=await ctx.newPage();p.setDefaultTimeout(30000);
 async function drag(track,dx,dy,cancel=false){
  await track.scrollIntoViewIfNeeded();const b=await track.boundingBox(),x=b.x+b.width*.45,y=b.y+b.height*.5;
  if(!apple){const cdp=await ctx.newCDPSession(p);await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});for(let i=1;i<=6;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+dx*i/6,y:y+dy*i/6}]});await cdp.send('Input.dispatchTouchEvent',{type:cancel?'touchCancel':'touchEnd',touchPoints:[]});await cdp.detach();}
  else{await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+dx,y+dy,{steps:6});if(cancel)await track.dispatchEvent('pointercancel',{pointerId:1,pointerType:'mouse',isPrimary:true});await p.mouse.up();}
 }
 async function verify(id,exact,delta){
  const section=p.locator('details:has(#'+id+')');if(await section.count()===1&&await section.getAttribute('open')===null)await section.locator(':scope > summary').tap();
  const input=p.locator('#'+id),track=p.locator('.wb-safe-track:has(>#'+id+')'),number=p.locator('.wb-safe-slider:has(#'+id+') .wb-safe-value');await track.waitFor();await number.fill(String(exact));await number.press('Enter');assert.equal(Number(await input.inputValue()),exact,'precise numeric input updates real control');
  await drag(track,0,80);assert.equal(Number(await input.inputValue()),exact,'vertical scrolling/drag must not edit');
  // Use a geometry-derived target, not a fixed pixel distance: at 317px
  // a 45px move from 45% ends at opacity 71 again, a false negative.
  await track.scrollIntoViewIfNeeded();const bounds=await track.boundingBox();
  const scale=await input.evaluate(e=>({min:Number(e.min),max:Number(e.max),step:Number(e.step)||1}));
  const target=(exact-scale.min)/(scale.max-scale.min)>.66?.17:.83;
  const horizontal=(target-.45)*bounds.width;
  assert.ok(Math.abs(horizontal)>=delta,'deliberate swipe covers at least original minimum distance');
  await drag(track,horizontal,0);const moved=Number(await input.inputValue());
  const expected=scale.min+Math.round((target*(scale.max-scale.min))/scale.step)*scale.step;
  assert.notEqual(moved,exact,'deliberate horizontal drag changes value');
  assert.ok(Math.abs(moved-expected)<=scale.step,'real drag tracks the target coordinate');
  await drag(track,-horizontal,0,true);assert.equal(Number(await input.inputValue()),moved,'canceled gesture restores exact original');
  await number.fill(String(exact));await number.press('Enter');assert.equal(Number(await input.inputValue()),exact);
 }
 await p.goto(server.origin+'/theme-studio/theme-studio.html?workbench=1&panel=bubble');await verify('edit-myBubbleOpacity',71,45);assert.match(await p.locator('#previewSurface').getAttribute('style'),/0\.71|71/);
 await p.goto(server.origin+'/beauty/beauty.html?workbench=1&panel=visual');await verify('vbAvatarSize',36,35);
 // Existing fractional step is actually retained by the underlying draft/preview control.
 const lh=p.locator('#vbSideLineHeight');const section=p.locator('details:has(#vbSideLineHeight)');if(await section.getAttribute('open')===null)await section.locator('summary').tap();
 const n=p.locator('.wb-safe-slider:has(#vbSideLineHeight) .wb-safe-value');await n.waitFor();await n.fill('1.15');await n.press('Enter');assert.equal(await lh.inputValue(),'1.15');
 await p.locator('#vbEditSide').selectOption('partner');assert.equal(await n.inputValue(),await lh.inputValue(),'numeric mirrors switched partner fields');
 await p.locator('#vbEditSide').selectOption('my');assert.equal(await n.inputValue(),'1.15','exact fractional draft survives scope switch');assert.equal(await lh.inputValue(),'1.15');
 if(!apple){const track=p.locator('.wb-safe-track:has(>#vbAvatarSize)');await track.scrollIntoViewIfNeeded();const scrollTop=()=>track.evaluate(n=>{let e=n.parentElement;while(e){if(e.scrollHeight>e.clientHeight+30&&/auto|scroll/.test(getComputedStyle(e).overflowY))return e.scrollTop;e=e.parentElement;}return document.scrollingElement.scrollTop;});const previous=await scrollTop(),value=await p.locator('#vbAvatarSize').inputValue();await drag(track,0,-80);await p.waitForTimeout(200);assert.equal(await p.locator('#vbAvatarSize').inputValue(),value);assert.ok(await scrollTop()>previous,'actual vertical mobile page scroll is not swallowed');}
 console.log('PASS real intent-locked editor sliders, numeric entry, vertical drag and cancel recovery',apple?'WebKit mouse simulation':'Chromium touch');await ctx.close();
}finally{await browser.close();await server.close();}
