import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer({root:process.env.DIST||'dist'});
const browser=await (apple?webkit:chromium).launch(apple?{}:{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
const artwork='https://fixture-art.invalid/decor.png';
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
 const p=await ctx.newPage();p.setDefaultTimeout(22000);
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/X2sAAAAASUVORK5CYII=','base64');
 let decorations=0;
 await p.route('**/*',async r=>{
  const u=new URL(r.request().url());
  if(u.href===artwork){decorations++;return r.fulfill({status:200,contentType:'image/png',body:png});}
  if(u.origin!==server.origin)return r.abort();
  if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-AAAAAAAAAAAA',role:'user',status:'active'}}});
  if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});
  if(u.pathname.endsWith('/wallpaper-store.js')){
   const response=await r.fetch(),body=await response.text();
   return r.fulfill({response,body:body+';window.__wallReads=[];{const s=window.MAOMAOWallpaperStore,old=s.getByKey;s.getByKey=function(key){window.__wallReads.push(key);return old.call(this,key);};}'});
  }
  if(!u.pathname.endsWith('.html'))return r.continue();
  const response=await r.fetch(),body=await response.text(),scope='<meta name="mao-account-id" content="MAO-AAAAAAAAAAAA"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>';
  return r.fulfill({response,body:body.replace(/<head\b[^>]*>/i,m=>m+scope)});
 });
 const css='/beauty/beauty.html?workbench=1&panel=css';
 await p.goto(server.origin+css);
 await p.waitForFunction(()=>window.MaoBubbleStyle&&window.MAOMAOWallpaperStore&&window.__MAO_ACCOUNT_SCOPE__?.ready);
 await p.evaluate(async artwork=>{
  const c=document.createElement('canvas');c.width=640;c.height=640;const ctx=c.getContext('2d');ctx.fillStyle='red';ctx.fillRect(0,0,640,640);
  const data=c.toDataURL('image/jpeg');
  for(const key of ['home_custom_wallpaper','beauty_chat_bg_global','app_page_wallpaper'])await MAOMAOWallpaperStore.saveByKey(key,data);
  const config={myBubbleDecorations:[{url:artwork,x:60,y:20,width:24,opacity:.85}],chatBg:'idb-image:beauty_chat_bg_global'};
  const ok=MaoBubbleStyle.applyDraft('global','',config,true);
  if(!ok)throw Error('fixture config could not be applied');
 },artwork);
 await p.reload();await p.locator('#tabCss:not(.hide)').waitFor();
 await p.waitForTimeout(200);
 assert.equal(await p.locator('#vbDecorList img[src]').count(),0);
 assert.equal(await p.locator('#vbPreview .chat-beauty-decoration').count(),0);
 assert.equal(decorations,0,'direct CSS entry never requests visual decoration');
 assert.equal(await p.evaluate(()=>window.__wallReads.filter(k=>k==='beauty_chat_bg_global').length),0,'direct CSS does not hydrate visual background');
 await p.locator('#beautyTabs [data-tab="visual"]').click();
 await p.waitForFunction(()=>document.querySelector('#vbPreview .chat-beauty-decoration[src]'));
 assert.ok(decorations>0,'visible visual preview owns real image request');
 // The approved editor starts the decoration section collapsed. Only a real
 // open action makes its thumbnails eligible to read; scroll the image itself.
 const decor=p.locator('details.vb-advanced-card').filter({has:p.locator('summary').filter({hasText:'装饰图片叠加'})});
 assert.equal(await decor.count(),1);
 assert.equal(await decor.evaluate(el=>el.open),false);
 assert.equal(await p.locator('#vbDecorList img[src]').count(),0,'collapsed decoration editor has no thumbnail load');
 await decor.locator('summary').click();
 const thumb=p.locator('#vbDecorList .vb-decor-thumb').first();await thumb.scrollIntoViewIfNeeded();
 await p.waitForFunction(()=>document.querySelector('#vbDecorList img[src]'));
 assert.ok(await p.locator('#vbDecorList .wb-safe-slider').count()>0,'dynamic decoration sliders are intent-locked');
 await p.locator('#beautyTabs [data-tab="css"]').click();
 assert.equal(await p.locator('#vbDecorList img[src]').count(),0);
 assert.equal(await p.locator('#vbPreview .chat-beauty-decoration[src]').count(),0);
 assert.equal(await p.evaluate(()=>!!document.querySelector('#vbPreview').__chatBeautyObserver),false);
 for(const sub of ['font-manager','icon-manager']){
  await p.goto(server.origin+'/settings/settings.html?page=05&sub='+sub+'&workbench=1');
  try {await p.locator(sub==='font-manager'?'#fontsPage.active':'#iconsPage.active').waitFor();}
  catch(error){console.log('R3 route diagnostic',JSON.stringify(await p.evaluate(()=>{const host=document.querySelector('[data-v9-page="05"]'),root=host?.shadowRoot;return {url:location.href,deck:document.querySelector('#deck')?.className,screen:host?.closest('.screen')?.outerHTML.slice(0,220),mounted:window.__V9_MOUNT__?.mounted,panels:['fontsPage','iconsPage','wallpaperPage'].map(id=>({id,cls:root?.getElementById(id)?.className,aria:root?.getElementById(id)?.getAttribute('aria-hidden')})),ready:window.__MAO_ACCOUNT_SCOPE__?.ready,reads:window.__wallReads,body:document.body.innerText.slice(0,160)};})));throw error;}
  const reads=await p.evaluate(()=>window.__wallReads||[]);
  assert.equal(reads.filter(k=>k==='home_custom_wallpaper'||k==='beauty_chat_bg_global').length,0,'R3 '+sub+' does not fetch unrelated wallpaper previews');
 }
 await p.goto(server.origin+'/settings/settings.html?page=05&sub=wallpaper-manager');
 await p.locator('#wallpaperPage.active').waitFor();
 const row=p.locator('#wallpaperPage [data-slot="desktop"]');await row.scrollIntoViewIfNeeded();
 await row.locator('.wall-thumb[src]').waitFor();
 assert.ok((await p.evaluate(()=>window.__wallReads)).includes('home_custom_wallpaper'));
 await p.locator('#wallpaperPage [data-close]').first().click();
 await p.waitForFunction(()=>!document.querySelector('[data-v9-page="05"]')?.shadowRoot?.getElementById('wallpaperPage')?.classList.contains('active'));
 assert.equal(await row.locator('.wall-thumb[src]').count(),0,'closed R3 panel releases bitmap URL');
 console.log('PASS actual CSS/visual tab separation, visible media, dynamic slider, R3 unrelated wallpaper avoidance and release',apple?'WebKit':'Chromium');
 await ctx.close();
}finally{await browser.close();await server.close();}
