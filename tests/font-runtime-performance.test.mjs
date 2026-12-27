import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const loader = read('shared/js/font-loader.js');
const settings = read('settings/font-settings.html');
const serviceWorker = read('sw.js');

test('custom font files are warmed into a dedicated persistent cache', () => {
  assert.match(loader, /FONT_CACHE_NAME = 'maomao-font-assets-v1'/);
  assert.match(loader, /function cacheFontBlob\(id, blob, format\)/);
  assert.match(loader, /cache\.put\(url, response\)/);
  assert.match(loader, /FONT_CACHE_FORMAT_PREFIX \+ id/);
  assert.match(loader, /var fontAssetPath = '\.\.\/\.\.\/__maomao_fonts\//);
  assert.match(loader, /fontAssetBaseUrl = new URL\(fontAssetPath,/);
  assert.match(loader, /fontAssetPath \+= encodeURIComponent\(maoScope.accountId\)/,
    'ordinary account fonts must use an account-specific URL');
});

test('cached font presets bypass repeated IndexedDB Blob reads on controlled app pages', () => {
  const cachedFastPath = loader.indexOf('if (cachedFormat && hasFontServiceWorker())');
  const indexedDbFallback = loader.indexOf("indexedDB.open('maomao-font-presets', 1)");
  assert.ok(cachedFastPath >= 0, 'cached-font fast path must exist');
  assert.ok(indexedDbFallback > cachedFastPath, 'IndexedDB must remain a fallback after the cache fast path');
  assert.match(loader, /applyUrl\(cachedUrl, cachedFormat\)/);
});

test('font fetching and decoding starts during document parsing', () => {
  assert.match(loader, /rel = 'preload'/);
  assert.match(loader, /document\.fonts\.load\('14px "MAOMAOUserFont"'/);
  assert.match(loader, /font-display:block/);
  assert.match(loader, /window\.setTimeout\(abandonInitialFontPaint, INITIAL_FONT_DEADLINE\)/);
  assert.match(loader, /var INITIAL_FONT_DEADLINE = 1500/);
  assert.match(loader, /-webkit-text-fill-color:transparent!important/);
  assert.doesNotMatch(loader, /data-mao-font-pending\] body\{visibility:hidden/);
  assert.match(loader, /skipWarmWrite/);
  assert.match(loader, /applySavedSize\(\)/);
});

test('font settings waits for the cache warm-up before reporting success', () => {
  assert.match(settings, /return Promise\.resolve\(activatePreset\(record\)\)\.then\(function \(cacheReady\)/);
  assert.match(settings, /跨应用字体缓存已准备好/);
  assert.match(settings, /removeCached\(id\)/);
});

test('service worker serves cached font assets from a same-origin route', () => {
  assert.match(serviceWorker, /const FONT_ASSET_CACHE = 'maomao-font-assets-v1'/);
  assert.match(serviceWorker, /new URL\('__maomao_fonts\/', self\.registration\.scope\)/);
  assert.match(serviceWorker, /cache\.match\(req\)/);
  assert.match(serviceWorker, /return await cache\.match\(req\) \|\| new Response\('', \{/);
  assert.match(serviceWorker, /fetch\('\/api\/accounts\/me'/,
    'cached font reads must verify the current logged-in account first');
  assert.match(serviceWorker, /requestedAccountId !== account\.id/,
    'fonts must not leak between accounts');
});

test('font asset cache survives app-shell version upgrades', () => {
  assert.ok(Number(serviceWorker.match(/^const CACHE_NAME = 'phone-app-pwa-v(\d+)'/m)?.[1] || 0) >= 241, 'PWA must retain the network-first account cache baseline');
  assert.match(serviceWorker, /keys\.filter\(key => key !== CACHE_NAME &&\s*\(key\.startsWith\('phone-app-'\) \|\| key\.startsWith\('maomao-app-shell-'\)\)/);
  assert.match(serviceWorker, /\.map\(key => caches\.delete\(key\)\)/);
  assert.doesNotMatch(serviceWorker, /key\.startsWith\('maomao-font-assets/);
});
