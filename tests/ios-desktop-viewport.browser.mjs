// Check the iPhone desktop's document viewport, independent of native Safari
// chrome. DOM metrics emulate a bounded viewport; no claim about native bounce.
import assert from 'node:assert/strict';
import { webkit, chromium, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const android = process.env.ENGINE === 'android';
const browser = await (android ? chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}) : webkit.launch());
const server = await startPwaBuiltServer({root:process.env.DIST || 'dist'});
const device = devices[android ? 'Pixel 7' : 'iPhone 13'];
try {
  const context = await browser.newContext({...device, serviceWorkers:'block'});
  const fixture = {id:'MAO-TESTTESTTEST0001',username:'QA Synthetic',role:'user',status:'active'};
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== server.origin) return route.abort();
    if (url.pathname === '/api/accounts/me') return route.fulfill({json:{ok:true,account:fixture}});
    if (url.pathname.startsWith('/api/')) return route.fulfill({status:404,json:{ok:false}});
    return route.continue();
  });
  const page = await context.newPage();
  await page.goto(server.origin+'/index.html',{waitUntil:'load'});
  await page.locator('[data-drag="app_settings"]').waitFor({state:'attached'});
  await page.waitForFunction(()=>document.querySelectorAll('#homeScreen > .home-page').length >= 2);
  for (const height of [device.viewport.height, device.viewport.height-110]) {
    await page.setViewportSize({width:device.viewport.width,height});
    const result = await page.evaluate(async () => {
      const html = document.documentElement, body = document.body;
      const stage = document.querySelector('.simulator-stage'), deck = document.querySelector('#homeScreen');
      deck.scrollTo({left:0,behavior:'instant'});
      const home = deck.querySelector('.home-page');
      const dock = document.querySelector('.dock-bar');
      const box = e => [Math.round(e.getBoundingClientRect().top),Math.round(e.getBoundingClientRect().bottom)];
      const initial = {stage:box(stage),dock:box(dock)};
      window.scrollTo(0, 120);
      const after = {stage:box(stage),dock:box(dock)};
      const rootY = window.scrollY;
      const extra = document.createElement('div');
      extra.style.cssText = 'flex:0 0 1000px;min-height:1000px';
      home.append(extra);
      home.scrollTop = 120;
      const innerScrolled = home.scrollTop > 0;
      const dockY = box(dock);
      home.scrollTop = 0;
      extra.remove();
      deck.scrollTo({left:deck.clientWidth,behavior:'instant'});
      await new Promise(resolve => requestAnimationFrame(resolve));
      return { apple:html.hasAttribute('data-mao-apple-home'), position:getComputedStyle(stage).position,
        verticalOverflow:getComputedStyle(body).overflowY,
        pageOverscroll:getComputedStyle(home).overscrollBehaviorY,
        stageAnchored:JSON.stringify(initial)===JSON.stringify(after) && initial.stage[0]===0,
        dockAnchored:JSON.stringify(after.dock)===JSON.stringify(dockY), innerScrolled, rootY,
        horizontal:deck.scrollLeft>=deck.clientWidth-2 };
    });
    assert.equal(result.apple,!android,JSON.stringify(result));
    assert.equal(result.position,android?'static':'fixed',JSON.stringify(result));
    if (!android) {
      assert.equal(result.rootY,0,JSON.stringify(result));
      assert.equal(result.verticalOverflow,'hidden');
      assert.equal(result.pageOverscroll,'none');
      assert.ok(result.stageAnchored&&result.dockAnchored,JSON.stringify(result));
    }
    assert.ok(result.horizontal&&result.innerScrolled,JSON.stringify(result));
    console.log('PASS desktop viewport, horizontal pager and overflow content',height,result);
  }
  await context.close();
} finally { await browser.close(); await server.close(); }
