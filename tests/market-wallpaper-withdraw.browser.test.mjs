import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
for(const [engineName,engine] of Object.entries({chromium,webkit}))test('desktop marketplace drops built-in wallpaper promotion without touching owned images: '+engineName,{timeout:140000},async()=>{
 const server=await startPwaBuiltServer({root:process.env.MARKET_DIST||'dist'}), apple=engineName==='webkit';let browser;
 try{browser=await engine.launch({executablePath:apple?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH,...(!apple?{args:['--no-sandbox']}:{})});
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],reducedMotion:'reduce',serviceWorkers:'block',viewport:{width:390,height:844}}),a='MAO-AAAAAAAAAAAA',b='MAO-BBBBBBBBBBBB';
 async function actor(id){
  const p=await ctx.newPage();p.setDefaultTimeout(15000);p.on('dialog',d=>d.accept());
  await p.route('**/*',async r=>{const u=new URL(r.request().url());if(['blob:','data:'].includes(u.protocol))return r.continue();if(u.origin!==server.origin)return r.abort();
   if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id,role:'user',status:'active'}}});
   if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});
   if(!u.pathname.endsWith('.html'))return r.continue();const response=await r.fetch(),html=await response.text();
   return r.fulfill({response,body:html.replace(/<head\b[^>]*>/i,h=>h+'<meta name="mao-account-id" content="'+id+'"><meta name="mao-account-role" content="user"><script src="/account/account-scope.js?v=2" data-mao-account-scope></script><script src="/shared/js/mao-account-scope.js?v=4" data-mao-account-scope></script>')});
  });await p.goto(server.origin+'/theme-store/theme-store.html?category=mine');await p.waitForFunction(id=>window.__MAO_ACCOUNT_SCOPE__?.ready&&window.__MAO_ACCOUNT_SCOPE__.accountId===id,id);return p;
 }
 const A=await actor(a),B=await actor(b);
 async function capture(p){return p.evaluate(async()=>({wall:await MAOMAOWallpaperStore.get(),collection:MAOMAOMarketCollection.read(),source:await Promise.all(MAOMAOMarketCollection.read().creations.map(x=>MAOMAOWallpaperStore.getByKey(x.key)))}));}
 async function seed(p,color,label){
  await p.evaluate(async([color,label])=>{const canvas=document.createElement('canvas');canvas.width=canvas.height=2;const d=canvas.getContext('2d');d.fillStyle=color;d.fillRect(0,0,2,2);const png=canvas.toDataURL();
   await MAOMAOWallpaperStore.save(png);
   // Install a previously saved personal creation as the regression's pre-existing state; this is
   // not a test of the unrelated creation uploader or an insertion into the live community catalog.
   const id='m_prior_'+label.slice(-1),key='market_creation_'+id,record=MAOMAOMarketCollection.read();
   await MAOMAOWallpaperStore.saveByKey(key,png);record.creations.push({id,name:label,key,createdAt:123});
   localStorage.setItem('maomao_market_collection_v1',JSON.stringify(record));MAOMAOMarketCollection.favorite('default');
   localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'role-1',name:'测试角色',persona:'测试'}]));
  },[color,label]);return capture(p);
 }
 const keptA=await seed(A,'#dd5577','我的上传A'),keptB=await seed(B,'#447799','我的上传B');assert.notEqual(keptA.wall,keptB.wall);
 const forbidden=/(壁纸收藏|本季壁纸|商城精选壁纸|留白纸页|影的留痕|石墨夜幕|银色褶影|黑白剪影|安静的晨光)/;
 async function noCatalog(p){assert.doesNotMatch(await p.locator('#storeContent').innerText(),forbidden);assert.equal(await p.locator('[data-id="wallpapers"],[data-action="market-wallpaper-apply"]').count(),0);}
 await A.bringToFront();await A.goto(server.origin+'/index.html');await A.locator('[data-drag="app_theme_store"]').tap();await A.waitForURL('**/theme-store/theme-store.html');await A.locator('#bubbleScope').waitFor();
 assert.equal(await A.locator('.creator-market-entry').getAttribute('href'),'creator-market.html');assert.equal(await A.locator('#categoryNav .category-tab').count(),4);
 for(const width of [320,360,375,390,412,430,600,768]){await A.setViewportSize({width,height:844});await noCatalog(A);assert.ok(await A.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 assert.ok(await A.locator('.pink-star-card').evaluate(e=>e.getBoundingClientRect().top<innerHeight));}
 await A.setViewportSize({width:390,height:844});await A.locator('#bubbleScope').selectOption('role-1');await A.locator('[data-action="pink-star-apply"]').tap();
 await A.waitForFunction(()=>document.querySelector('[data-action="pink-star-apply"]')?.getAttribute('aria-pressed')==='true'&&!!MaoBubbleStyle.selected('role','role-1'));
 await A.locator('[data-action="bubble-apply"][data-id="builtin-candy-fog-outline"]').tap();
 await A.waitForFunction(()=>MaoBubbleStyle.selected('role','role-1')?.myBubbleBg==='#FFF5FA');
 await A.locator('[data-category="themes"]').tap();await A.locator('[data-theme-id="default"]').waitFor();await noCatalog(A);
 await A.locator('[data-category="categories"]').tap();await noCatalog(A);assert.equal(await A.locator('[data-sf="category"][data-id="bubbles"]').count(),1);
 await A.locator('[data-sf="category"][data-id="appearance"]').tap();await A.waitForURL('**/settings/settings.html?page=05&sub=wallpaper-manager');await A.goBack();await A.locator('#categoryNav').waitFor();
 await A.locator('[data-category="mine"]').tap();await A.locator('[data-sf="mine-tab"][data-id="creations"]').tap();await A.getByText('我的上传A',{exact:true}).waitFor();assert.equal(await A.locator('[data-sf="upload"]').count(),1);await noCatalog(A);
 await A.locator('[data-sf="mine-tab"][data-id="using"]').tap();await noCatalog(A);
 await A.locator('[data-sf="mine-tab"][data-id="favorites"]').tap();await A.locator('[data-theme-id="default"]').waitFor();
 await A.reload();assert.deepEqual(await capture(A),keptA);await B.bringToFront();await B.reload();assert.deepEqual(await capture(B),keptB);assert.equal(await B.evaluate(()=>MaoBubbleStyle.selected('role','role-1')),null);
 await A.bringToFront();await A.goto(server.origin+'/index.html');await A.locator('[data-drag="app_theme_store"]').tap();await A.locator('#bubbleScope').waitFor();await A.locator('#backButton').tap();await A.waitForURL('**/index.html');
 await ctx.close();}finally{await browser?.close();await server.close();}
});
