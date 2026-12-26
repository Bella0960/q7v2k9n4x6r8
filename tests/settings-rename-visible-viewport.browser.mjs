import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',browser=await(apple?webkit.launch({executablePath:process.env.WEBKIT_PATH}):chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']})),server=await startPwaBuiltServer();
async function tap(p,loc){
 const b=await loc.boundingBox();assert.ok(b&&b.width>0&&b.height>0);
 const [x,y]=[b.x+b.width/2,b.y+b.height/2];
 assert.ok(await loc.evaluate((e,{x,y})=>{let r=e.getRootNode(),hit=r.elementFromPoint(x,y);return e.contains(hit)&&!e.disabled&&!e.closest('[inert]')},{x,y}),'actual hit');
 await p.touchscreen.tap(x,y);
}
try{
 for(const width of [360,375,390,393,412,430,600,768]){
 const height=width>=600?960:844,ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width,height},screen:{width,height},serviceWorkers:'block'});
 try{
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}});return r.continue()});
 await ctx.addInitScript(()=>{if(!localStorage.api_profiles_v1){localStorage.api_profiles_v1=JSON.stringify([{id:'p1',name:'主方案',baseUrl:'https://mock.test/v1',apiKey:'synthetic',model:'m'},{id:'p2',name:'备用',baseUrl:'https://mock.test/v2',apiKey:'synthetic2',model:'m2'}]);localStorage.api_active_profile='p1';localStorage.api_settings=JSON.stringify(JSON.parse(localStorage.api_profiles_v1)[0]);}});
 const p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));await p.goto(server.origin+'/settings/settings.html');
 const host=p.locator('[data-v9-page="02"]'),glass=host.locator('#profileRenameGlass'),panel=glass.locator('.glass-panel');
 await tap(p,p.locator('.lp-item[data-idx="1"]'));await p.waitForTimeout(1000);
 await tap(p,host.locator('#providerTrigger'));await p.waitForTimeout(750);
 const ob=await host.locator('.holo-option.active').boundingBox();await p.mouse.move(ob.x+ob.width/2,ob.y+ob.height/2);await p.mouse.down();await p.waitForTimeout(700);await p.mouse.up();await p.waitForTimeout(180);
 await tap(p,host.locator('#profileRenameAction'));
 // On WebKit the first style flush can start the 10px entry transition
 // after the old fixed sleep. Wait for this panel only, then measure as before.
 await host.locator('#profileRenameGlass.open').waitFor({state:'visible',timeout:3000});
 await panel.evaluate(async el=>{
   el.getBoundingClientRect();
   const moves=el.getAnimations().filter(a=>a.transitionProperty==='transform');
   await Promise.all(moves.map(a=>a.finished));
 },undefined,{timeout:5000});
 async function fit(top,h){await p.waitForFunction(({top,h})=>{const e=document.querySelector('[data-v9-page="02"]')?.shadowRoot?.getElementById('profileRenameGlass'),r=e?.querySelector('.glass-panel')?.getBoundingClientRect();return e?.classList.contains('open')&&Math.abs((r.top+r.bottom)/2-(top+h/2))<=2},{top,h},{timeout:1500,polling:35});const g=await glass.evaluate(e=>{const r=e.getBoundingClientRect(),q=e.querySelector('.glass-panel').getBoundingClientRect(),z=e.querySelector('[type=submit]').getBoundingClientRect();return {open:e.classList.contains('open'),back:r.toJSON(),panel:q.toJSON(),save:z.toJSON(),vw:innerWidth,vh:innerHeight}});
 assert.ok(g.open&&Math.abs((g.panel.top+g.panel.bottom)/2-(top+h/2))<=2,JSON.stringify(g));assert.ok(g.panel.top>=top-1&&g.panel.bottom<=top+h+1&&g.panel.left>=0&&g.panel.right<=width+1,JSON.stringify(g));assert.equal(g.back.top,0);assert.equal(g.back.height,g.vh);return g;}
 await fit(0,height);await tap(p,glass.locator('#profileRenameInput'));await glass.locator('#profileRenameInput').fill('新方案');
 // A mobile browser's automatic reveal may move the underlying scroll deck by
 // a full screen; it must keep the *same* editor alive, without disabling its
 // own scroll area. Apple virtual-page mode has no native deck scroll to test.
 const nativeBefore=await p.evaluate(()=>{
   if(window.__MAO_APPLE_VIEWPORT__)return null;
   const d=document.getElementById('deck'),phone=document.getElementById('phone');
   const was=[d.scrollLeft,phone.scrollTop,phone.scrollLeft];
   d.scrollLeft+=d.clientWidth;phone.scrollTop+=240;
   return was;
 });
 if(nativeBefore){
   await p.waitForFunction(a=>{const d=document.getElementById('deck'),h=document.getElementById('phone');return Math.abs(d.scrollLeft-a[0])<=1&&h.scrollTop===a[1]&&h.scrollLeft===a[2];},nativeBefore,{timeout:2000});
   await fit(0,height);
   assert.equal(await glass.locator('#profileRenameInput').inputValue(),'新方案');
 }

 // Partial keyboard reduction can exceed the old 74% heuristic. The
 // active text field is in the signed shadow-hosted API rename layer; its
 // panel follows the visible area while the backdrop/outer shell do not.
 const shellBefore=await p.locator('#phone').evaluate(e=>e.getBoundingClientRect().height);
 await p.evaluate(h=>{Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>h-180});Object.defineProperty(visualViewport,'offsetTop',{configurable:true,get:()=>30});visualViewport.dispatchEvent(new Event('resize'));visualViewport.dispatchEvent(new Event('scroll'));},height);
 await p.waitForTimeout(160);await fit(30,height-180);
 assert.ok(Math.abs(await p.locator('#phone').evaluate(e=>e.getBoundingClientRect().height)-shellBefore)<=1,'active keyboard must not resize the outer shell');
 await p.evaluate(h=>{Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>h-300});Object.defineProperty(visualViewport,'offsetTop',{configurable:true,get:()=>40});visualViewport.dispatchEvent(new Event('resize'));visualViewport.dispatchEvent(new Event('scroll'));},height);
 await p.waitForTimeout(160);await fit(40,height-300);
 await p.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>300});visualViewport.dispatchEvent(new Event('resize'));});
 assert.equal(await glass.locator('#profileRenameInput').inputValue(),'新方案');assert.equal(await glass.evaluate(e=>e.style.getPropertyValue('--profile-rename-vv-height')),String(height-300)+'px');
 await p.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});

 await p.evaluate(h=>{Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>h});Object.defineProperty(visualViewport,'offsetTop',{configurable:true,get:()=>0});visualViewport.dispatchEvent(new Event('resize'));visualViewport.dispatchEvent(new Event('scroll'));},height);
 await p.waitForTimeout(160);await fit(0,height);await tap(p,glass.locator('[type=submit]'));await p.waitForTimeout(450);
 const stored=await p.evaluate(()=>({rows:JSON.parse(localStorage.api_profiles_v1),active:localStorage.api_active_profile,mirror:JSON.parse(localStorage.api_settings)}));
 assert.equal(stored.rows[0].name,'新方案');assert.equal(stored.rows[0].apiKey,'synthetic');assert.equal(stored.rows[1].name,'备用');assert.equal(stored.active,'p1');assert.equal(stored.mirror.name,'新方案');
 assert.equal(await glass.evaluate(e=>e.style.getPropertyValue('--profile-rename-vv-height')),'');assert.deepEqual(errors,[]);console.log('PASS rename original panel viewport-only keyboard fit and exact save',apple?'WebKit':'Chromium',width);
 }finally{await ctx.close();}
 }
}finally{await browser.close();await server.close();}
