import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit', engine=apple?'WebKit':'Chromium';
const server=await startPwaBuiltServer(), browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
let account='MAO-SETTINGSA1227';
try {
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],reducedMotion:'reduce',serviceWorkers:'block'});
 await ctx.route('**/*',async r=>{
   const u=new URL(r.request().url()); if(u.origin!==server.origin)return r.abort();
   if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});
   if(r.request().resourceType()!=='document')return r.continue();
   const res=await r.fetch();
   return r.fulfill({response:res,body:(await res.text()).replace(/<head\b[^>]*>/i,head=>head+'<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/account/account-scope.js?v=2"></script><script src="/shared/js/mao-account-scope.js?mao_rev='+server.release+'"></script>')});
 });
 const p=await ctx.newPage(), errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(13000);
 const home='/settings/settings.html',open=(suffix='')=>p.goto(server.origin+home+suffix,{waitUntil:'domcontentloaded'});
 const root=p.locator('[data-v9-page="05"]'),el=sel=>root.locator(sel),panel=el('#fontsPage.active'),size=el('#fontsPage #fontSize');
 for (const width of [360,390,411,430,600,768]) {
   await p.setViewportSize({width,height:width<500?844:1024});await open();
   await p.locator('.lp-item[data-idx="4"]').tap();await el('[data-open="fontsPage"]').tap();await panel.waitFor();
   assert.equal(await el('#mainPage input#fontSize').count(),0);assert.equal(await el('#mainPage #fontSizeValue').count(),0);
   assert.equal(await panel.locator('#fontSize').count(),1);
   const metrics=await panel.evaluate(n=>{const back=n.querySelector('[data-close]').getBoundingClientRect(),title=n.querySelector('h2').getBoundingClientRect();return {padding:parseFloat(getComputedStyle(n).paddingTop),back:back.top,title:title.top,visible:getComputedStyle(document.getElementById('backBtn')).visibility,overflow:n.scrollWidth-n.clientWidth}});
   assert.equal(metrics.padding,20,'dedicated child owns its signed 20px top; emulated inset=0');assert.ok(metrics.back>=0&&metrics.back<45&&metrics.title>metrics.back);assert.equal(metrics.visible,'hidden');assert.ok(metrics.overflow<=1);
   assert.equal(await el('#mainPage').evaluate(n=>getComputedStyle(n).paddingTop),'84px','keep parent INDEX clearance');
   for(const n of ['12','24']){await size.fill(n);await size.dispatchEvent('input');for(const s of ['#fontPreviewCn','#fontPreviewEn'])assert.equal(await panel.locator(s).evaluate(x=>getComputedStyle(x).fontSize),n+'px');}
   const outside=await el('.specimen-cn').evaluate(n=>n.style.fontSize);assert.equal(outside,'');
   await panel.locator('[data-close]').tap();await el('[data-open="fontsPage"]').tap();assert.equal(await size.inputValue(),'14','BACK must discard the unsaved size draft');
   console.log(engine,width,'nested back y',metrics.back,'editor preview 12/24, no parent live control; original INDEX retained');
 }
 // Trusted horizontal thumb interaction (WPE mouse; Chromium touch). A
 // vertical pan on the same target must not persist a new size or change pages.
 await p.setViewportSize({width:411,height:818});await size.scrollIntoViewIfNeeded();
 await size.fill('16');await size.dispatchEvent('input');const box=await size.boundingBox();const x=Math.round(box.x+box.width*.34),y=Math.round(box.y+box.height/2);
 if (!apple){
   const cdp=await ctx.newCDPSession(p);
   async function drag(dx,dy,startX=x){
     await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:startX,y}]});
     for(let i=1;i<=7;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:startX+dx*i/7,y:y+dy*i/7}]});
     await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   }
   await drag(0,-85,Math.round(box.x+box.width*.75));assert.equal(await size.inputValue(),'16','vertical scrolling does not alter draft');
   await size.scrollIntoViewIfNeeded();
   const b=await size.boundingBox(),yy=Math.round(b.y+b.height/2);let start=Math.round(b.x+b.width*.34);
   await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:start,y:yy}]});
   for(let i=1;i<=6;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:start+b.width*.45*i/6,y:yy}]});
   await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 } else {
   await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+box.width*.45,y,{steps:8});await p.mouse.up();
 }
 assert.ok(Number(await size.inputValue())>=19,'real horizontal drag changes value');assert.equal(await p.locator('#backNum').textContent(),'05');
 await size.fill('20');await size.dispatchEvent('input');
 await panel.locator('[data-font="heiti"]').tap();await panel.locator('[data-font="serif"]').tap();await panel.locator('[data-save-close]').tap();
 await open('?page=05&sub=font-manager');await panel.waitFor();assert.equal(await size.inputValue(),'20');
 assert.match(await panel.locator('#fontPreviewEn').evaluate(n=>getComputedStyle(n).fontFamily),/Georgia/);
 assert.match(await panel.locator('#fontPreviewCn').evaluate(n=>getComputedStyle(n).fontFamily),/Arial/);
 assert.equal(await p.evaluate(()=>localStorage.getItem('font_size_global')),'20');
 account='MAO-SETTINGSB1227';await open('?page=05&sub=font-manager');await panel.waitFor();assert.equal(await p.evaluate(()=>window.__MAO_ACCOUNT_SCOPE__.accountId),account);assert.equal(await size.inputValue(),'14');assert.equal(await p.evaluate(()=>localStorage.getItem('font_size_global')),null);
 account='MAO-SETTINGSA1227';await open('?page=05&sub=font-manager');await panel.waitFor();assert.equal(await size.inputValue(),'20');
 // The other nested editor families use the exact same hidden-INDEX rule;
 // page 09 has its safe area on its own header, not on its enclosing panel.
 for(const [idx,button,pane] of [[2,'#openService','#servicePage'],[3,'#openPermissions','#permissionsPage'],[8,'#soundSummary','#soundPage']]){
   await open();await p.locator('.lp-item[data-idx="'+idx+'"]').tap();
   const h=p.locator('[data-v9-page="'+String(idx+1).padStart(2,'0')+'"]');
   await h.locator(button).tap();const n=h.locator(pane+'.active');await n.waitFor();
   const m=await n.evaluate(e=>({outer:parseFloat(getComputedStyle(e).paddingTop),back:e.querySelector('.subtop button,.subpage-head button').getBoundingClientRect().top,index:getComputedStyle(document.getElementById('backBtn')).visibility}));
   assert.equal(m.outer,idx===8?0:20);assert.ok(m.back>=0&&m.back<45);assert.equal(m.index,'hidden','active '+pane+' owns BACK, not an inactive neighbour');
 }
 assert.deepEqual(errors,[]);console.log(engine,'PASS original nested header geometry, trusted drag, size/face reload, account isolation and other settings families');
 await ctx.close();
}finally{await browser.close();await server.close()}
