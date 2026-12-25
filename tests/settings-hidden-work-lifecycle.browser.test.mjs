import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

// Actual signed settings directory and panel, not a separate preview.
for(const [name,engine] of [['Chromium',chromium],['WebKit',webkit]])test(name+' settings laziness and old-engine decorative fallback',{timeout:150000},async()=>{
 const server=await startPwaBuiltServer({root:process.env.DIST||'dist'});
 let browser;
 try{
  browser=await engine.launch(name==='Chromium'?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}:{});
  const device=devices[name==='Chromium'?'Pixel 7':'iPhone 13'];
  const ctx=await browser.newContext({...device,viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
  async function routes(c){
    await c.route(/^https?:\/\//,r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
    await c.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}}));
    await c.route('**/shared/js/wallpaper-store.js*',async r=>{
      const response=await r.fetch(),body=await response.text();
      await r.fulfill({response,body:body+`\n;(function(){const s=window.MAOMAOWallpaperStore;const keys=s.getExistingKeys;window.__iconMetaBatches=[];s.getExistingKeys=function(k){const icon=k.filter(x=>x.startsWith('home_icon_img_'));if(icon.length)window.__iconMetaBatches.push(icon.length);return keys.call(this,k)};})();`});
    });
    await c.addInitScript(()=>{const original=setInterval;window.__oldMeterIntervals=0;window.setInterval=function(fn,...args){if(String(fn).includes('cpuVal')&&String(fn).includes('ramVal'))window.__oldMeterIntervals++;return original.call(this,fn,...args)}});
  }
  await routes(ctx);
  const p=await ctx.newPage();p.setDefaultTimeout(18000);
  async function openPage(page,idx){
    const btn=page.locator('.lp-item[data-idx="'+idx+'"]');await btn.scrollIntoViewIfNeeded();await btn.tap();
    await page.waitForFunction(i=>opened&&!isAnimating&&currentIdx===i&&window.__V9_MOUNT__?.mounted.includes(PAGE_LABELS[i]),idx);
  }
  async function index(page){await page.locator('#deckUi > #backBtn').tap();await page.waitForFunction(()=>!opened&&!isAnimating);}
  const count=page=>page.evaluate(()=>window.__iconMetaBatches);
  await p.goto(server.origin+'/settings/settings.html');
  await openPage(p,4);
  const host=p.locator('[data-v9-page="05"]'),panel=host.locator('#iconsPage'),open=host.locator('[data-open="iconsPage"]');
  assert.equal(await panel.getAttribute('data-desktop-icon-bound'),null);
  assert.equal(await host.locator('[data-mao-icon-files]').count(),0);
  assert.deepEqual(await count(p),[],'no hidden icon metadata or editor initialization on appearance overview');
  assert.equal(await p.evaluate(()=>window.__oldMeterIntervals),0);
  await p.evaluate(()=>localStorage.setItem('home_icon_img_app_chat','data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP0YAAAAASUVORK5CYII='));
  await open.scrollIntoViewIfNeeded();await open.tap();
  await panel.waitFor({state:'visible'});
  await p.waitForFunction(()=>{const h=document.querySelector('[data-v9-page="05"]')?.shadowRoot;return h?.querySelector('[data-icon-item="聊天"] small')?.textContent==='已自定义'&&h?.querySelector('[data-mao-icon-files]')&&window.__iconMetaBatches?.length===1});
  assert.equal(await panel.getAttribute('data-desktop-icon-bound'),'');
  assert.equal(await p.getByRole('button',{name:'恢复聊天默认图标',exact:true}).isVisible(),true);
  const first=await count(p);assert.equal(first.length,1);assert.ok(first[0]>=8);
  await panel.locator('[data-close]').first().tap();await p.waitForFunction(()=>!document.querySelector('[data-v9-page="05"]').shadowRoot.getElementById('iconsPage').classList.contains('active'));
  await index(p);
  await openPage(p,4);assert.deepEqual(await count(p),first);
  await open.scrollIntoViewIfNeeded();await open.tap();
  await p.waitForFunction(()=>window.__iconMetaBatches?.length===2);
  assert.equal((await count(p))[1],first[0]);
  console.log(JSON.stringify({engine:name,overviewIconReads:0,openedIconMetadataBatches:await count(p),retiredMeterStarts:await p.evaluate(()=>window.__oldMeterIntervals)}));
  await ctx.close();

  // Modern engines emulate the old missing API while exercising real V9 UI.
  const fallback=await browser.newContext({...device,viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'no-preference'});
  await routes(fallback);
  await fallback.addInitScript(()=>Object.defineProperty(window,'IntersectionObserver',{configurable:true,value:undefined}));
  const old=await fallback.newPage();old.setDefaultTimeout(22000);
  await old.goto(server.origin+'/settings/settings.html');
  await openPage(old,2);
  const decorative=old.locator('[data-v9-page="03"]');
  const flake=decorative.locator('.snow i').first();
  await flake.waitFor({state:'attached'});
  assert.equal(await decorative.getAttribute('data-mao-decor-visible'),'');
  assert.equal(await flake.evaluate(e=>getComputedStyle(e).animationPlayState),'running');
  await index(old);
  assert.equal(await decorative.getAttribute('data-mao-decor-visible'),null);
  assert.equal(await flake.evaluate(e=>getComputedStyle(e).animationPlayState),'paused');
  await openPage(old,3);
  const cloud=old.locator('[data-v9-page="04"]');
  assert.equal(await cloud.getAttribute('data-mao-decor-visible'),'');
  assert.equal(await decorative.getAttribute('data-mao-decor-visible'),null);
  assert.equal(await flake.evaluate(e=>getComputedStyle(e).animationPlayState),'paused');
  await fallback.close();
 }finally{await browser?.close();await server.close()}
});
