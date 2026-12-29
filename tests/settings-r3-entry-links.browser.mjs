import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const server = await startPwaBuiltServer();
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => route.request().url().startsWith(server.origin + '/') ? route.continue() : route.abort());

  async function direct(path, panel) {
    await page.goto(server.origin + '/settings/settings.html' + path);
    await page.waitForFunction(id => {
      if (id) return document.getElementById(id)?.classList.contains('active');
      return document.querySelector('#deck.active');
    }, panel || '');
    console.log('PASS direct', path);
  }
  await direct('?page=09&sub=chat-beauty', 'sub-chat-beauty');
  await direct('?page=02&sub=role-images', 'sub-role-images');
  await direct('?page=10&sub=call-audio', 'sub-call-audio');
  await direct('#api', '');
  assert.equal(await page.locator('.screen[data-integrated-page="02"]').evaluate(el => el.inert), false);

  await page.goto(server.origin + '/index.html');
  const beautyTile = page.locator('[data-href="theme-studio/workbench.html"]');
  assert.equal(await beautyTile.count(), 1, 'desktop has one beauty workbench entry');
  await beautyTile.click();
  await page.waitForURL('**/theme-studio/workbench.html');
  assert.equal(await page.locator('h1').innerText(),'美化工作台');
  await page.locator('[data-area="chat"]').tap();
  await page.locator('[data-workbench-panel="bubble"]').tap();
  await page.waitForURL('**/theme-studio/theme-studio.html?**');
  await page.getByText('高级气泡参数',{exact:true}).tap();
  await page.waitForURL('**/beauty/beauty.html?**');
  await page.waitForFunction(() => !!document.getElementById('btnRight'));
  console.log('PASS desktop-beauty-entry');

  await page.locator('.back-btn').click();
  await page.waitForURL("**/theme-studio/workbench.html");
  await page.locator(".nav a").first().tap();
  await page.locator("#workbenchCover").waitFor();
  await page.locator(".nav a").first().tap();
  await page.waitForURL(/\/index\.html$/);
  console.log('PASS beauty-back-to-desktop');

  await page.goto(server.origin + '/beauty/beauty.html');
  await page.locator('.back-btn').click();
  await page.waitForURL(/\/index\.html$/);
  console.log('PASS beauty-direct-back-to-desktop');

  await page.goto(server.origin + '/theme-store/theme-store.html');
  await page.locator('#categoryNav [data-category="categories"]').tap();
  await page.locator('[data-sf="category"][data-id="appearance"]').tap();
  await page.waitForFunction(() => document.querySelector('[data-v9-page="05"]')?.shadowRoot?.querySelector('.subpage.active'));
  await page.goBack();
  await page.waitForFunction(() => location.pathname.endsWith('/theme-store/theme-store.html'));
  console.log('PASS theme-store-entry-and-browser-back');

  await page.goto(server.origin + '/settings/backup-center.html');
  await page.locator('.menu-row[onclick*="sub=icon-manager"]').click();
  await page.waitForFunction(() => {
    const host = document.querySelector('[data-v9-page="05"]');
    return host?.shadowRoot?.querySelector('.subpage.active') || host?.shadowRoot?.querySelector('#iconsPage.active');
  });
  assert.match(page.url(), /settings\/settings\.html\?page=05&sub=icon-manager/);
  console.log('PASS legacy-backup-center-to-r3-icons');

  await page.goto(server.origin + '/settings/settings.html?page=05&sub=font-manager');
  await page.waitForFunction(() => document.querySelector('[data-v9-page="05"]')?.shadowRoot?.querySelector('.subpage.active'));
  console.log('PASS direct-r3-font-editor');

  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
