import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer({root:process.env.DIST||'dist'}),browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block'});
 let account='MAO-AAAAAAAAAAAA';
 await ctx.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();const res=await r.fetch(),h=await res.text(),tags='<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>';return r.fulfill({response:res,body:h.replace(/<head\b[^>]*>/i,x=>x+tags)});});
 await ctx.addInitScript(()=>{window.__maoDesktopWrites=0;window.__maoLegacyViewportEvents=0;
  const write=Storage.prototype.setItem;Storage.prototype.setItem=function(key,value){if(/(?:^|__)ds_layout_v14$/.test(String(key)))window.__maoDesktopWrites++;return write.call(this,key,value);};
  window.addEventListener('mao:viewportchange',()=>window.__maoLegacyViewportEvents++);
  window.__dotTrace=[];for(const type of ['touchstart','touchend','click'])document.addEventListener(type,event=>{const r=event.target?.closest('.page-dots .dot')?.getBoundingClientRect(),h=document.querySelector('#homeScreen');window.__dotTrace.push({type,target:event.target?.outerHTML?.slice(0,120),page:event.target?.closest('.page-dots .dot')?.dataset.page,xy:[event.changedTouches?.[0]?.clientX??event.clientX,event.changedTouches?.[0]?.clientY??event.clientY],box:r&&[r.x,r.y,r.width,r.height],scroll:h?.scrollLeft,width:h?.clientWidth});if(window.__dotTrace.length>35)window.__dotTrace.shift();},true);
 });
 const p=await ctx.newPage();p.setDefaultTimeout(15000);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 const key='mao_desktop_page_return_v1';
 const home=()=>p.goto(server.origin+'/index.html');
 const tapActual=async loc=>{
   if(!apple)return loc.tap();
   let b;
   for(let i=0;i<80;i++){
    b=await loc.boundingBox();
    if(b&&b.width>0&&b.height>0&&await loc.evaluate((e,b)=>e.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))&&!e.disabled&&!e.closest('[inert]'),b)){await p.waitForTimeout(60);const second=await loc.boundingBox();if(second&&Math.abs(b.x-second.x)<.5&&Math.abs(b.y-second.y)<.5&&Math.abs(b.width-second.width)<.5&&Math.abs(b.height-second.height)<.5){await p.touchscreen.tap(b.x+b.width/2,b.y+b.height/2);return;}}
    await p.waitForTimeout(75);
   }
   assert.fail('actual visible stable touch target absent: '+loc);
 };

 const waitRendered=()=>p.waitForFunction(()=>{const root=document.documentElement,style=getComputedStyle(root);return !root.classList.contains('nf-enter')&&style.opacity==='1'&&style.transform==='none';},null,{polling:50});
 const waitPage=async n=>{
  await p.waitForURL('**/index.html');await waitRendered();await p.waitForFunction(n=>{const h=document.querySelector('#homeScreen'),d=document.querySelector('.page-dots .dot.active');return !!h&&h.clientWidth>0&&Math.abs(h.scrollLeft-h.clientWidth*n)<2&&d?.dataset.page===String(n)},n,{polling:50});
  assert.equal(await p.evaluate(k=>localStorage.getItem(k),key),String(n));
 };
 const pick=async n=>{if(apple){
    const point=await p.waitForFunction(n=>{const el=document.querySelector('.page-dots [data-page="'+n+'"]');const box=el?.getBoundingClientRect();if(!box||!box.width||!box.height)return null;const x=box.x+box.width/2,y=box.y+box.height/2;return document.elementFromPoint(x,y)===el?{x,y}:null;},n,{polling:50});
    const {x,y}=await point.jsonValue();await p.touchscreen.tap(x,y);
 }else await p.locator('.page-dots [data-page="'+n+'"]').tap();
 try{await p.waitForFunction(n=>{const h=document.querySelector('#homeScreen');return Math.abs(h.scrollLeft-h.clientWidth*n)<2&&document.querySelector('.dot.active')?.dataset.page===String(n)},n,{polling:50});await p.waitForFunction(({key,n})=>localStorage.getItem(key)===String(n),{key,n},{polling:50});}catch(e){console.log('DOT FAILURE',n,JSON.stringify(await p.evaluate(k=>({trace:window.__dotTrace,active:document.querySelector('.dot.active')?.dataset.page,scroll:document.querySelector('#homeScreen')?.scrollLeft,memory:localStorage.getItem(k),layout:document.querySelector('#homeScreen')?.getBoundingClientRect().toJSON()}),key)));throw e;}};
 const app=async(id,n)=>{
  const tile=p.locator('.home-page[data-page="'+n+'"] [data-drag="'+id+'"]');
  const href=await tile.getAttribute('data-href');
  if(apple){
    const hit=await p.waitForFunction(id=>{const e=document.querySelector('[data-drag="'+id+'"]'),r=e?.getBoundingClientRect();if(!r||!r.width||!r.height)return null;const x=r.x+r.width/2,y=r.y+r.height/2;if(document.elementFromPoint(x,y)?.closest('[data-drag]')!==e)return null;return{x,y};},id,{polling:50});
    const {x,y}=await hit.jsonValue();await p.touchscreen.tap(x,y);
  }else await tile.tap();
  await p.waitForURL(u=>u.pathname.endsWith('/'+href));await waitRendered();
 };
 await home();await waitPage(0);
 // Actual settings title returns via ordinary href, not history.
 await pick(1);await app('app_settings',1);await tapActual(p.locator('a.lp-title'));await waitPage(1);
 assert.equal(await p.evaluate(()=>window.__maoDesktopWrites),0,'stable returned desktop must not rewrite layout bytes');
 assert.equal(await p.evaluate(()=>window.__maoLegacyViewportEvents),0,'desktop owns viewport via safe-area; legacy chat viewport event unused');
 assert.ok(await p.evaluate(()=>parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--mao-viewport-height'))>0),'desktop viewport safety must remain active');
 // Actual character list link returns via its native href.
 await app('app_characters',1);await tapActual(p.locator('a.back-circle'));await waitPage(1);
 // Physical browser back from another app, including BFCache where available.
 await pick(2);await app('app_library',2);await p.goBack();await waitPage(2);
 // App-specific desktop return handler performs a fresh navigation.
 await app('app_library',2);await tapActual(p.locator('.js-to-desktop:visible').first());await waitPage(2);
 // Shared bottom indicator is a distinct full-document return path.
 await app('app_library',2);await tapActual(p.locator('.maomao-global-home-indicator-hit-target:visible'));await waitPage(2);
 // Dock app is visible on every page; its selected desktop page must not be overwritten.
 const dock=p.locator('#dockBar [data-drag="app_chat"]');const chatRoute=await dock.getAttribute('data-href');await tapActual(dock);await p.waitForURL(u=>u.pathname.endsWith('/'+chatRoute)||/\/chat\//.test(u.pathname));
 const bar=p.locator('.maomao-global-home-indicator-hit-target:visible');
 if(await bar.count()){await tapActual(bar);await waitPage(2);}
 else {await p.goBack();await waitPage(2);}
 await p.reload();await waitPage(2);
 // Reopening the installed app starts a fresh session: page must persist.
 await p.evaluate(()=>sessionStorage.clear());await p.reload();await waitPage(2);
 // Legacy session-only record migrates once into persistent storage.
 await p.goto(server.origin+'/library/library.html');await p.evaluate(k=>{localStorage.removeItem(k);sessionStorage.setItem(k,'1');},key);await home();await waitPage(1);
 assert.equal(await p.evaluate(k=>sessionStorage.getItem(k),key),null,'migrated legacy record must be dropped');
 await pick(2);
 // A legacy record seeded under account A must not leak into account B.
 await p.goto(server.origin+'/library/library.html');await p.evaluate(k=>{localStorage.removeItem(k);sessionStorage.setItem(k,'2');},key);
 // Two accounts in the SAME browser context. Switching back restores own page.
 account='MAO-BBBBBBBBBBBB';await home();await waitPage(0);await pick(1);await p.waitForFunction(k=>localStorage.getItem(k)==='1',key,{polling:50});
 account='MAO-AAAAAAAAAAAA';await home();await waitPage(2);assert.equal(await p.evaluate(k=>sessionStorage.getItem(k),key),null,'account A legacy record migrated and dropped');
 // Already on the desktop, the original gesture bar deliberately takes you to page 1.
 if(apple){const point=await p.waitForFunction(()=>{const el=document.querySelector('.gesture-bar[data-maomao-home-indicator-ready="1"]'),r=el?.getBoundingClientRect();if(!r||!r.width||!r.height)return null;const x=r.x+r.width/2,y=r.y+r.height/2;return el.contains(document.elementFromPoint(x,y))?{x,y}:null;});const {x,y}=await point.jsonValue();await p.touchscreen.tap(x,y);}else await p.locator('.gesture-bar[data-maomao-home-indicator-ready="1"]').tap();try{await p.waitForFunction(k=>localStorage.getItem(k)==='0',key);await waitPage(0);}catch(e){console.log('HOME BAR FAILURE',JSON.stringify(await p.evaluate(k=>({trace:window.__dotTrace,active:document.querySelector('.dot.active')?.dataset.page,scroll:document.querySelector('#homeScreen')?.scrollLeft,memory:localStorage.getItem(k)}),key)));throw e;}
 // A corrupt/out-of-range stored page cannot leave a blank desktop.
 await pick(2);await app('app_library',2);await p.evaluate(k=>localStorage.setItem(k,'3'),key);await tapActual(p.locator('.js-to-desktop:visible').first());await waitPage(2);
 await app('app_library',2);await p.evaluate(k=>localStorage.setItem(k,'999'),key);await tapActual(p.locator('.js-to-desktop:visible').first());await waitPage(0);
 assert.deepEqual(errors,[]);
 console.log('PASS actual settings/characters href return, reading own return and history, dock/chat return, refresh, same-context account isolation, original desktop home gesture and invalid-state clamp',apple?'WebKit':'Chromium');
 await ctx.close();
}finally{await browser.close();await server.close();}
