import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

const apple=process.env.ENGINE==='webkit';
const browser=await (apple?webkit:chromium).launch({
  executablePath:apple?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH,
  proxy:{server:'http://127.0.0.1:1',bypass:'localhost,127.0.0.1'}
});
const server=await startPwaBuiltServer();
try {
  const page=await browser.newPage({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},deviceScaleFactor:1,serviceWorkers:'block'});
  page.setDefaultTimeout(10000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(server.origin+'/index.html');
  const tile=page.locator('[data-drag="app_settings"]');
  const target=await tile.evaluate(e=>e.closest('.home-page')?.dataset.page);
  if(target!=null && await page.locator('.dot.active').getAttribute('data-page')!==target)
    await page.locator('.page-dots [data-page="'+target+'"]').tap();
  for(const mode of ['cold','warm']){
    await tile.tap();
    const entry=page.locator('.lp-item[data-idx="4"]');
    await entry.waitFor();
    const panels=await page.locator('.subpage[id^="sub-"][inert]:not(.active)').evaluateAll(nodes=>nodes.map(el=>getComputedStyle(el).contentVisibility));
    assert.ok(panels.length>0 && panels.every(value=>value==='hidden'));
    await entry.tap();
    const appearance=page.locator('[data-v9-page="05"]');
    await appearance.locator('[data-open="fontsPage"]').tap();
    const editor=appearance.locator('#fontsPage.active');
    const size=editor.locator('#fontSize');
    await size.waitFor();
    const saved=await size.inputValue();
    await size.fill(saved==='24'?'12':'24');
    await editor.locator('[data-close]').tap();
    await appearance.locator('[data-open="fontsPage"]').tap();
    assert.equal(await size.inputValue(),saved);
    await editor.locator('[data-close]').tap();
    await page.locator('#backBtn').tap();
    await page.locator('.lp-title').tap();
    await tile.waitFor();
    assert.deepEqual(errors,[]);
    console.log(browser.browserType().name(),mode,panels.length,'inactive panels, live editor and return OK');
  }
} finally {await browser.close();await server.close()}
