import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const BACK_SELECTORS = [
  '.maomao-global-home-indicator-hit-target:visible',
  '[aria-label="点击返回桌面"]:visible',
  '#backHome:visible',
  '#homeBack:visible',
  '#goHome:visible',
  '.js-to-desktop:visible',
  'a.back-link[href*="index.html"]:visible',
  'a.back[href*="index.html"]:visible',
  '.fp-back:visible',
  '#backLink:visible',
  '.r21-desktop-return:visible'
];

const server = await startPwaBuiltServer();
const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  serviceWorkers: 'block'
});
const desktop = await context.newPage();
const failures = [];

try {
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === server.origin) route.continue();
    else route.abort();
  });

  await desktop.goto(`${server.origin}/index.html`);
  await desktop.waitForSelector('[data-href]');
  await desktop.evaluate(() => {
    localStorage.ai_custom_characters = JSON.stringify([{ id: 'qa-desktop', name: 'QA角色' }]);
  });

  const apps = await desktop.$$eval('[data-href]', elements => [...new Map(
    elements
      .filter(element => !element.hidden && element.dataset.href)
      .map(element => [element.dataset.href, {
        href: element.dataset.href,
        page: element.closest('.home-page')?.dataset.page ?? null
      }])
  ).values()]);

  assert.ok(apps.length >= 30, `桌面应用数量异常：${apps.length}`);

  for (const app of apps) {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));

    try {
      const response = await page.goto(new URL(app.href, server.origin).href, {
        waitUntil: 'domcontentloaded',
        timeout: 12000
      });
      await page.waitForTimeout(650);

      assert.ok(response && response.status() < 400, `${app.href} HTTP ${response?.status()}`);
      const metrics = await page.evaluate(() => ({
        text: document.body?.innerText?.trim().length || 0,
        elements: document.querySelectorAll('*').length,
        overflow: Math.max(
          document.documentElement.scrollWidth - innerWidth,
          document.body.scrollWidth - innerWidth
        )
      }));
      assert.ok(metrics.overflow <= 1, `${app.href} 390px 横向溢出 ${metrics.overflow}px`);
      assert.ok(metrics.text >= 5 || metrics.elements >= 25, `${app.href} 疑似空白页`);
      assert.deepEqual(errors, [], `${app.href} 存在未捕获异常`);

      await page.setViewportSize({ width: 768, height: 1024 });
      await page.waitForTimeout(160);
      const tabletOverflow = await page.evaluate(() => Math.max(
        document.documentElement.scrollWidth - innerWidth,
        document.body.scrollWidth - innerWidth
      ));
      assert.ok(tabletOverflow <= 1, `${app.href} 768px 横向溢出 ${tabletOverflow}px`);
    } catch (error) {
      failures.push({ stage: 'load', href: app.href, message: error.message.split('\n')[0] });
    } finally {
      await page.close();
    }
  }

  for (const app of apps) {
    try {
      await desktop.goto(`${server.origin}/index.html`);
      const tile = desktop.locator(`[data-href="${app.href.replace(/"/g, '\\"')}"]`).first();
      const pageIndex = await tile.evaluate(element => element.closest('.home-page')?.dataset.page ?? null);
      if (pageIndex !== null) {
        const dot = desktop.locator('.page-dots .dot').nth(Number(pageIndex));
        if (await dot.count()) await dot.click({ timeout: 1500 }).catch(() => {});
        await desktop.waitForTimeout(120);
      }

      await tile.tap({ timeout: 3500 });
      await desktop.waitForTimeout(650);

      let usedInPageControl = false;
      for (const selector of BACK_SELECTORS) {
        const control = desktop.locator(selector).first();
        if (await control.count().catch(() => 0) && await control.isVisible().catch(() => false)) {
          try {
            await control.click({ timeout: 1000 });
            usedInPageControl = true;
            break;
          } catch {
            // 透明视觉条或临时遮罩不可点击时，继续尝试系统历史返回。
          }
        }
      }

      if (!usedInPageControl) await desktop.goBack({ timeout: 2500 }).catch(() => {});
      await desktop.waitForTimeout(650);

      let path = new URL(desktop.url()).pathname;
      if (path !== '/index.html' && path !== '/') {
        await desktop.goBack({ timeout: 2000 }).catch(() => {});
        await desktop.waitForTimeout(450);
        path = new URL(desktop.url()).pathname;
      }

      assert.ok(path === '/index.html' || path === '/', `${app.href} 未返回桌面：${path}`);
    } catch (error) {
      failures.push({ stage: 'return', href: app.href, message: error.message.split('\n')[0] });
    }
  }

  assert.deepEqual(failures, []);
  console.log(`PASS desktop all ${apps.length} entries load, fit 390/768 and return home`);
} finally {
  await browser.close();
  await server.close();
}
