import assert from 'node:assert/strict';
import { chromium, devices, webkit } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const apple = process.env.ENGINE === 'webkit';
const browser = apple ? await webkit.launch() : await chromium.launch({
  executablePath:process.env.CHROMIUM_PATH || undefined, args:['--no-sandbox']
});
const server = await startPwaBuiltServer({root:process.env.DIST || 'dist'});
const context = await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
let releaseGlass;
let holdGlass;
let failGlass = false;
const failureMode = process.env.GLASS_FAILURE || 'timeout';
function holdNextStyles() { holdGlass = new Promise(resolve=>{releaseGlass=resolve;}); }
holdNextStyles();
let heldRequests = 0;
try {
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== server.origin) return route.abort();
    if (url.pathname === '/api/accounts/me') return route.fulfill({
      json:{ok:true,account:{id:'MAO-SPEEDQA00001',username:'合成测试',role:'user',status:'active'}}
    });
    if (url.pathname.endsWith('/liquid-glass-theme.css')) {
      heldRequests++;
      await holdGlass;
      return (failGlass ? route.abort() : route.continue()).catch(()=>{});
    }
    return route.continue();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(13000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const glass = page.locator('#maomao-liquid-glass-theme');
  const desktop = '**/index.html';
  const forum = '**/forum/forum.html';
  const matchingGlassBefore = () => glass.evaluate(link=>link.media==='all');
  await page.goto(server.origin+'/index.html',{waitUntil:'domcontentloaded'});
  assert.equal(await page.locator('html').getAttribute('data-theme'),'classic');
  assert.ok(heldRequests>0,'the same editor stylesheet should still be requested');
  assert.equal(await matchingGlassBefore(),false,'optional Classic CSS must not hold the desktop parser');
  await page.locator('[data-drag=app_forum]').tap();
  await page.waitForURL(forum);
  await page.getByRole('navigation',{name:'论坛导航'}).waitFor();
  assert.equal(await glass.count(),0,'Classic forum must not fetch the unrelated icon editor CSS');
  await page.locator('#backButton').tap();
  await page.waitForURL(desktop,{waitUntil:'domcontentloaded'});
  assert.equal(await matchingGlassBefore(),false,'return interaction does not wait for the held CSS');

  // Trigger the actual blank desktop long press, and re-enter original
  // Customize after the original stylesheet arrives. No unstyled panel flash.
  const point = await page.evaluate(()=>{
    for(let y=60;y<innerHeight-60;y+=8) for (const x of [4,innerWidth-5]) {
      const el=document.elementFromPoint(x,y);
      if(el?.closest('#homeScreen')&&!el.closest('[data-drag],.dot,#dockBar,.edit-mode-indicator')) return {x,y};
    }
  });
  assert.ok(point,'fixture requires a blank space on the desktop');
  async function longPressBlank() {
    await page.mouse.move(point.x,point.y);
    await page.mouse.down();
    await page.waitForFunction(()=>document.body.classList.contains('home-editing') || document.querySelector('#toast.show')?.textContent==='正在加载自定义样式…');
    await page.mouse.up();
  }
  await longPressBlank();
  assert.equal(await page.locator('#homeActionMenu').count(),0,'held styles cannot open the menu unstyled');
  if (failureMode === 'hidden') {
    await page.evaluate(()=>Object.defineProperty(document,'hidden',{configurable:true,get:()=>true}));
    releaseGlass();
    await page.waitForFunction(()=>document.getElementById('maomao-liquid-glass-theme')?.media==='all');
    assert.equal(await page.locator('#homeActionMenu').count(),0,'no stale menu should open while hidden');
    await page.evaluate(()=>delete document.hidden);
    assert.equal(await page.locator('body').evaluate(el=>el.classList.contains('home-editing')),false);
    await longPressBlank();
  } else {
    if (failureMode === 'error') {
      failGlass = true;
      releaseGlass();
    }
    await page.locator('#toast.show', {hasText:'自定义样式暂未加载，请再试一次'}).waitFor({timeout:4500});
    await glass.waitFor({state:'detached'});
    assert.equal(await page.locator('#homeActionMenu').count(),0,'timeout/error cannot open an unstyled menu');
    // Stop waiting even if the network never completes. The next explicit
    // action retries the original authorized bundle instead of reviving an old menu.
    failGlass = false;
    releaseGlass();
    holdNextStyles();
    assert.equal(await page.locator('body').evaluate(el=>el.classList.contains('home-editing')),false);
    await longPressBlank();
    releaseGlass();
  }
  await page.locator('#homeActionMenu.open').waitFor();
  assert.equal(await matchingGlassBefore(),true);
  assert.equal(await page.locator('#homeActionMenu').evaluate(el=>getComputedStyle(el).position),'fixed');
  await page.locator('#homeActionCustomize').tap();
  await page.locator('#liquidGlassControls.open').waitFor();
  assert.equal(await page.locator('html').getAttribute('data-theme'),'classic');
  await page.locator('#liquidGlassControls .lg-style-grid [data-lg-style="clear"]').tap();
  assert.equal(await page.locator('html').getAttribute('data-theme'),'liquid-glass');
  assert.equal(await matchingGlassBefore(),true);
  await page.keyboard.press('Escape');
  await page.locator('#liquidGlassControls.open').waitFor({state:'detached'});
  await page.reload({waitUntil:'domcontentloaded'});
  assert.equal(await page.locator('html').getAttribute('data-theme'),'liquid-glass');
  assert.equal(await matchingGlassBefore(),true,'saved Glass still starts with its real stylesheet on the first paint');
  // Model a restored source document whose navigation lock was still set.
  // The page must play the original pop transition and accept the next click.
  assert.deepEqual(await page.evaluate(() => {
    const proxy=document.createElement('button');
    proxy.setAttribute('onclick',"if (false) location.href='index.html'");
    document.body.appendChild(proxy);
    proxy.click();
    const hadLock=document.documentElement.classList.contains('nf-hide');
    window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
    const released=!document.documentElement.classList.contains('nf-hide');
    const probe=new MouseEvent('click',{bubbles:true,cancelable:true,button:0});
    document.body.dispatchEvent(probe);
    proxy.remove();
    return [hadLock,released,!probe.defaultPrevented];
  }),[true,true,true]);
  assert.deepEqual(errors,[]);
  console.log('PASS mobile route priorities and unchanged Glass controls',apple?'WebKit':'Chromium',failureMode);
} finally {
  releaseGlass();
  await browser.close();
  await server.close();
}
