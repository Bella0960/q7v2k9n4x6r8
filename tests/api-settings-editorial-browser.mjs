/* Real Chromium mobile smoke against built Vite output. No real provider requests.
 *
 * V9 适配（2026-12-14）：设置页已改为 13 个 Shadow DOM 签收页，旧的 #api-panel 内联表单
 * 不再存在。本文件保留原有业务断言（移动端三视口可用、密钥默认掩码、配置可保存、
 * 令牌步进可调、无横向溢出、零页面错误），断言锚点改为 V9 正式界面（02 屏 shadow 层）。
 */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const port = Number(process.env.API_UI_QA_PORT || 34925);
const base = process.env.BASE_URL || 'http://127.0.0.1:' + port + '/';
const root = new URL(base);
if (root.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(root.hostname))
  throw Error('Only a local Vite preview is allowed');
let server = null, browser = null;
try {
  if (!process.env.BASE_URL) {
    server = spawn(process.execPath, [
      fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url)),
      'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'
    ], { stdio: 'ignore' });
    let ready = false;
    for (let i = 0; i < 90; i++) {
      if (server.exitCode !== null) throw Error('Vite preview exited');
      try {
        const response = await fetch(new URL('settings/settings.html', base), { signal: AbortSignal.timeout(650) });
        if (response.ok) { ready = true; break; }
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 160));
    }
    assert.ok(ready, 'Vite preview must be running');
  }
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--no-proxy-server'] });
  for (const width of [375, 390, 430]) {
    const context = await browser.newContext({
      viewport: { width, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block'
    });
    await context.route('**/*', route =>
      route.request().url().startsWith(root.origin + '/') ? route.continue() : route.abort());
    await context.addInitScript(() => {
      const profile = {
        id: 'api-ui-qa', name: '测试配置', provider: 'openai', baseUrl: 'https://api.openai.com/v1',
        apiKey: 'synthetic-test-only', model: 'mock-model', temperature: 0.7, topP: 1, memoryCount: 20
      };
      localStorage.clear();
      localStorage.setItem('api_profiles_v1', JSON.stringify([profile]));
      localStorage.setItem('api_active_profile', profile.id);
      localStorage.setItem('api_settings', JSON.stringify(profile));
    });
    const page = await context.newPage(), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
      await page.goto(new URL('settings/settings.html', base).href, { waitUntil: 'domcontentloaded' });
      // Condition waits, not fixed sleeps: under load page scripts and
      // the V9 shadow mount can outlast 400ms/1200ms. Assertions below
      // are unchanged.
      await page.waitForFunction(() =>
        typeof enterPage === 'function' &&
        Boolean(document.querySelector('.lp-item[data-idx="1"]')),
        null, { timeout: 15000 });
      // 进入 V9 正式界面 02 屏（AI 与连接）
      await page.evaluate(() => {
        const item = document.querySelector('.lp-item[data-idx="1"]');
        if (typeof enterPage === 'function' && item) enterPage(1, item);
      });
      await page.waitForFunction(() => {
        const host = document.querySelector('.v9-shadow-host[data-v9-page="02"]');
        if (!host || !host.shadowRoot) return false;
        const find = root => {
          const el = root.querySelector && root.querySelector('#baseUrl');
          if (el) return el;
          for (const node of root.querySelectorAll ? root.querySelectorAll('*') : []) {
            if (node.shadowRoot) { const hit = find(node.shadowRoot); if (hit) return hit; }
          }
          return null;
        };
        const field = find(document);
        return Boolean(field && field.value);
      }, null, { timeout: 15000 });
      await page.locator('.v9-shadow-host[data-v9-page="02"]').waitFor({ state: 'attached' });
      assert.equal(await page.evaluate(() => {
        const host = document.querySelector('.v9-shadow-host[data-v9-page="02"]');
        return Boolean(host && host.shadowRoot);
      }), true, 'V9 02 屏必须挂载 shadow root');

      // 回填：真实配置进得去
      assert.equal(await page.locator('#baseUrl').inputValue(), 'https://api.openai.com/v1');
      assert.equal(await page.locator('#modelName').inputValue(), 'mock-model');
      // 密钥默认掩码（业务断言保留）
      assert.equal(await page.locator('#apiSecret').getAttribute('type'), 'password');

      // 令牌步进可调（业务断言保留：maxTokens 可被用户调整）
      const before = await page.locator('#tokenValue').textContent();
      await page.locator('#tokenUp').click();
      const after = await page.locator('#tokenValue').textContent();
      assert.notEqual(before, after, 'token stepper must change maxTokens');

      // 保存 → 真实键
      await page.locator('#saveConfig').click();
      await page.waitForTimeout(500);
      const saved = await page.evaluate(() => ({
        settings: JSON.parse(localStorage.getItem('api_settings') || 'null'),
        toast: (() => {
          const host = document.querySelector('.v9-shadow-host[data-v9-page="02"]');
          return host && host.shadowRoot ? host.shadowRoot.getElementById('toast').textContent : '';
        })()
      }));
      assert.equal(saved.settings.apiKey, 'synthetic-test-only', 'api key must persist to api_settings');
      assert.equal(saved.settings.baseUrl, 'https://api.openai.com/v1');
      assert.match(saved.toast, /CONFIG SAVED/, 'save must confirm success');

      // 无横向溢出（业务断言保留）
      const overflow = await page.evaluate(() => {
        const host = document.querySelector('.v9-shadow-host[data-v9-page="02"]');
        return {
          page: document.documentElement.scrollWidth > window.innerWidth + 1,
          shadow: host ? host.scrollWidth > host.clientWidth + 1 : false
        };
      });
      assert.equal(overflow.page, false, 'no horizontal overflow at ' + width);
      assert.equal(overflow.shadow, false, 'shadow page must not overflow at ' + width);
      assert.deepEqual(errors, []);
      console.log('API_EDITORIAL_V9_CHROMIUM_VIEWPORT_PASS:' + width);
    } finally {
      await page.close();
      await context.close();
    }
  }
} finally {
  if (browser) await browser.close();
  if (server) server.kill('SIGTERM');
}
