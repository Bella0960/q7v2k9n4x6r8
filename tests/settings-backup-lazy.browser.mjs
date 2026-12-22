// A deliberately stalled archive download must not block the unrelated Settings
// directory, and an attempted backup while stalled must not run demo logic.
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

const android=process.env.ENGINE==='android';
const browser=await(android
  ? chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']})
  : webkit.launch());
const server=await startPwaBuiltServer();
const context=await browser.newContext({...devices[android?'Pixel 7':'iPhone 13'],serviceWorkers:'block'});
let unblock,requested=false;
const pending=new Promise(resolve=>{unblock=resolve;});
try {
  await context.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==server.origin||url.pathname.startsWith('/api/'))return route.abort();
    if(url.pathname.endsWith('/settings/js/backup.js')){requested=true;await pending;}
    return route.continue();
  });
  const page=await context.newPage();page.setDefaultTimeout(30000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const tap=async idx=>{
    await page.locator('.lp-item[data-idx="'+idx+'"]').tap();
    await page.waitForFunction(i=>currentIdx===i&&!isAnimating&&window.__V9_MOUNT__?.mounted.includes(PAGE_LABELS[i]),idx);
  };
  await page.goto(server.origin+'/settings/settings.html',{waitUntil:'commit'});
  await tap(0);
  assert.ok(requested);
  assert.equal(await page.evaluate(()=>!!window.MAOMAOBackupEngine),false);
  await page.locator('#deckUi > #backBtn').tap();
  await page.waitForFunction(()=>!opened&&!isAnimating);
  await tap(11);
  const host=page.locator('[data-v9-page="12"]');
  await host.locator('#exportFullBtn').tap();
  assert.match(await host.locator('#toast').innerText(),/备份组件未就绪/);
  assert.equal(await host.locator('#exportOverlay').getAttribute('aria-hidden'),'true');
  assert.equal(await page.evaluate(()=>!!window.MAOMAOBackupEngine),false);

  unblock();
  await page.waitForFunction(()=>!!window.MAOMAOBackupEngine);
  // Verify the same existing controls re-use the engine after the download.
  await page.evaluate(()=>{window.__archiveCalls=[];window.MAOMAOBackupEngine.exportAll=()=>window.__archiveCalls.push('all')});
  await host.locator('#exportFullBtn').tap();
  assert.deepEqual(await page.evaluate(()=>window.__archiveCalls),['all']);
  assert.equal(await host.locator('#exportOverlay').getAttribute('aria-hidden'),'true');
  assert.deepEqual(errors,[]);
  console.log('PASS delayed backup: 01 opens, 12 refuses fake export and then invokes real engine entry');
} finally {
  unblock();await browser.close();await server.close();
}
