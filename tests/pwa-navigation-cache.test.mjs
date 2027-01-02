import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const serviceWorker = read('sw.js');
const desktopScript = read('desktop/js/script.js');
const homePage = read('index.html');
const pwaVersion = Number(serviceWorker.match(/^const CACHE_NAME = 'phone-app-pwa-v(\d+)'/m)?.[1] || 0);
assert.ok(pwaVersion >= 241, 'PWA shell must preserve at least the original icon preset cache version');
const viteConfig = read('vite.config.js');

test('build emits a manifest containing every HTML entry point', () => {
  assert.match(viteConfig, /Object\.keys\(htmlFiles\)[\s\S]*\.map\(page => page \+ '\.html'\)/);
  assert.match(viteConfig, /fileName: 'pwa-pages\.json'/);
  const pageManifest = JSON.parse(read('dist/pwa-pages.json'));
  assert.ok(pageManifest.includes('index.html'));
  assert.ok(pageManifest.includes('settings/settings.html'));
  assert.ok(pageManifest.includes('chat/chat/chat.html'));
  assert.ok(pageManifest.includes('worldbook/worldbook/worldbook.html'));
  assert.ok(pageManifest.includes('forum/forum.html'));
  assert.ok(pageManifest.every(page => typeof page === 'string' && page.endsWith('.html')));
});


test('removed destructive game maintenance routes are absent from source, build and precache', () => {
  const pageManifest = JSON.parse(read('dist/pwa-pages.json'));
  for (const retired of ['games/reset-cases.html', 'games/force-unlock.html']) {
    assert.equal(fs.existsSync(path.join(root, retired)), false, retired + ' source must stay removed');
    assert.equal(fs.existsSync(path.join(root, 'dist', retired)), false, retired + ' must not be distributed');
    assert.ok(!pageManifest.includes(retired), retired + ' must not enter PWA page manifest');
    assert.ok(!serviceWorker.includes(retired), retired + ' must not be precached');
    assert.ok(!homePage.includes(retired), retired + ' must not be a desktop route');
  }
  assert.ok(pageManifest.includes('games/games.html'));
  assert.ok(fs.existsSync(path.join(root,'dist/games/games.html')));
});

test('every desktop app shortcut is emitted as a real HTML page in the production build', () => {
  const builtHome = read('dist/index.html');
  const pageManifest = JSON.parse(read('dist/pwa-pages.json'));
  const routes = [...builtHome.matchAll(/data-href="([^"]+\.html)"/g)].map(match => match[1]);

  assert.ok(routes.length >= 20, 'the built desktop must retain all app shortcuts');
  assert.equal(new Set(routes).size, routes.length, 'desktop app routes must be unique');
  for (const route of routes) {
    // Admin HTML is a real, role-gated page, but must never enter public PWA precache.
    if (route.startsWith('admin/')) {
      assert.ok(!pageManifest.includes(route), 'role-restricted admin route leaked into PWA precache: ' + route);
    } else {
      assert.ok(pageManifest.includes(route), 'app route missing from the PWA page manifest: ' + route);
    }
    assert.ok(fs.existsSync(path.join(root, 'dist', route)), 'app route missing from production build output: ' + route);
  }
  assert.ok(pageManifest.every(route => !route.startsWith('admin/')),
    'private admin HTML must not appear in the public PWA precache manifest');
});

test('build lists every HTML route while the shared PWA cache keeps only public account HTML', () => {
  assert.match(serviceWorker, /fetch\('\.\/pwa-pages\.json'/);
  const start = serviceWorker.indexOf('const resources = Array.from(new Set(APP_SHELL.concat(pageEntries)))');
  const end = serviceWorker.indexOf('for (let i = 0; i < resources.length; i += 4)', start);
  assert.ok(start >= 0 && end > start, 'service worker must define the app-shell resource allowlist');
  const resourceBlock = serviceWorker.slice(start, end);
  const filterMatch = resourceBlock.match(/\.filter\(url => ([\s\S]*?)\);/);
  assert.ok(filterMatch, 'app-shell resources must have an explicit privacy filter');
  const isCacheable = new Function('url', 'return ' + filterMatch[1]);
  assert.equal(isCacheable('./account/index.html'), true);
  assert.equal(isCacheable('./account/bootstrap.html'), true);
  assert.equal(isCacheable('./index.html'), false);
  assert.equal(isCacheable('./chat/chat/chat.html'), false);
  assert.equal(isCacheable('./chat/chat/chat-detail.html'), false);
  assert.equal(isCacheable('./shared/js/phone/chat-message-policy.js'), true);
  assert.match(serviceWorker, /cache\.add\(url\)/);
});

test('private mobile navigations always revalidate the account with Worker; only sign-in has offline fallback', () => {
  assert.match(serviceWorker, /req\.mode === 'navigate' && !isPublicAccountPage/);
  assert.match(serviceWorker, /return await fetchProtectedNavigation\(req\)/);
  assert.match(serviceWorker, /return await fetch\(req, \{ cache: 'no-store', signal: controller\.signal \}\)/);
  assert.match(serviceWorker, /if \(req\.mode === 'navigate' && isPublicAccountPage\)/);
  assert.match(serviceWorker, /var cached = await caches\.open\(CACHE_NAME\)/);
  assert.match(serviceWorker, /return cache\.match\(req\)/);
  assert.match(serviceWorker, /cache: 'no-store'/);
  assert.match(serviceWorker, /status: 503/);
});


test('desktop app navigation has one valid capture-phase owner', () => {
  assert.doesNotMatch(desktopScript, /data-href 点击跳转|target\.closest\('\[data-href\]'\)/,
    'desktop/js/script.js must not register a second bubble-phase app navigator');
  assert.match(homePage,
    /target\.closest\('\.app-tile\[data-href\]'\)[\s\S]*?new URL\(href, document\.baseURI\)[\s\S]*?destination\.origin !== window\.location\.origin[\s\S]*?window\.location\.assign\(destination\.href\);[\s\S]*?\}, true\);/,
    'index.html must retain the valid same-origin capture-phase app navigation handler');
});

test('failed app navigation never falls back to the desktop index page', () => {
  assert.doesNotMatch(serviceWorker, /cached \|\| caches\.match\('\.\/index\.html'\)/);
  assert.match(serviceWorker, /status: 503/);
});

test('built HTML and service worker share one deterministic release identity', () => {
  const manifest = JSON.parse(read('dist/pwa-release.json'));
  assert.match(manifest.release,/^[a-f0-9]{24}$/);
  const sw = read('dist/sw.js');
  assert.ok(sw.includes("const BUILD_RELEASE = '"+manifest.release+"';"));
  assert.match(sw,new RegExp("const CACHE_NAME = 'phone-app-pwa-v\\d+-"+manifest.release+"'"));
  for (const file of ['index.html','account/index.html','chat/v21/r21.html','chat/v21/home.html','settings/settings.html']) {
    const html = read('dist/'+file);
    assert.ok(html.includes('name="mao-build-release" content="'+manifest.release+'"'));
    assert.ok(html.includes('mao_rev='+manifest.release),file+' has no stamped resource');
  }
  // Redirects must carry the release identity without downloading a runtime.
  for (const file of ['chat/chat/chat-detail.html','chat/chat/chat.html']) {
    const html = read('dist/'+file);
    assert.ok(html.includes('name="mao-build-release" content="'+manifest.release+'"'));
    assert.doesNotMatch(html, /<script[^>]+src=|<link\b|<img\b/i);
    assert.equal(html.match(/location\.replace\(/g)?.length,1);
    assert.ok(Buffer.byteLength(html)<1024,file+' must stay a minimal redirect');
  }
  assert.match(read('dist/index.html'),new RegExp('font-loader\\.mao-'+manifest.release+'\\.js'));
});
