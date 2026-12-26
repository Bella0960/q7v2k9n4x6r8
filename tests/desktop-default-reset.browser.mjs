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
  const point = await page.evaluate(()=>{
    for(let y=60;y<innerHeight-60;y+=8) for (const x of [4,innerWidth-5]) {
      const el=document.elementFromPoint(x,y);
      if(el?.closest('#homeScreen')&&!el.closest('[data-drag],.dot,#dockBar,.edit-mode-indicator')) return {x,y};
    }
  });
  assert.ok(point,'fixture requires a blank space on the desktop');
releaseGlass();
await page.mouse.move(point.x,point.y);await page.mouse.down();await page.waitForTimeout(950);await page.mouse.up();
const btn=page.locator('[data-home-action=reset]');
const read=()=>page.evaluate(()=>localStorage.getItem('ds_layout_v14'));
const before=await read();await btn.tap();assert.equal(await read(),before);
await Promise.all([page.waitForEvent('domcontentloaded'),btn.tap()]);
assert.equal(JSON.parse(await read()).pages[0][0],'clock-lg');console.log('reset passed');
}finally{await browser.close();await server.close();}
