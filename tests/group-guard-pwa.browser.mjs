/**
 * B07-03/B07-04 群写入守卫 PWA 缓存一致性真实浏览器回归。
 *
 * 使用真实 Service Worker、真实 CacheStorage 与真实 group-play.html：
 *   1. 预置旧版 phone-app-pwa-v311 缓存，注册升级后的 sw.js；
 *   2. 断言旧缓存被清理、v312 预缓存包含 group-write-guard.js；
 *   3. 打开真实群页面，证明守卫脚本实际加载并暴露 MAOGroupWriteGuard；
 *   4. 页面引用 URL 必须与 SW 预缓存 URL 完全一致。
 *
 * 说明：SW 对普通 JS/CSS 采用「仅网络」策略（防旧脚本覆盖新版本），
 * 因此离线加载 JS 不是本任务的验收方式，未在离线环境验证。
 *
 * 运行：node tests/group-guard-pwa.browser.mjs
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const GUARD = './shared/js/phone/group-write-guard.js?v=20261202guard1';
const GOVERNANCE = './shared/js/group-governance.js?v=20261202guard1';
const SETTINGS_JS = './shared/js/group-settings-home.js?v=20261202guard1';
const SETTINGS_CSS = './shared/css/group-settings-home.css?v=20261202guard1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.webmanifest': 'application/manifest+json'
};

const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  if (url.pathname === '/pwa-pages.json') {
    response.writeHead(404, { 'content-type': 'text/plain' });
    response.end('not part of this test');
    return;
  }
  const relative = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
  const target = join(root, relative || 'index.html');
  if (!target.startsWith(root) || !existsSync(target) || statSync(target).isDirectory()) {
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    response.end('not found');
    return;
  }
  response.writeHead(200, {
    'content-type': MIME[extname(target).toLowerCase()] || 'application/octet-stream',
    'cache-control': 'no-store'
  });
  response.end(readFileSync(target));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;

let browser = null;
try {
  browser = await chromium.launch();
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(origin + '/chat/chat/group-play.html');

  // 预置旧安装的缓存代，模拟真实 PWA 升级前的设备状态。
  await page.evaluate(async () => {
    const old = await caches.open('phone-app-pwa-v311');
    await old.put('/legacy-marker', new Response('legacy', { headers: { 'content-type': 'text/plain' } }));
  });

  const registered = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    await navigator.serviceWorker.ready;
    return Boolean(registration.active || registration.waiting || registration.installing);
  });
  assert.equal(registered, true, 'service worker must register');
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 30000 });

  const cacheState = await page.evaluate(async ({ guard, governance, settingsJs, settingsCss }) => {
    for (let i = 0; i < 120; i++) {
      const keys = await caches.keys();
      if (keys.includes('phone-app-pwa-v312') && !keys.includes('phone-app-pwa-v311')) break;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    const names = await caches.keys();
    const cache = await caches.open('phone-app-pwa-v312');
    const requests = (await cache.keys()).map(request => new URL(request.url).pathname + new URL(request.url).search);
    const legacy = await caches.has('phone-app-pwa-v311');
    const exact = value => requests.some(url => url === value.replace(/^\./, ''));
    return {
      names,
      legacy,
      requests,
      hasGuard: exact(guard),
      hasGovernance: exact(governance),
      hasSettingsJs: exact(settingsJs),
      hasSettingsCss: exact(settingsCss)
    };
  }, { guard: GUARD, governance: GOVERNANCE, settingsJs: SETTINGS_JS, settingsCss: SETTINGS_CSS });

  assert.equal(cacheState.legacy, false, 'the previous PWA cache generation must be removed');
  assert.ok(cacheState.names.includes('phone-app-pwa-v312'), 'the upgraded cache generation must exist');
  assert.equal(cacheState.hasGuard, true, 'group-write-guard.js must be precached with the exact page URL');
  assert.equal(cacheState.hasGovernance, true, 'group-governance.js precache URL must match the page');
  assert.equal(cacheState.hasSettingsJs, true, 'group-settings-home.js precache URL must match the page');
  assert.equal(cacheState.hasSettingsCss, true, 'group-settings-home.css precache URL must match the page');
  console.log('PWA_PASS v311 removed, v312 contains guard + governance + settings assets');

  const scriptResponses = [];
  page.on('response', response => {
    if (/group-(?:write-guard|governance|settings-home)\.js/.test(response.url())) {
      scriptResponses.push({ url: response.url(), status: response.status() });
    }
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean(window.MAOGroupWriteGuard), null, { timeout: 15000 });
  const guardApi = await page.evaluate(() => ({
    present: Boolean(window.MAOGroupWriteGuard),
    runnable: typeof window.MAOGroupWriteGuard.run === 'function'
  }));
  assert.deepEqual(guardApi, { present: true, runnable: true },
    'the real group page must load and expose the write guard after the PWA upgrade');
  for (const url of [GUARD, GOVERNANCE, SETTINGS_JS]) {
    assert.ok(scriptResponses.some(item => item.url.endsWith(url.slice(1)) && item.status === 200),
      'group page must request ' + url);
  }
  console.log('PWA_PASS group page loads MAOGroupWriteGuard after the upgrade');

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean(window.MAOGroupWriteGuard), null, { timeout: 15000 });
  console.log('PWA_PASS guard still loads on the next app open');
  console.log('PWA_NOTE offline JS load NOT VERIFIED: the SW deliberately serves JS/CSS network-first');
  console.log('GROUP_GUARD_PWA_PASS');
} catch (error) {
  console.error('GROUP_GUARD_PWA_FAIL', String(error?.stack || error).slice(0, 1600));
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  await new Promise(resolve => server.close(resolve));
}
