// Latest confirmed interaction: blank tap does nothing; existing long-press
// menu routes to the existing settings wallpaper manager. No new gesture.
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
const KEY='home_custom_wallpaper',A='MAO-AAAAAAAAAAAA',B='MAO-BBBBBBBBBBBB';
export async function runDesktopWallpaper({labelOnly=false}={}){
 const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer(),engine=apple?webkit:chromium,exe=apple?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH;let browser;
 try{
  browser=await engine.launch({...(exe?{executablePath:exe}:{}),...(apple?{}:{args:['--no-sandbox']})});
  const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});let actor=A;
  await ctx.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:actor,status:'active',role:'user'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();const res=await r.fetch(),html=await res.text();return r.fulfill({response:res,body:html.replace(/<head\b[^>]*>/i,h=>h+'<meta name="mao-account-id" content="'+actor+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>')});});
  const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(20000);
  const stored=()=>page.evaluate(key=>window.MAOMAOWallpaperStore.getByKey(key),KEY);
  const desktop=async()=>{await page.goto(server.origin+'/index.html',{waitUntil:'load'});await page.waitForFunction(id=>window.__MAO_ACCOUNT_SCOPE__?.ready&&window.__MAO_ACCOUNT_SCOPE__.accountId===id,actor);await page.waitForFunction(()=>/^\d{2}:\d{2}$/.test(document.getElementById('clgTime')?.textContent||'')&&!document.documentElement.classList.contains('nf-enter'));await page.waitForTimeout(400);};
  const point=async(i=0,edge=false)=>page.evaluate(({i,edge})=>{const w=innerWidth,h=innerHeight;for(let y=h-200-i*20;y>60;y-=10)for(const x of (edge?[w-5,w-12,4,12]:[w/2,12,w-12,4,w-5])){const e=document.elementFromPoint(x,y);if(e?.closest('#homeScreen')&&!e.closest('[data-drag],.dot,#dockBar,.clock-palette,.edit-mode-indicator,#homeActionMenu,button,a,input'))return{x,y};}return null;},{i,edge});
  const noPopup=async()=>{assert.equal(await page.locator('#r4DesktopBgOverlay').isVisible(),false);assert.equal(await page.evaluate(()=>document.body.classList.contains('home-editing')),false);assert.match(page.url(),/index\.html$/);};
  await desktop();assert.ok(!await stored());
  // Pre-existing real wallpaper is retained across ordinary taps and re-entry.
  await page.evaluate(async ({key,data})=>{await window.MAOMAOWallpaperStore.saveByKey(key,data);await window.MAOMAOApplyDesktopWallpaper();},{key:KEY,data:'data:image/png;base64,'+PNG.toString('base64')});
  const original=await stored();assert.match(original,/^data:image\//);await desktop();await page.waitForFunction(()=>document.documentElement.getAttribute('data-home-wallpaper')==='custom');
  for(let i=0;i<3;i++){const p=await point(i);assert.ok(p);await page.touchscreen.tap(p.x,p.y);await page.waitForTimeout(100);await noPopup();assert.equal(await stored(),original);}
  console.log('PASS ordinary blank taps retain existing wallpaper',engine.name());
  // Real unchanged menu entry. Chromium uses actual CDP touch hold; WPE
  // provides a real pointer hold (ordinary taps above use touchscreen).
  // Hold outside the fixed menu's rectangle so a native release cannot
  // activate a menu button underneath the original finger position.
  const hold=await point(1,true);assert.ok(hold);
  const menu=page.locator('#homeActionMenu');
  if(!apple){const cdp=await ctx.newCDPSession(page);await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:hold.x,y:hold.y,radiusX:1,radiusY:1,force:1,id:1}]});try{await menu.waitFor({timeout:5000});}finally{await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await cdp.detach();}}
  else{await page.mouse.move(hold.x,hold.y);await page.mouse.down();try{await menu.waitFor({timeout:5000});}finally{await page.mouse.up();}}
  await menu.waitFor();assert.equal(await page.evaluate(()=>document.body.classList.contains('home-editing')),true);
  await menu.getByRole('menuitem',{name:'编辑墙纸'}).tap();await page.waitForURL('**/settings/settings.html?page=05&sub=wallpaper-manager');await page.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready===true);
  const host=page.locator('.v9-shadow-host[data-v9-page="05"]'),wall=host.locator('#wallpaperPage');await wall.waitFor();const slot=wall.locator('.wall-slot[data-slot="desktop"]');
  assert.equal(await slot.locator('.wall-slot-info strong').innerText(),'桌面壁纸');assert.doesNotMatch(await slot.innerText(),/聊天首页封面/);assert.ok(await slot.getByRole('button',{name:'上传桌面壁纸'}).isVisible());await slot.locator('[data-reset-wall="desktop"]').waitFor();assert.equal(await stored(),original);assert.equal(await page.evaluate(()=>localStorage.getItem('chat_list_cover_v1')),null);
  const [cancel]=await Promise.all([page.waitForEvent('filechooser'),slot.getByRole('button',{name:'上传桌面壁纸'}).tap()]);await cancel.setFiles([]);await page.waitForTimeout(150);assert.equal(await stored(),original,'system picker cancellation must not save');
  console.log('PASS explicit existing menu route, correct label, cancel preserves wallpaper',engine.name());
  if(!labelOnly){
   const [chooser]=await Promise.all([page.waitForEvent('filechooser'),slot.getByRole('button',{name:'上传桌面壁纸'}).tap()]);await chooser.setFiles({name:'fixture.png',mimeType:'image/png',buffer:PNG});await page.waitForFunction(async ({key,original})=>{const s=await MAOMAOWallpaperStore.getByKey(key);return s&&s!==original;},{key:KEY,original});const saved=await stored();assert.match(saved,/^data:image\/jpeg/);
   await desktop();await page.waitForFunction(()=>document.documentElement.getAttribute('data-home-wallpaper')==='custom');assert.equal(await stored(),saved);assert.match(await page.evaluate(()=>document.documentElement.style.getPropertyValue('--desktop-bg-img')),/data:image\//);
   actor=B;await desktop();assert.ok(!await stored(),'other account has no wallpaper entry');actor=A;await desktop();await page.waitForFunction(()=>document.documentElement.getAttribute('data-home-wallpaper')==='custom');assert.equal(await stored(),saved,'original account wallpaper not lost');
   await page.goto(server.origin+'/settings/settings.html?page=05&sub=wallpaper-manager');await wall.waitFor();await slot.locator('[data-reset-wall="desktop"]').tap();await page.waitForFunction(async key=>!await MAOMAOWallpaperStore.getByKey(key),KEY);await desktop();await page.waitForFunction(()=>document.documentElement.getAttribute('data-home-wallpaper')!=='custom');assert.ok(!await stored());assert.equal(await page.evaluate(()=>localStorage.getItem('chat_list_cover_v1')),null);await noPopup();
   console.log('PASS explicit upload, persisted desktop background, account separation and restore',engine.name());
  }
  assert.deepEqual(errors,[]);await ctx.close();console.log('PASS desktop wallpaper',engine.name());
 }finally{await browser?.close();await server.close();}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await runDesktopWallpaper();
