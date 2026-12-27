/* ARCH-004 专项验收：跨版本升级回归 T1–T6
 *
 * 所有测试均基于 sw.js 真实源码 + Node vm harness，不依赖 Playwright。
 * 验证旧部署代码在新部署生效后，不会取得错误版本资源、不会污染新缓存、
 * 不会绕过版本安全边界。APP_SHELL 预缓存、动态加载链继承、mao_rev
 * 构建契约、缓存写入 guard、服务器 409 race 保护均在此覆盖。
 *
 * 运行：node --test tests/pwa-cross-version-upgrade.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { stampPwaRelease } from '../scripts/stamp-pwa-release.mjs';

const CURRENT = 'c'.repeat(24);  // 新版本 release
const PREVIOUS = 'p'.repeat(24); // 旧版本 release
const LEGACY = 'l'.repeat(24);   // 更旧版本 release
const ORIGIN = 'https://app.invalid';
const CACHE_PREFIX = 'phone-app-pwa-v317-';

// ---------- sw.js VM harness ----------
function makeSwHarness({ buildRelease, cacheName = CACHE_PREFIX, remoteResponses = {} } = {}) {
  const calls = { matches: [], writes: [], fetches: [], writesCond: [] };
  const handlers = {};
  let currentResponse = null;
  const pendingWaitUntil = [];

  // Simulated cache that enforces release isolation
  const store = new Map();
  const cache = {
    async match(req) {
      calls.matches.push(req.url);
      const hit = store.get(req.url);
      if (!hit) return null;
      return new Response(hit.body, { headers: { 'content-type': hit.type, ...hit.headers } });
    },
    async matchAll(req) {
      return [];
    },
    async put(req, response) {
      const body = await response.text();
      const url = typeof req === 'string' ? req : req.url;
      const parsedUrl = new URL(url);
      const ext = parsedUrl.pathname.toLowerCase();
      let type = 'application/octet-stream';
      if (/\.css$/.test(ext)) type = 'text/css';
      else if (/\.m?js$/.test(ext)) type = 'application/javascript';
      else if (/\.html?$/.test(ext)) type = 'text/html';
      calls.writes.push(url);
      store.set(url, { body, type, headers: response.headers });
    },
    async delete(req) {
      const url = typeof req === 'string' ? req : req.url;
      return store.delete(url);
    },
    async keys() {
      return Array.from(store.keys());
    }
  };

  // Simulated caches object
  const cacheStores = new Map();
  cacheStores.set(cacheName + buildRelease, cache);
  // Add a stale previous cache that should NOT be polluted
  const staleCache = { ...cache, store: new Map(), writes: [], writesCond: [] };
  cacheStores.set(cacheName + PREVIOUS, staleCache);
  // Font caches should survive
  cacheStores.set('maomao-font-assets-v1', { ...cache, store: new Map(), writes: [] });

  const caches = {
    async open(name) {
      if (!cacheStores.has(name)) {
        cacheStores.set(name, { ...cache, store: new Map(), writes: [], writesCond: [] });
      }
      return cacheStores.get(name);
    },
    async keys() {
      return Array.from(cacheStores.keys());
    },
    async delete(name) {
      return cacheStores.delete(name);
    },
    async has(name) {
      return cacheStores.has(name);
    }
  };

  // Simulated fetch with version-aware responses
  const fetch = async (input, options = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    calls.fetches.push({ url, cache: options.cache });
    const parsedUrl = new URL(url);

    // Custom server response for specific paths
    if (remoteResponses[parsedUrl.pathname]) {
      const resp = remoteResponses[parsedUrl.pathname](parsedUrl, options);
      if (resp) return resp;
    }

    // Default: return version-correct bytes with x-mao-release header
    const requestedRev = parsedUrl.searchParams.get('mao_rev');
    const ext = parsedUrl.pathname.toLowerCase();
    const isJs = /\.m?js$/.test(ext);
    const isCss = /\.css$/.test(ext);

    if (requestedRev && (isJs || isCss)) {
      // Server returns 409 if requested release != served release
      const servedRev = buildRelease;
      if (requestedRev !== servedRev) {
        return new Response('', {
          status: 409,
          headers: { 'Cache-Control': 'no-store' }
        });
      }
      const body = isJs
        ? `// released ${requestedRev}\nwindow.__mao_release = "${requestedRev}";`
        : `/* released ${requestedRev} */ body { background: #fff; }`;
      const type = isJs ? 'text/javascript' : 'text/css';
      return new Response(body, {
        headers: {
          'content-type': type + '; charset=utf-8',
          'x-mao-release': requestedRev,
          'Cache-Control': 'public, max-age=31536000, immutable'
        }
      });
    }

    // Non-stamped JS/CSS or other resources: just serve normally
    if (parsedUrl.pathname === '/pwa-release.json') {
      return Response.json({ release: buildRelease, schema: 1 });
    }

    // Default HTML response for nav
    if (/\.html$/.test(ext) || parsedUrl.pathname === '/') {
      return new Response('<!doctype html><html></html>', {
        headers: { 'content-type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }
      });
    }

    return new Response('default', {
      headers: { 'content-type': isJs ? 'text/javascript' : isCss ? 'text/css' : 'application/octet-stream' }
    });
  };

  const self = {
    location: new URL(ORIGIN),
    registration: { scope: ORIGIN + '/' },
    addEventListener(name, fn) { handlers[name] = fn; },
    clients: { claim: async () => {} }
  };

  const source = fs.readFileSync('sw.js', 'utf8')
    .replace(/const CACHE_NAME = 'phone-app-pwa-v\d+';/, `const CACHE_NAME = '${cacheName}${buildRelease}';`)
    .replace("const BUILD_RELEASE = '__MAOMAO_BUILD_RELEASE__';", `const BUILD_RELEASE = '${buildRelease}';`)
    .replace('const BUILD_CORE_ASSETS = [];', 'const BUILD_CORE_ASSETS = [];');

  vm.runInNewContext(source, {
    self, caches, fetch, URL, Request, Response, Headers, Map, Date,
    AbortController, setTimeout, clearTimeout, console
  });

  async function request(path, extraInit = {}) {
    let result;
    const waitPromises = [];
    handlers.fetch({
      request: new Request(ORIGIN + path, extraInit),
      respondWith(p) { result = Promise.resolve(p); },
      waitUntil(p) { waitPromises.push(Promise.resolve(p)); }
    });
    const response = await result;
    await Promise.all(waitPromises);
    return response;
  }

  async function activate() {
    let waitPromise;
    handlers.activate({ waitUntil(p) { waitPromise = Promise.resolve(p); } });
    if (waitPromise) await waitPromise;
  }

  async function install() {
    let waitPromise;
    handlers.install({ waitUntil(p) { waitPromise = Promise.resolve(p); } });
    if (waitPromise) await waitPromise;
  }

  return { calls, request, activate, install, self, caches };
}

// ---------- T1: SW Activation & Cache Isolation ----------
test('T1a: activation deletes stale app-shell caches but preserves font and account scopes', async () => {
  const h = makeSwHarness({ buildRelease: CURRENT });
  // Simulate existing stale caches
  await h.caches.open('phone-app-pwa-v317-' + PREVIOUS);
  await h.caches.open('phone-app-pwa-v312-' + LEGACY);
  await h.caches.open('maomao-font-assets-v1');
  await h.caches.open('__mao_account_v1__MAO-AAAAAA__maomao-font-assets-v1');
  await h.activate();
  const keys = await h.caches.keys();
  assert.ok(!keys.includes('phone-app-pwa-v317-' + PREVIOUS), 'previous app-shell cache deleted');
  assert.ok(!keys.includes('phone-app-pwa-v312-' + LEGACY), 'legacy app-shell cache deleted');
  assert.ok(keys.includes('phone-app-pwa-v317-' + CURRENT), 'current app-shell cache survives');
  assert.ok(keys.includes('maomao-font-assets-v1'), 'font assets preserved');
  assert.ok(keys.includes('__mao_account_v1__MAO-AAAAAA__maomao-font-assets-v1'), 'account-scoped caches preserved');
});

test('T1b: new SW install writes only release-stamped URLs into release cache', async () => {
  const h = makeSwHarness({ buildRelease: CURRENT });
  // Warm up the cache with release-stamped JS
  const res = await h.request('/shared/js/chat-beauty.js?v=20261102v3&mao_rev=' + CURRENT);
  assert.equal(res.status, 200);
  assert.equal(h.calls.writes.length, 1, 'one cache write for stamped URL');
  assert.ok(h.calls.writes[0].includes('mao_rev=' + CURRENT), 'written URL carries current release');
});

// ---------- T2: Cross-Version URL Stamping & Rejection ----------
test('T2a: old-release stamped JS/CSS gets 409 from new SW', async () => {
  const h = makeSwHarness({ buildRelease: CURRENT });
  const res = await h.request('/shared/js/chat-beauty.js?v=20261102v3&mao_rev=' + PREVIOUS);
  assert.equal(res.status, 409, 'old mao_rev must not receive new bytes');
  assert.deepEqual(h.calls.writes, [], '409 path must not write cache');
  assert.equal(h.calls.fetches[0].cache, 'no-store');
});

test('T2b: old-release stamped JS/CSS does not pollute release cache', async () => {
  const h = makeSwHarness({ buildRelease: CURRENT });
  // First serve a correct release URL to warm cache
  await h.request('/shared/js/r91-chat-ui.js?v=037b&mao_rev=' + CURRENT);
  assert.equal(h.calls.writes.length, 1);
  // Now request with old release
  await h.request('/shared/js/r91-chat-ui.js?v=037b&mao_rev=' + PREVIOUS);
  assert.equal(h.calls.writes.length, 1, 'old-release request must NOT write additional cache');
});

// ---------- T3: Non-Stamped URL Cache Write Guard ----------
test('T3a: non-stamped JS/CSS goes fetch(no-store) and cache write only if stampedRev === BUILD_RELEASE', async () => {
  const h = makeSwHarness({ buildRelease: CURRENT });
  // Request without any mao_rev — should hit the L660+ branch (no stamped URL)
  const res = await h.request('/shared/js/unstamped-loader.js?v=legacy-version');
  assert.equal(res.status, 200);
  assert.equal(h.calls.fetches[0].cache, 'no-store');
  // No cache write because the URL doesn't carry mao_rev
  assert.deepEqual(h.calls.writes, [], 'non-stamped URL must not write release cache');
});

test('T3b: non-stamped JS/CSS must use fetch(no-store) not cache-first', async () => {
  const h = makeSwHarness({ buildRelease: CURRENT });
  // Even if the file exists in cache from a previous stamped write,
  // a non-stamped request must go fetch(no-store)
  // First: stamp-write the URL
  await h.request('/shared/js/common.js?mao_rev=' + CURRENT);
  assert.equal(h.calls.writes.length, 1);
  // Now: request the same path but WITHOUT mao_rev
  const res = await h.request('/shared/js/common.js');
  assert.equal(res.status, 200);
  assert.equal(h.calls.fetches[1].cache, 'no-store', 'non-stamped path must fetch no-store even when cache has a stamped entry');
});

// ---------- T4: APP_SHELL Stamping by Build Tool ----------
test('T4: stamp-pwa-release.mjs appends mao_rev to all APP_SHELL JS/CSS entries', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shell-stamp-'));
  try {
    fs.mkdirSync(path.join(root, 'shared/js'), { recursive: true });
    fs.mkdirSync(path.join(root, 'shared/css'), { recursive: true });
    fs.mkdirSync(path.join(root, 'chat/chat'), { recursive: true });
    fs.writeFileSync(path.join(root, 'shared/js/chat-beauty.js'), '// chat-beauty');
    fs.writeFileSync(path.join(root, 'shared/js/r91-chat-ui.js'), '// r91');
    fs.writeFileSync(path.join(root, 'shared/css/r91-chat-ui.css'), '/* r91 css */');
    fs.writeFileSync(path.join(root, 'sw.js'), fs.readFileSync('sw.js', 'utf8'));
    fs.writeFileSync(path.join(root, 'index.html'), '<html><head><script src="shared/js/chat-beauty.js?v=20261102v3"></script></head><body></html>');

    const release = stampPwaRelease(root);
    assert.ok(/^[a-f0-9]{24}$/.test(release));

    const swAfter = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
    assert.ok(swAfter.includes("BUILD_RELEASE = '" + release + "'"));
    // Cache schema may advance (v317 → v320 …); the contract is that the
    // generation name carries a vN prefix AND the deterministic release suffix.
    assert.match(swAfter, new RegExp("CACHE_NAME = 'phone-app-pwa-v\\d+-" + release + "'"));

    // All APP_SHELL entries that end with .js/.css/.mjs should carry mao_rev
    const shellMatch = swAfter.match(/const APP_SHELL = \[([\s\S]*?)\];/);
    assert.ok(shellMatch, 'APP_SHELL array must exist');
    const entries = shellMatch[1].match(/'[^']+'/g) || [];
    const jsCssEntries = entries.filter(e => /\.(?:js|mjs|css)(?:\?|['"#])/.test(e));
    assert.ok(jsCssEntries.length > 10, 'APP_SHELL should have many JS/CSS entries');

    for (const entry of jsCssEntries) {
      assert.ok(entry.includes('mao_rev=' + release),
        `APP_SHELL entry ${entry} must carry mao_rev=${release}`);
    }

    // HTML script src should also be stamped
    const htmlAfter = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    assert.ok(htmlAfter.includes('mao_rev=' + release));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ---------- T5: Dynamic Loader Inheritance Chain ----------
test('T5a: chat-beauty.js explicitly propagates mao_rev to dynamic URL', () => {
  const source = fs.readFileSync('shared/js/chat-beauty.js', 'utf8');
  assert.match(source, /parentRev = parsed\.searchParams\.get\('mao_rev'\)/,
    'chat-beauty must read mao_rev from its own script URL');
  assert.match(source, /u\.searchParams\.set\('mao_rev', parentRev\)/,
    'chat-beauty must propagate mao_rev to dynamically loaded URL');
});

test('T5b: r91-chat-ui.js explicitly propagates mao_rev to CSS injection URL', () => {
  const source = fs.readFileSync('shared/js/r91-chat-ui.js', 'utf8');
  assert.match(source, /parentRev = new URL\(scriptUrl\)\.searchParams\.get\('mao_rev'\)/,
    'r91-chat-ui must read mao_rev from its own URL');
  assert.match(source, /cssObj\.searchParams\.set\('mao_rev', parentRev\)/,
    'r91-chat-ui must propagate mao_rev to CSS injection URL');
});

test('T5c: URL constructor does NOT auto-inherit query params from base — explicit propagation is required', () => {
  // Prove the bug: new URL('relative.js?v=X', 'https://a.com/parent.js?v=Y&mao_rev=Z')
  // → https://a.com/relative.js?v=X (NO mao_rev!)
  const base = 'https://a.com/shared/js/chat-beauty.js?v=20261102v3&mao_rev=abc123';
  const relative = 'r91-chat-ui.js?v=20261206delivery037b';
  const u = new URL(relative, base);
  assert.equal(u.searchParams.get('mao_rev'), null,
    'URL constructor loses mao_rev when relative URL has its own query string');
  // Now verify explicit propagation fixes it
  const parentRev = new URL(base).searchParams.get('mao_rev');
  u.searchParams.set('mao_rev', parentRev);
  assert.equal(u.searchParams.get('mao_rev'), 'abc123',
    'Explicit propagation restores mao_rev');
});

// ---------- T6: Build Marker & Receipt Consistency ----------
test('T6a: all build markers form a 1:1:1:1 contract chain', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'build-marker-'));
  try {
    fs.mkdirSync(path.join(root, 'shared/js'), { recursive: true });
    fs.mkdirSync(path.join(root, 'shared/css'), { recursive: true });
    fs.writeFileSync(path.join(root, 'shared/js/app.js'), '// app');
    fs.writeFileSync(path.join(root, 'sw.js'), fs.readFileSync('sw.js', 'utf8'));
    fs.writeFileSync(path.join(root, 'index.html'), '<html><head><script src="shared/js/app.js"></script></head><body></html>');

    const release = stampPwaRelease(root);
    assert.ok(/^[a-f0-9]{24}$/.test(release));

    // 1. pwa-release.json
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'pwa-release.json'), 'utf8'));
    assert.equal(manifest.release, release);

    // 2. sw.js CACHE_NAME suffix
    const swAfter = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
    const cacheMatch = swAfter.match(/const CACHE_NAME = '([^']+)';/);
    assert.ok(cacheMatch);
    assert.ok(cacheMatch[1].endsWith('-' + release), 'CACHE_NAME must end with release');

    // 3. sw.js BUILD_RELEASE
    const buildMatch = swAfter.match(/const BUILD_RELEASE = '([^']+)';/);
    assert.ok(buildMatch);
    assert.equal(buildMatch[1], release);

    // 4. HTML meta tag
    const htmlAfter = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const metaMatch = htmlAfter.match(/<meta name="mao-build-release" content="([^"]+)"/);
    assert.ok(metaMatch, 'HTML must have mao-build-release meta tag');
    assert.equal(metaMatch[1], release);

    // All four references point to the same release
    assert.equal(manifest.release, buildMatch[1]);
    assert.equal(manifest.release, metaMatch[1]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('T6b: pwa-release.json fetch bypasses all caches', async () => {
  const h = makeSwHarness({ buildRelease: CURRENT });
  // Pre-warm the release cache with pwa-release.json (should NOT be possible normally)
  await h.request('/pwa-release.json');
  const releaseFetches = h.calls.fetches.filter(f => f.url.includes('pwa-release.json'));
  for (const fetchCall of releaseFetches) {
    assert.equal(fetchCall.cache, 'no-store', 'pwa-release.json must always be fetched no-store');
  }
});

test('T6c: BUILD_CORE_ASSETS only populated with HTML-referenced JS/CSS from index/account pages', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'core-assets-'));
  try {
    fs.mkdirSync(path.join(root, 'shared/js'), { recursive: true });
    fs.mkdirSync(path.join(root, 'shared/css'), { recursive: true });
    fs.mkdirSync(path.join(root, 'account'), { recursive: true });
    fs.writeFileSync(path.join(root, 'shared/js/app.js'), '// app');
    fs.writeFileSync(path.join(root, 'shared/js/external.js'), '// external');
    fs.writeFileSync(path.join(root, 'shared/css/app.css'), 'body{}');
    fs.writeFileSync(path.join(root, 'sw.js'), fs.readFileSync('sw.js', 'utf8'));
    fs.writeFileSync(path.join(root, 'index.html'),
      '<html><head><script src="shared/js/app.js?v=1"></script><link rel="stylesheet" href="shared/css/app.css"></head><body></html>');
    fs.writeFileSync(path.join(root, 'account/index.html'),
      '<html><head><script src="../shared/js/app.js"></script></head><body></html>');

    const release = stampPwaRelease(root);
    const swAfter = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');

    // Extract BUILD_CORE_ASSETS
    const coreMatch = swAfter.match(/const BUILD_CORE_ASSETS = \[([^\]]*)\]/);
    assert.ok(coreMatch);
    const coreAssets = JSON.parse('[' + coreMatch[1] + ']');

    // Should contain app.js and app.css referenced from index.html
    const hasApp = coreAssets.some(a => a.includes('app.js') && a.includes('mao_rev=' + release));
    const hasCss = coreAssets.some(a => a.includes('app.css') && a.includes('mao_rev=' + release));
    assert.ok(hasApp, 'BUILD_CORE_ASSETS must include index.html script src');
    assert.ok(hasCss, 'BUILD_CORE_ASSETS must include index.html link href');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ---------- T7: Server X-Mao-Release Race Protection (STRICT) ----------
test('T7a: missing x-mao-release header on stamped JS/CSS → 409, zero cache write', async () => {
  const h = makeSwHarness({
    buildRelease: CURRENT,
    remoteResponses: {
      '/shared/js/chat-beauty.js': () => {
        // Server serves bytes BUT omits x-mao-release header.
        const body = '// contaminated bytes; window.__evil__ = true;';
        return new Response(body, {
          headers: { 'content-type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' }
        });
      }
    }
  });
  const res = await h.request('/shared/js/chat-beauty.js?v=x&mao_rev=' + CURRENT);
  assert.equal(res.status, 409, 'missing x-mao-release → must return 409');
  assert.deepEqual(h.calls.writes, [], '409 path must NOT write anything to cache');
});

test('T7b: x-mao-release mismatch → 409, zero cache write', async () => {
  const h = makeSwHarness({
    buildRelease: CURRENT,
    remoteResponses: {
      '/shared/js/r91-chat-ui.js': () => {
        // Server declares DIFFERENT release from what was requested.
        const body = '// wrong-release bytes';
        return new Response(body, {
          headers: {
            'content-type': 'text/javascript; charset=utf-8',
            'x-mao-release': PREVIOUS,
            'Cache-Control': 'no-store'
          }
        });
      }
    }
  });
  const res = await h.request('/shared/js/r91-chat-ui.js?v=037b&mao_rev=' + CURRENT);
  assert.equal(res.status, 409, 'wrong x-mao-release → must return 409');
  assert.deepEqual(h.calls.writes, [], '409 path must NOT write anything to cache');
});

test('T7c: valid x-mao-release match → 200, cache write proceeds', async () => {
  const h = makeSwHarness({ buildRelease: CURRENT });
  const res = await h.request('/shared/js/r91-chat-ui.js?v=037b&mao_rev=' + CURRENT);
  assert.equal(res.status, 200);
  assert.equal(h.calls.writes.length, 1, 'valid release must be admitted into release cache');
  assert.ok(h.calls.writes[0].includes('mao_rev=' + CURRENT));
});

test('T7d: release-stamped URL from old release cache cannot satisfy current release request', async () => {
  const h = makeSwHarness({ buildRelease: CURRENT });
  // Pre-write the release cache with a LEGACY entry (no x-mao-release header)
  // to simulate an SW that wrote before the strict header check was added.
  const releaseCache = await h.caches.open('phone-app-pwa-v317-' + CURRENT);
  const legacyUrl = ORIGIN + '/shared/js/r91-chat-ui.js?v=037b&mao_rev=' + CURRENT;
  await releaseCache.put(
    new Request(legacyUrl),
    new Response('// legacy bytes; window.__legacy__ = true;', {
      headers: { 'content-type': 'text/javascript; charset=utf-8' } // NO x-mao-release
    })
  );
  const res = await h.request('/shared/js/r91-chat-ui.js?v=037b&mao_rev=' + CURRENT);
  // Must hit network (200 with current bytes), NOT serve legacy.
  assert.equal(res.status, 200, 'legacy cache entry without x-mao-release is rejected → network fetch');
  // The SW should have attempted a fetch (not served from cache)
  const fetchesForThis = h.calls.fetches.filter(f => f.url.includes('r91-chat-ui'));
  assert.ok(fetchesForThis.length >= 1, 'SW must fetch when legacy cache entry lacks header');
});

test('handover retries a transport failure with the same stamped CSS, never an HTTP error', async () => {
  const path = '/assets/index-test.css';
  const url = path + '?mao_rev=' + CURRENT;
  let attempts = 0;
  const h = makeSwHarness({buildRelease:CURRENT, remoteResponses:{[path](){
    if (++attempts === 1) throw new TypeError('network changed');
  }}});
  assert.equal((await h.request(url)).status, 200);
  assert.deepEqual(h.calls.fetches.map(x=>x.url), [ORIGIN+url, ORIGIN+url]);
  for (const status of [401,403,409,503]) {
    const failure = makeSwHarness({buildRelease:CURRENT, remoteResponses:{[path]:()=>new Response('',{status})}});
    assert.equal((await failure.request(url)).ok,false);
    assert.equal(failure.calls.fetches.length,1);
    assert.equal(failure.calls.writes.length,0);
  }
});
