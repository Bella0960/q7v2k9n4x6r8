import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const apple = process.env.ENGINE === 'webkit';
const server = await startPwaBuiltServer();
let browser;
try {
  browser = await (apple ? webkit.launch() : chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] }));
  const ctx = await browser.newContext({ ...devices[apple ? 'iPhone 13' : 'Pixel 7'], viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await ctx.addInitScript(({ apple }) => {
    if (apple) Object.defineProperty(navigator,'standalone',{configurable:true,get(){return sessionStorage.getItem('fixture:installed-ios')==='1';}});
    window.__notices = [];
    const registration = { active: {}, async showNotification(title, options) { window.__notices.push({ title, options }); }, async getNotifications({ tag }) { return window.__notices.filter(x=>x.options.tag===tag); } };
    Object.defineProperty(navigator, 'serviceWorker', { value: { ready: Promise.resolve(registration), register: async()=>registration, getRegistration: async()=>registration, addEventListener(){} }, configurable:true });
    Object.defineProperty(window, 'Notification', { value: { permission: 'granted', requestPermission: async()=> 'granted' }, configurable: true });
  }, {apple});
  const remote = [];
  await ctx.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.origin !== server.origin) return route.abort();
    if (u.pathname === '/api/push/test') remote.push(u.pathname);
    return route.continue();
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(server.origin + '/settings/settings.html?page=04');
  const root = page.locator('.v9-shadow-host[data-v9-page="04"]');
  const button = root.locator('#testNotify');
  await button.waitFor({state:'visible'});
  if (apple) {
    // A normal iOS browser tab cannot register notifications. Reopen the
    // page with the installed Home Screen context explicitly simulated.
    await button.tap();
    await page.waitForFunction(()=>document.querySelector('[data-v9-page="04"]').shadowRoot.getElementById('notifyHint').textContent==='LOCAL CHECK FAILED');
    assert.equal(await page.evaluate(()=>window.__notices.length),0);
    assert.deepEqual(remote,[]);
    await page.evaluate(()=>sessionStorage.setItem('fixture:installed-ios','1'));
    await page.reload();
    await button.waitFor({state:'visible'});
  }
  await button.tap();
  await page.waitForFunction(()=>window.__notices.length===1);
  await page.waitForFunction(()=>!document.querySelector('[data-v9-page="04"]').shadowRoot.getElementById('testNotify').hasAttribute('aria-busy'));
  const notice = await page.evaluate(()=>window.__notices[0]);
  assert.equal(notice.options.data.kind,'test');
  assert.equal(notice.title,'MAO · 本机通知自检');
  assert.deepEqual(notice.options.data,{kind:'test'});
  assert.equal(notice.options.icon,'/assets/mao-launcher-cat-192.png');
  assert.doesNotMatch(notice.title + '\n' + notice.options.body,/https?:\/\/|preview\.|mao520\.com/i);
  assert.deepEqual(remote,[]);
  assert.equal(await root.locator('#notifyHint').textContent(),'LOCAL REGISTERED · CHECK DEVICE');
  await page.goto(server.origin + '/settings/cloud-push.html');
  await page.locator('.back-btn').tap();
  await page.waitForURL('**/settings/settings.html?page=04');
  await button.waitFor({state:'visible'});
  console.log(apple?'WebKit':'Chromium','actual settings 04 deep link, local gesture with simulated OS registration, no remote send, old page back PASS');
  await ctx.close();
} finally { await browser?.close(); await server.close(); }
