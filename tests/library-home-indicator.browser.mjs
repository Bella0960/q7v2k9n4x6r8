import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

const engine=process.env.ENGINE||'chromium',apple=engine==='webkit';
const browser=await (apple?webkit:chromium).launch({executablePath:(apple?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH)||undefined});
const server=await startPwaBuiltServer({root:process.env.DIST||'dist'});
const baseline=process.env.BASELINE==='1';
try {
  const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
  await ctx.route(/^https?:\/\//,route=>route.request().url().startsWith(server.origin+'/')?route.continue():route.abort());
  await ctx.route('**/api/accounts/me',route=>route.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}}));
  const page=await ctx.newPage();
  await page.goto(server.origin+'/index.html');
  const app=page.locator('[data-drag=app_library]').first();
  await app.scrollIntoViewIfNeeded();
  await app.tap();
  await page.waitForURL('**/library/library.html');
  const shelf=page.locator('[data-route=shelf]'), hit=page.locator('.maomao-global-home-indicator-hit-target');
  await hit.waitFor();
  await page.waitForFunction(()=>{
    const h=document.querySelector('.maomao-global-home-indicator-hit-target');
    return h&&Math.abs(h.getBoundingClientRect().height-h.offsetHeight)<.025;
  });
  const read=()=>page.evaluate(()=>{
    const tab=document.querySelector('[data-route=shelf]');
    const bar=document.querySelector('.maomao-global-home-indicator');
    const hit=document.querySelector('.maomao-global-home-indicator-hit-target');
    const label=tab.querySelector('.tab-label').getBoundingClientRect();
    const icon=tab.querySelector('svg').getBoundingClientRect();
    const bounds=hit.getBoundingClientRect(), rect=bar.getBoundingClientRect();
    const point=r=>({x:(r.left+r.right)/2,y:(r.top+r.bottom)/2});
    const isShelf=({x,y})=>document.elementFromPoint(x,y)?.closest('[data-route=shelf]')===tab;
    return {label:point(label),icon:point(icon),labelBottom:label.bottom,labelTop:label.top,hitTop:bounds.top,hitBottom:bounds.bottom,
      hitOwn:document.elementFromPoint(point(bounds).x,point(bounds).y)===hit,
      visualTop:rect.top+(rect.height-4)/2,visualBottom:rect.bottom-(rect.height-4)/2,
      inset:parseFloat(getComputedStyle(document.querySelector('#tabbar')).paddingBottom),vh:document.querySelector('#tabbar').getBoundingClientRect().bottom,iconOwn:isShelf(point(icon)),labelOwn:isShelf(point(label))};
  });
  const check=async (name,expectedInset=0,tabs=true)=>{
    const g=await read(); console.log(engine,name,JSON.stringify(g));
    assert.ok((!tabs||g.iconOwn&&g.labelOwn)&&g.hitOwn,'actual hit targets must be disjoint at each control center');
    assert.ok(g.hitTop>=g.labelBottom+0.5,'paint and hit strip must both clear the text');
    assert.ok(Math.abs(g.hitTop-g.visualTop)<1&&Math.abs(g.hitBottom-g.visualBottom)<1,'visible and clickable strip aligned');
    assert.equal(g.inset,expectedInset);
    assert.ok(Math.abs(g.vh-g.hitBottom-expectedInset-3)<1,'keep 3px inside the native safe area');
    return g;
  };
  if(baseline){
    const old=await read();console.log(engine,'old overlap',JSON.stringify(old));
    assert.ok(old.hitTop<old.labelBottom&&old.hitBottom>old.labelTop);
  }else{
    let g=await check('home');
    await page.touchscreen.tap(g.icon.x,g.icon.y);
    await page.waitForURL(url=>url.hash==='#shelf');
    await page.locator('#shelfView:not(.is-hidden)').waitFor();
    await check('shelf');
    await page.locator('[data-route=home]').tap();
    await page.waitForURL(url=>url.hash==='#home');
    g=await check('home again');
    await page.touchscreen.tap(g.label.x,g.label.y);
    await page.waitForURL(url=>url.hash==='#shelf');
    await page.locator('[data-route=home]').tap();
    await page.waitForURL(url=>url.hash==='#home');
    g=await check('former bar crossing point');
    await page.touchscreen.tap(g.label.x,g.vh-g.inset-18);
    await page.waitForURL(url=>url.hash==='#shelf');
    await page.locator('[data-route=settings]').tap();
    await page.waitForURL(url=>url.hash==='#settings');
    await page.locator('#settingsView:not(.is-hidden)').waitFor();
    await check('settings');

    // Exercise a nonzero CSS env() inset on supporting Chromium builds.
    if(!apple){
      const cdp=await ctx.newCDPSession(page);
      try{await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets:{bottom:34,bottomMax:34}});}
      catch(e){if(!String(e).includes("wasn't found"))throw e;}
      if((await read()).inset===34)await check('settings simulated 34px safe area',34);
      await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets:{}}).catch(()=>{});
      await cdp.detach();
    }
    await page.locator('[data-route=shelf]').tap();
    await page.locator('#shelfGrid [data-book-id]').first().tap();
    await page.locator('#readerView:not(.is-hidden) #readerBody .reader-paragraph').first().waitFor();
    await check('reader',0,false);
    await page.locator('#readerBack').tap();
    await page.locator('#shelfView:not(.is-hidden)').waitFor();
    await page.evaluate(()=>{
      localStorage.setItem('settings_home_indicator_visible','0');
      dispatchEvent(new Event('maomao:home-indicator-change'));
    });
    await hit.waitFor({state:'hidden'});
    await page.evaluate(()=>{
      localStorage.removeItem('settings_home_indicator_visible');
      dispatchEvent(new Event('maomao:home-indicator-change'));
    });
    await hit.tap();
    await page.waitForURL('**/index.html');
    console.log('PASS',engine,'desktop → reading → shelf icon and label, settings, reader, isolated gesture return');
  }
} finally {await browser.close();await server.close();}
