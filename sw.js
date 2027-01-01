/* 小手机 PWA Service Worker
 * 页面与静态资源均采用缓存优先+后台更新，断网/慢网时秒开。
 */
const CACHE_NAME = 'phone-app-pwa-v341';
const BUILD_RELEASE = '__MAOMAO_BUILD_RELEASE__';
const BUILD_CORE_ASSETS = [];
const FONT_ASSET_CACHE = 'maomao-font-assets-v1';
function cacheablePublicResponse(response) {
  return !!(response && response.ok && response.status !== 206 && !response.redirected &&
    !/(?:^|[,\s])(?:no-store|private)(?:[,\s]|$)/i.test(
      String(response.headers && response.headers.get('cache-control') || '')));
}
// Navigation HTML must not cache a JSON/API/error payload with a 200 status.
// Keep static image, script and style caching on its existing independent path.
// Do not retain a stale HTML fallback in a JavaScript, CSS or image cache entry.
function cacheableStaticAsset(response, request) {
  if (!cacheablePublicResponse(response)) return false;
  const path = new URL(request.url).pathname.toLowerCase();
  const type = String(response.headers && response.headers.get('content-type') || '').toLowerCase();
  if (/\.css$/.test(path) || request.destination === 'style') return /^text\/css(?:;|\s|$)/.test(type);
  if (/\.(?:js|mjs)$/.test(path) || request.destination === 'script') {
    return /^(?:text|application)\/(?:javascript|ecmascript)(?:;|\s|$)/.test(type);
  }
  if (/\.(?:png|jpe?g|webp|gif|svg|avif|ico)$/.test(path) || request.destination === 'image') {
    return /^image\//.test(type);
  }
  if (/\.(?:woff2?|ttf|otf)$/.test(path)) {
    return /^(?:font\/|application\/(?:font-|x-font-|vnd\.ms-fontobject|octet-stream))/.test(type);
  }
  return false;
}
function cacheablePublicNavigationHtml(response) {
  return cacheablePublicResponse(response) && /^\s*text\/html\s*(?:;|$)/i.test(
    String(response.headers && response.headers.get('content-type') || ''));
}
// v196 release: sweep orphaned role-owned media refs during avatar cleanup.
const APP_SHELL = [
  './',
  './index.html',
  './account/account.js',
  './account/ivory-entry.css',
  './account/account.css',
  './account/bootstrap.js',
  './account/bootstrap.html',
  './account/index.html',
  './account/settings-link.js?v=1',
  './account/manage.js',
  './account/manage.css',
  './tutorial/tutorial.html',
  './forum/forum.html',
  './forum/forum-detail.html',
  './forum/forum-settings.html',
  './forum/forum-gossip.js',
  './forum/forum-world-events.js?v=20261111v1',
  './inspect-phone/select.html',
  './inspect-phone/phone.html',
  './shared/js/safe-area.js',
  './shared/js/phone/ai-response-parser.js?v=20261120parser1',
  './shared/js/phone/inspect_account_guard.js?v=1218v3',
  './shared/js/phone/inspect_interaction_bridge.js?v=1218v6',
  './inspect-phone/inspect-persona-web.js?v=20261112v3',
  './inspect-phone/inspect-life-clock.js?v=20261112v1',
  './inspect-phone/inspect-native-view.js?v=1225white1',
  './inspect-phone/inspect-feature.js?v=1225white1',
  './inspect-phone/inspect-native.css?v=1225white1',
  './inspect-phone/life/index.js?v=20261218life3',
  './tutorial/tutorial.js?v=20261213-inc16',
  './beauty/beauty.html',
  './theme-store/theme-store.html',
  './chat/v21/home.html',
  './chat/v21/r21.html',
  './shared/js/chat-v21-chat-runtime.js',
  './shared/js/chat-v21-bridge.js',
  './shared/js/chat-v21-p0.js',
  './chat/contacts/npc-friends.html',
  './shared/js/phone/npc-social.js?v=20261108i',
  './chat/footprint/footprint.html',
  './wallet/takeout.html',
  './wallet/js/wallet-ledger.js?v=20261212ledger1',
  './assets/takeout/s1-noodle.webp',
  './assets/takeout/s2-milktea.webp',
  './assets/takeout/s3-bbq.webp',
  './assets/takeout/s4-salad.webp',
  './assets/takeout/s5-coffee.webp',
  './assets/takeout/s6-bento.webp',
  './assets/takeout/d1-noodle.webp',
  './assets/takeout/d2-beef.webp',
  './assets/takeout/d4-bingfen.webp',
  './assets/takeout/d5-boba.webp',
  './assets/takeout/d6-matcha.webp',
  './assets/takeout/d7-taro.webp',
  './assets/takeout/d8-skewer.webp',
  './assets/takeout/d9-eggplant.webp',
  './assets/takeout/d10-chive.webp',
  './assets/takeout/d11-salad.webp',
  './assets/takeout/d12-bowl.webp',
  './assets/takeout/d13-americano.webp',
  './assets/takeout/d14-latte.webp',
  './assets/takeout/d15-croissant.webp',
  './assets/takeout/d16-bento.webp',
  './shared/js/chat-beauty.js?v=20261102v3',
  './shared/js/chat-beauty.js?v=20261124qa158',
  './shared/js/r91-chat-ui.js?v=20261206delivery037b',
  './shared/css/r91-chat-ui.css?v=20261206delivery037',
  './shared/js/chat-page-theme.js?v=20261102v1',
  './shared/js/wallpaper-store.js?v=20261026v2',
  './shared/css/chat-beauty-runtime.css?v=20261031v1',
  './shared/css/silver-butterfly-theme.css?v=20261102v5',
  './shared/css/wechat-theme-refinements.css?v=20261105v2',
  './shared/css/chat-list-editorial-theme.css?v=20261104v2',
  './shared/js/chat-list-theme.js?v=20261104v2',
  './shared/assets/silver-butterfly-photo.webp',
  './games/games.html',
  './games/cooking.html',
  './games/css/cooking.css?v=20261025v3',
  './games/js/cooking.js?v=20261124v4',
  './games/js/interrogation-v20.js?v=20',
  './games/assets/tidal-archive-room-v18.webp',
  './cafe/cafe.html',
  './diary/diary.html',
  './envelope/envelope-final.css?v=20261229-final1',
  './envelope/envelope-final.js?v=20261229-final1',
  './chat/date/date.html',
  './chat/date/story-lifecycle.js',
  './chat/date/journey.html',
  './chat/chat/chat-settings.html',
  './chat/chat/avatar-manager.html',
  './chat/chat/avatar-manager.js?v=20261117v1',
  './chat/chat/js/chat-extras.js?t=20261213archivefile2',
  './worldbook/characters/characters.html',
  './chat/footprint/footprint.html',
  './chat/footprint/footprint-ai.js?v=20261123-persona-json-v1',
  './shared/js/phone/character-card-client.js?v=20261122-neutral-v1',
  './worldbook/characters/js/characters-manager.js?v=20261203-r72',
  './worldbook/characters/js/character-ai-json.js?v=20261122-json-v3',
  './worldbook/characters/js/character-ai-drafts.js?v=20261123-activeprofile-v1',
  './shared/js/phone/role-worldbook-bindings.js?v=20261119-qa1',
  './shared/js/phone/chat-regex-policy.js?v=20261119regex1',
  './shared/js/phone/chat-history-atomic.js?v=20261129atomic1',
  './worldbook/settings/regex-editor.css?v=20261119regex1',
  './worldbook/settings/regex-editor.js?v=20261119regex1',
  './travel/dream-travel.html',
  './novel/workshop.html',
  './novel/js/novel-workshop-legacy-adapter.js',
  './novel/js/novel-ai.js',
  './novel/novel.html',
  './novel/novel-detail.html',
  './novel/novel-stats.html',
  './novel/novel-achievements.html',
  './novel/novel-live-room.html',
  './novel/novel-me.html',
  './novel/novel-setup.html',
  './novel/novel-bible.html',
  './novel/novel-planning.html',
  './novel/novel-editor.html',
  './novel/novel-continuity.html',
  './novel/novel-readers.html',
  './manifest.json',
  'desktop/css/styles.css',
  './settings/font-settings.html',
  './settings/image-generation.html',
  './settings/js/image-generation.js?v=20261106v1',
  'settings/css/settings.css',
  'shared/css/mobile-fit.css',
  'shared/js/font-loader.js',
  'shared/js/native-feel.js',
  'shared/js/phone/phone_storage.js',
  'shared/js/phone/phone_storage.js?v=20261121memory1',
  './shared/js/phone/phone_context.js?v=20261102npc1',
  'shared/js/phone/chat-message-policy.js?v=20261029v5',
  'shared/js/phone/chat-message-policy.js?v=20261122search1',
  './shared/js/phone/chat-image-vision.js?v=20261113v1',
  'shared/js/phone/chat-send-policy.js?v=20261122-draftfix1',
  'shared/js/phone/chat-context-policy.js?v=20261118historybudget1',
  './shared/js/phone/chat-presence-policy.js?v=20261119scheduled1',
  './shared/js/phone/chat-heart-policy.js?v=20261213r21heart',
  './shared/js/phone/role-public-timeline.js?v=20261102v1',
  './shared/js/phone/group-chat-policy.js?v=20261118groupvoice1',
  './shared/js/phone/rp-default-protocol.js?v=20261120identity2',
  './shared/js/phone/chat-role-context.js?v=20261212social1',
  './shared/js/phone/context-assembler.js?v=20261213ca3',
  './shared/js/phone/app-adapters.js?v=20261213aa1',
  './shared/js/phone/chat-service.js?v=20261213cs2',
  './shared/js/phone/chat-scheduled-role-context.js?v=20261119scheduled1',
  './shared/js/group-governance.js?v=20261121group1',
  './shared/js/phone/group-game-session.js?v=20261116game11',
  './shared/js/phone/group-turn-effects.js?v=20261115gte2',
  './shared/js/phone/group-private-receipt-recovery.js?v=20261115gpr1',
  './shared/js/phone/group-memory-events.js?v=20261116gme4',
  './shared/js/phone/group-game-panel.js?v=20261116gpanel6',
  './shared/js/phone/group-game-chat-receipts.js?v=20261116receipt2',
  './shared/js/group-settings-layout.js?v=20261121group1',
  './shared/js/group-settings-home.js?v=20261213r21cover1',
  './shared/css/group-settings-home.css?v=20261121group2',
  './shared/js/phone/group_memory_view.js?v=20261121memory1',
  './shared/js/phone/chat-followup-policy.js?v=20261122stop1',
  'shared/js/phone/phone_stream.js',
  'shared/js/phone/phone_api_monitor.js',
  'shared/css/phone-api-monitor.css',
  'shared/js/phone/memory_recall.js?v=20261213memresult1',
  'shared/js/phone/memory-weight.js?v=20261212mw1',
  'shared/js/phone/memory_space_v2.js?v=20261121v2',
  './worldbook/memory/memory-v5-runtime.js?v=20261214v5',
  './shared/js/chat-notifier.js?v=20261119scheduled1',
  './shared/js/chat-notifier.js?v=20261226followup',
  'shared/js/phone/storage/repository.js',
  'shared/js/phone/storage/media-repository.js?v=20261107v2',
  './shared/js/phone/role-sticker-library.js?v=20261107v2',
  './shared/js/phone/role-avatar-library.js?v=20261121avatar1',
  './shared/js/phone/role-avatar-choice.js?v=20261113v1',
  'shared/js/phone/phone_api.js?v=20261106v1',
  'shared/js/phone/phone_api.js?v=20261121inspect1',
  'shared/js/phone/image-generation.js?v=20261106v1',
  './shared/js/phone/role-gallery-image-autonomy.js?v=20261111v2',
  'desktop/js/script.js',
  'shared/js/statusbar-control.js',
  'shared/js/nav.js',
  'shared/js/sound-system.js',
  'shared/js/memory.js',
  'shared/js/mask.js',
  'shared/js/phone/qrcode-generator.js?v=r7qr1',
  'settings/js/settings.js',
  './settings/js/v9-real-bridge.js?v=20261214v9',
  'shared/js/phone/mcp-client.js?v=20261124restore1',
  'shared/js/phone/mcp-role-permissions.js?v=20261124restore1',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/mao-cat-192.png',
  './assets/mao-cat-512.png',
  './assets/mao-cat-maskable-512.png',
  './assets/mao-launcher-cat-192.png',
  './assets/mao-launcher-cat-512.png',
  './assets/mao-launcher-cat-maskable-512.png',
  './assets/mao-launcher-cat.svg'
];

// Protected HTML must reach the server's session gate, even if a stale
// or relative-path manifest accidentally includes it.
function requiresOnlineAuthPage(entry) {
  try {
    const url = new URL(entry, self.registration.scope);
    if (url.origin !== self.location.origin) return false;
    const root = new URL('./', self.registration.scope).pathname;
    const accountPath = new URL('account/', self.registration.scope).pathname;
    const isPublicAccountPage = url.pathname === accountPath ||
      url.pathname === accountPath.slice(0, -1) ||
      url.pathname === accountPath + 'index.html' ||
      url.pathname === accountPath + 'bootstrap.html';
    return !isPublicAccountPage && (url.pathname === root ||
      url.pathname === root.slice(0, -1) || /\.html$/i.test(url.pathname));
  } catch {
    return true;
  }
}

// Optional prefetch must never prevent the new Worker from becoming active.
// A stalled connection can otherwise leave navigator.serviceWorker.ready
// pending indefinitely, including after a mobile network change.
async function boundedReleasePrefetch(task, budgetMs = 6000) {
  // Chrome 61 has no AbortController. The prefetch budget still applies, but
  // without an abort signal an in-flight request is simply allowed to finish
  // instead of turning a missing API into a failed Worker install.
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const signal = controller ? controller.signal : undefined;
  let timer;
  try {
    await Promise.race([
      Promise.resolve().then(() => task(signal)).catch(() => undefined),
      new Promise(resolve => {
        timer = setTimeout(() => { if (controller) controller.abort(); resolve(); }, budgetMs);
      })
    ]);
  } finally {
    clearTimeout(timer);
    if (controller) controller.abort();
  }
}

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async cache => {
      if (/^[a-f0-9]{24}$/.test(BUILD_RELEASE)) {
        await boundedReleasePrefetch(async signal => {
          // In production, BUILD_CORE_ASSETS (HTML-referenced JS/CSS from the
          // main account pages) and the APP_SHELL's release-stamped JS/CSS
          // entries are prefetched together. APP_SHELL entries are filtered
          // to only JS/CSS so we do not double-prefetch HTML (those go
          // through the account HTML path below or protected HTML is skipped).
          const shellAssets = APP_SHELL.filter(entry => {
            if (!entry || typeof entry !== 'string') return false;
            const pathname = entry.split('?')[0];
            return /\.(?:js|mjs|css)(?:$|#|\?)/i.test(pathname);
          });
          // Priority order inside the bounded budget: release core assets
          // (account/desktop/chat entry code) first, then the wider shell.
          // Whatever the budget cannot reach stays on-demand cacheable via
          // the fetch handler instead of stealing critical bandwidth from
          // the navigation that triggered this install.
          const core = [...new Set([
            ...BUILD_CORE_ASSETS,
            './account/index.html',
            './account/bootstrap.html',
            ...shellAssets
          ])];
          for (let i=0; i<core.length && !(signal && signal.aborted); i+=4) {
            await Promise.all(core.slice(i,i+4).map(async url => {
              try {
                if ((signal && signal.aborted) || requiresOnlineAuthPage(url)) return;
                const request = new Request(new URL(url, self.registration.scope),
                  signal ? {cache:'no-store',signal} : {cache:'no-store'});
                const response = await fetch(request);
                // Any response we do not cache must release its connection;
                // an unconsumed body can stall the bounded install batches.
                const discard = () => {
                  try { if (response.body && response.body.cancel) response.body.cancel().catch(() => {}); } catch (_) {}
                };
                if (signal && signal.aborted) { discard(); return; }
                const served = response.headers.get('x-mao-release');
                // Server-declared release mismatch is hard fail — do not cache.
                if (served && served !== BUILD_RELEASE) { discard(); return; }
                // For release-stamped URLs the server MUST confirm the release
                // header; missing x-mao-release on a stamped URL fails closed.
                const parsedUrl = new URL(url, self.registration.scope);
                const stampedRev = parsedUrl.searchParams.get('mao_rev');
                if (stampedRev && !served) { discard(); return; }
                if (/\.html$/.test(url) ? cacheablePublicNavigationHtml(response) : cacheableStaticAsset(response, request)) {
                  await cache.put(request,response);
                } else {
                  discard();
                }
              } catch (_) {}
            }));
          }
        });
        return;
      }
      // Vite 在构建时生成全部 HTML 页面清单，避免手机端只缓存少数入口。
      let pageEntries = [];
      try {
        const response = await fetch('./pwa-pages.json', { cache: 'no-store' });
        if (response.ok) {
          const entries = await response.json();
          if (Array.isArray(entries)) {
            pageEntries = entries.filter(entry => typeof entry === 'string' && entry.endsWith('.html') && !requiresOnlineAuthPage(entry));
          }
        } else {
          try { if (response.body && response.body.cancel) response.body.cancel().catch(() => {}); } catch (_) {}
        }
      } catch (error) {
        // 清单不可用时仍继续安装已有核心资源，不阻塞整个 PWA。
      }

      // Only public sign-in/first-time setup HTML may be cached.
      // Private app documents must always pass the Worker identity gate.
      const resources = Array.from(new Set(APP_SHELL.concat(pageEntries))).filter(entry => !requiresOnlineAuthPage(entry))
        .filter(url => url === './account/index.html' || url === './account/bootstrap.html' ||
          (url !== './' && url !== '/' && !/\.html(?:\?|$)/i.test(url)));
      // Installation prefetch is bounded to four concurrent requests. The
      // previous unbounded Promise.all could saturate a weak mobile link and
      // delay every other request during a release switch.
      for (let i = 0; i < resources.length; i += 4) {
        await Promise.all(resources.slice(i, i + 4).map(function (url) {
          if (url === './account/index.html' || url === './account/bootstrap.html') {
            return fetch(url, { cache: 'no-store' }).then(function (response) {
              if (cacheablePublicResponse(response)) return cache.put(url, response);
              // Release the connection; an unconsumed body can stall install.
              try { if (response.body && response.body.cancel) response.body.cancel().catch(() => {}); } catch (_) {}
              return undefined;
            }).catch(function () { return undefined; });
          }
          return cache.add(url).catch(function () { return undefined; });
        }));
      }
    }).catch(() => undefined).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  // Remove every obsolete app-shell generation before controlling any page.
  // Leave imported user media, font assets and account-scoped caches untouched.
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME &&
        (key.startsWith('phone-app-') || key.startsWith('maomao-app-shell-')))
        .map(key => caches.delete(key))))
      .then(async () => {
        const cache = await caches.open(CACHE_NAME);
        if (typeof cache.keys !== 'function') return;
        try {
          const entries = await cache.keys();
          await Promise.all(entries.filter(entry => requiresOnlineAuthPage(entry.url)).map(entry => cache.delete(entry)));
        } catch { /* Mock environments may not expose cache.keys during activation */ }
      })
      .then(() => self.clients.claim())
  );
});

// 页面发来 SKIP_WAITING 时立刻接管，让 index.html 的 controllerchange 触发自动刷新
self.addEventListener('message', event => {
  if(event.data?.type==='MAO_MASK_ROUTING_CAPABILITY'&&event.data.version===1){event.ports?.[0]?.postMessage({type:'MAO_MASK_ROUTING_READY',version:1});return;}
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// Retry only idempotent, same-origin document GETs after a transport failure.
// Never substitute private HTML or retry an authoritative authorization response.
async function fetchProtectedNavigation(req) {
  let lastError;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (req.signal && req.signal.aborted) throw lastError || new Error('Navigation cancelled');
    // Chrome 61 does not expose AbortController. Keep the retry and privacy
    // behavior, but omit the abort signal so navigation still works.
    const hasAbort = typeof AbortController === 'function';
    const controller = hasAbort ? new AbortController() : { signal: undefined, abort: function () {} };
    const abort = () => { if (hasAbort) controller.abort(); };
    if (hasAbort && req.signal) req.signal.addEventListener('abort', abort, { once: true });
    if (hasAbort && req.signal && req.signal.aborted) controller.abort();
    // Do not mistake a slow but valid mobile navigation for a broken connection.
    // Give the initial request a generous deadline; the one transport retry
    // has its own shorter budget. HTTP responses, including 401/503, never retry.
    const timeout = hasAbort ? setTimeout(abort, attempt === 0 ? 25000 : 15000) : 0;
    try {
      return await fetch(req, { cache: 'no-store', signal: controller.signal });
    } catch (error) {
      lastError = error;
    } finally {
      if (timeout) clearTimeout(timeout);
      if (controller && req.signal) req.signal.removeEventListener('abort', abort);
    }
    if (attempt === 0 && !(req.signal && req.signal.aborted)) {
      await new Promise(resolve => setTimeout(resolve, 300));
    }
  }
  throw lastError;
}

// Only public sign-in navigation may fall back to its anonymous UI shell.
const PUBLIC_ACCOUNT_NAVIGATION_TIMEOUT_MS = 8000;
async function fetchPublicAccountNavigation(req) {
  const source = req.signal;
  if (source && source.aborted) throw new Error('Navigation cancelled');
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let abort;
  let timeout;
  const deadline = new Promise((_, reject) => {
    abort = () => {
      if (controller) controller.abort();
      reject(new Error('Public account navigation did not respond'));
    };
    timeout = setTimeout(abort, PUBLIC_ACCOUNT_NAVIGATION_TIMEOUT_MS);
  });
  if (source) source.addEventListener('abort', abort, { once: true });
  const options = { cache: 'no-store' };
  if (controller) options.signal = controller.signal;
  try {
    return await Promise.race([fetch(req, options), deadline]);
  } finally {
    clearTimeout(timeout);
    if (source) source.removeEventListener('abort', abort);
  }
}

// Bounded in-memory cooldown for public static assets. The versioned cache
// still rotates on release; revalidation never serves account HTML or APIs.
const staticRevalidations = new Map();
const STATIC_REVALIDATE_MS = 60000;
function isPublicStaticRequest(req) {
  const path = new URL(req.url).pathname.toLowerCase();
  return /\.(?:js|mjs|css|png|jpe?g|webp|gif|svg|avif|ico|woff2?|ttf|otf)$/.test(path);
}
function shouldRevalidateStatic(key, now) {
  const previous = staticRevalidations.get(key);
  if (previous !== undefined && now - previous < STATIC_REVALIDATE_MS) return false;
  if (staticRevalidations.size >= 512) staticRevalidations.delete(staticRevalidations.keys().next().value);
  staticRevalidations.set(key, now);
  return true;
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  // A cached complete asset does not satisfy a range or an explicit HTTP precondition.
  if (isPublicStaticRequest(req) && req.headers &&
      ['range', 'if-range', 'if-none-match', 'if-modified-since', 'if-match', 'if-unmodified-since']
        .some(name => req.headers.has(name))) return;

  // Administrator documents AND their versioned UI assets are always network-served.
  // Do not read/write them in the app-shell cache (even after an older PWA install).
  if (url.pathname.startsWith('/admin/')) return;
  // Authenticated API responses are account-private; never store them in the shared origin cache.
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return;
  // Release manifest must never come from a previous shell cache.
  if (url.pathname.startsWith('/shared/foreign-voice-pack/pack/')) { event.respondWith(fetch(req,{cache:'no-store'}));return; }
  if (url.pathname === '/pwa-release.json') {
    event.respondWith(fetch(req, { cache: 'no-store' }));
    return;
  }
  // The account protection script is always the current deployment's guard.
  // It must never be served from this or any previous shell cache, and an old
  // release's page must not receive a 409 that would leave it unprotected.
  if (url.pathname === '/shared/js/mao-account-scope.js') {
    event.respondWith(fetch(req, { cache: 'no-store' }).catch(() =>
      new Response('', { status: 503, headers: { 'Cache-Control': 'no-store' } })));
    return;
  }
  // Build-stamped JS/CSS has an exact cache key. Do this before all legacy
  // font/welcome aliases. A cache miss goes to the authoritative Worker.
  const requestedRelease = url.searchParams.get('mao_rev');
  if (requestedRelease && /\.(?:js|mjs|css)$/i.test(url.pathname)) {
    const result = (async () => {
      const cache = await caches.open(CACHE_NAME).catch(() => null);
      // Only this release's cache may be used. A previous tab must not obtain
      // current code under its old release's URL.
      if (cache && requestedRelease === BUILD_RELEASE) {
        const hit = await cache.match(req).catch(() => null);
        // Cache hit must carry x-mao-release that matches the requested version.
        // An entry without x-mao-release (legacy) or with wrong release fails
        // closed — cannot trust.
        const cachedRelease = hit && hit.headers.get('x-mao-release');
        if (cacheableStaticAsset(hit, req) && cachedRelease === requestedRelease) return { response: hit };
      }
      // Same bounded transport retry as navigation. Preserve the stamped URL and release check.
      const response = await fetchProtectedNavigation(req).catch(() =>
        new Response('', {status: 503, headers: {'Cache-Control':'no-store'}}));
      const servedRelease = response.headers.get('x-mao-release');
      // Server must declare its release. Missing header on a stamped URL is
      // treated as a version boundary breach — return 409 fail-closed.
      if (!servedRelease || servedRelease !== requestedRelease) {
        return { response: new Response('', {status: 409, headers: {'Cache-Control':'no-store'}}) };
      }
      // Only write to the release-scoped cache when the server confirmed the
      // requested release AND it matches this Worker's own release.
      const write = cache && servedRelease === BUILD_RELEASE && cacheableStaticAsset(response, req)
        ? cache.put(req, response.clone()).catch(() => undefined) : Promise.resolve();
      return { response, write };
    })();
    event.respondWith(result.then(value => value.response));
    event.waitUntil(result.then(value => value.write).catch(() => undefined));
    return;
  }

  // User-imported fonts are cached once by font-loader.js and served as same-origin
  // font resources. Keep this cache separate from the versioned app-shell cache.
  const fontAssetPrefix = new URL('__maomao_fonts/', self.registration.scope).pathname;
  if (url.pathname.startsWith(fontAssetPrefix)) {
    // CSS font requests do not carry custom fetch headers. The account ID is
    // therefore part of ordinary-account font URLs and is matched against the
    // current HttpOnly session before opening any account's CacheStorage.
    event.respondWith((async function () {
      try {
        const relativeFontPath = url.pathname.slice(fontAssetPrefix.length);
        const firstSegment = relativeFontPath.split('/')[0] || '';
        let requestedAccountId = '';
        try { requestedAccountId = decodeURIComponent(firstSegment); } catch (error) {
          return new Response('', { status: 404, headers: { 'Cache-Control': 'no-store' } });
        }
        const hasAccountPath = /^MAO-[A-Z0-9]{12,24}$/.test(requestedAccountId);
        const authHeaders = new Headers({ 'accept': 'application/json' });
        const pageAccountContext = req.headers.get('x-mao-account-context');
        if (pageAccountContext) authHeaders.set('x-mao-account-context', pageAccountContext);
        if (hasAccountPath) authHeaders.set('x-mao-account-context', requestedAccountId);

        const authResponse = await fetch('/api/accounts/me', {
          method: 'GET',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: authHeaders
        });
        if (!authResponse.ok) {
          return new Response('', {
            status: 404,
            headers: { 'Cache-Control': 'no-store' }
          });
        }
        const payload = await authResponse.json();
        const account = payload && payload.account;
        if (!account || !/^MAO-[A-Z0-9]{12,24}$/.test(String(account.id || ''))) {
          return new Response('', {
            status: 404,
            headers: { 'Cache-Control': 'no-store' }
          });
        }

        let cacheName;
        if (account.role === 'super_admin') {
          // Preserve the creator's existing unqualified font URLs and cache.
          if (hasAccountPath) {
            return new Response('', { status: 404, headers: { 'Cache-Control': 'no-store' } });
          }
          cacheName = FONT_ASSET_CACHE;
        } else {
          // A stale tab A must never resolve its font URL through account B's cookie.
          if (!hasAccountPath || requestedAccountId !== account.id) {
            return new Response('', { status: 404, headers: { 'Cache-Control': 'no-store' } });
          }
          cacheName = '__mao_account_v1__' + encodeURIComponent(account.id) + '__' + FONT_ASSET_CACHE;
        }

        const cache = await caches.open(cacheName);
        return await cache.match(req) || new Response('', {
          status: 404,
          headers: { 'Cache-Control': 'no-store' }
        });
      } catch (error) {
        return new Response('', {
          status: 503,
          headers: { 'Cache-Control': 'no-store' }
        });
      }
    })());
    return;
  }

  // Protected app documents must reach the Worker on every navigation so
  // account disable/revocation cannot be bypassed by a stale offline HTML cache.
  // Never replace a protected URL with a cached login page when the network drops:
  // that impersonates a logout and breaks relative resource resolution.
  const accountPath = new URL('account/', self.registration.scope).pathname;
  const isPublicAccountPage = url.pathname === accountPath ||
    url.pathname === accountPath.slice(0, -1) ||
    url.pathname === accountPath + 'index.html' ||
    url.pathname === accountPath + 'bootstrap.html';
  if (req.mode === 'navigate' && !isPublicAccountPage) {
    event.respondWith((async function () {
      try {
        // Always reach the Worker account guard; never reuse a previous 302.
        return await fetchProtectedNavigation(req);
      } catch {
        // No private HTML may be read from CacheStorage. The approved offline
        // shell is deliberately generic and read-only: it never reads chat,
        // account or media data, and it never impersonates a cached app page.
        return new Response(
          '<!doctype html><html lang="zh-CN"><meta charset="utf-8">' +
          '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' +
          '<meta name="mao-offline-shell" content="read-only">' +
          '<title>MAOMAO · 离线只读</title><style>' +
          '*{box-sizing:border-box}html{height:100%}html,body{margin:0;min-height:100%;background:#fff;color:#111}' +
          'body{display:flex;align-items:center;justify-content:center;padding:32px;' +
          'font:14px/1.8 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}' +
          '.shell{width:min(100%,420px)}' +
          '.eyebrow{font:10px/1.4 "Courier New",monospace;letter-spacing:2px;color:#888}' +
          'h1{font:400 28px/1.3 Georgia,"Songti SC","SimSun",serif;margin:22px 0 12px}' +
          'p{margin:0 0 10px;color:#555}.note{color:#888;font-size:12px}' +
          'button{margin-top:22px;padding:10px 18px;border:1px solid #111;background:#111;color:#fff;' +
          'font:12px/1 "Courier New",monospace;letter-spacing:1px}' +
          '.meta{margin-top:28px;padding-top:14px;border-top:1px solid #eee;' +
          'font:9px/1.4 "Courier New",monospace;letter-spacing:1.5px;color:#aaa}' +
          '</style></head><body><main class="shell" data-mao-offline-shell="read-only">' +
          '<div class="eyebrow">MAOMAO / OFFLINE</div>' +
          '<h1>连接暂时中断</h1>' +
          '<p>当前处于离线只读模式。为避免账号状态被旧缓存绕过，这个页面不会读取聊天、账号或媒体数据。</p>' +
          '<p class="note">网络恢复后会自动重试；也可以手动重新连接。</p>' +
          '<button onclick="location.reload()">重新连接</button>' +
          '<div class="meta">READ ONLY / NO PRIVATE DATA DISPLAYED</div></main>' +
          '<script>window.addEventListener("online",function(){location.reload()},{once:true})</script></body></html>',
          { status: 503, headers: { 'Content-Type': 'text/html; charset=UTF-8',
            'Cache-Control': 'no-store', 'Retry-After': '5',
            'X-Mao-Offline-Shell': 'read-only',
            'X-Mao-Offline-Mode': 'no-private-data' } }
        );
      }
    })());
    return;
  }

  // The public sign-in pages are network-first to prevent stale layouts after
  // an update. Offline fallback is limited to these public pages; never app HTML.
  // Non-navigation HTML must still pass the Worker account gate. A script
  // may fetch app HTML without a navigation, and cached account-injected meta
  // tags from a different login must never be reused across users.
  if (!isPublicAccountPage && (url.pathname === '/' || /\.html$/i.test(url.pathname))) {
    event.respondWith(fetch(req));
    return;
  }

  if (req.mode === 'navigate' && isPublicAccountPage) {
    event.respondWith((async function () {
      var cacheWritePromise = null;
      var networkPromise = fetchPublicAccountNavigation(req).then(function (response) {
        if (cacheablePublicNavigationHtml(response)) {
          var copy = response.clone();
          cacheWritePromise = caches.open(CACHE_NAME)
            .then(function (cache) { return cache.put(req, copy); })
            .catch(function () { return undefined; });
        }
        return response;
      }).catch(function () { return null; });

      // Keep a successful cache write alive, but show fresh HTML immediately.
      event.waitUntil(networkPromise.then(function () { return cacheWritePromise; })
        .then(function () { return undefined; }));

      var fresh = await networkPromise;
      if (fresh) return fresh;

      // Only when the network genuinely fails, show a cached public sign-in.
      var cached = await caches.open(CACHE_NAME).then(function (cache) {
        return cache.match(req);
      }).catch(function () { return null; });
      if (cacheablePublicNavigationHtml(cached)) return cached;

      return new Response('此页面暂时无法连接，请检查网络后重试。', {
        status: 503,
        headers: {
          'Content-Type': 'text/plain; charset=UTF-8',
          'Cache-Control': 'no-store'
        }
      });
    })());
    return;
  }

  // 所有历史版本参数的 font-loader 请求统一读取当前版本，避免旧 query URL 命中旧脚本。
  if (url.pathname.endsWith('/shared/js/font-loader.js') && !/^[a-f0-9]{24}$/.test(BUILD_RELEASE)) {
    event.respondWith(
      caches.open(CACHE_NAME).then(function (cache) {
        var currentLoaderUrl = new URL('shared/js/font-loader.js', self.registration.scope).href;
        return cache.match(currentLoaderUrl).then(function (cached) {
          return cached || fetch(req);
        });
      })
    );
    return;
  }

  // Welcome page artwork/styles only: network-first, cached fallback when offline.
  // All other app assets keep the existing cache-first strategy below.
  // The welcome page's Vite CSS may be emitted under /assets with a content hash,
  // so scope that stylesheet by its SAME-ORIGIN welcome document referrer.
  const welcomePagePath = accountPath + 'index.html';
  let fromWelcomePage = false;
  if (req.destination === 'style' && req.referrer) {
    try {
      const referringPage = new URL(req.referrer);
      fromWelcomePage = referringPage.origin === self.location.origin &&
        (referringPage.pathname === welcomePagePath ||
          referringPage.pathname === accountPath);
    } catch (error) {
      fromWelcomePage = false;
    }
  }
  const isWelcomeStyle = (url.pathname === accountPath + 'account.css' ||
    url.pathname === accountPath + 'ivory-entry.css') ||
    (req.destination === 'style' && fromWelcomePage && /\.css$/i.test(url.pathname));
  const welcomeArtPath = new URL('assets/ivory-mao/', self.registration.scope).pathname;
  const isWelcomeArtwork = url.pathname === welcomeArtPath + 'hero.webp' ||
    url.pathname === welcomeArtPath + 'ornament.webp' ||
    url.pathname === welcomeArtPath + 'leafshadow.webp';
  if (isWelcomeStyle || isWelcomeArtwork) {
    event.respondWith((async function () {
      var cacheWritePromise = null;
      var networkPromise = fetch(req, { cache: 'no-store' }).then(function (response) {
        const type = String(response.headers && response.headers.get('content-type') || '');
        const correctType = isWelcomeStyle
          ? /^\s*text\/css\s*(?:;|$)/i.test(type)
          : /^\s*image\/webp\s*(?:;|$)/i.test(type);
        if (correctType && cacheablePublicResponse(response)) {
          const copy = response.clone();
          cacheWritePromise = caches.open(CACHE_NAME)
            .then(function (cache) { return cache.put(req, copy); })
            .catch(function () { return undefined; });
        }
        return response;
      }).catch(function () { return null; });
      event.waitUntil(networkPromise.then(function () { return cacheWritePromise; })
        .then(function () { return undefined; }));

      const fresh = await networkPromise;
      if (fresh) return fresh;
      const cached = await caches.open(CACHE_NAME).then(function (cache) {
        return cache.match(req).then(function (hit) {
          // Welcome-only offline compatibility for previous versioned asset URLs.
          return hit || cache.match(req, { ignoreSearch: true });
        });
      }).catch(function () { return null; });
      const cachedType = String(cached && cached.headers && cached.headers.get('content-type') || '');
      if (cacheablePublicResponse(cached) && (isWelcomeStyle
        ? /^\s*text\/css\s*(?:;|$)/i.test(cachedType)
        : /^\s*image\/webp\s*(?:;|$)/i.test(cachedType))) return cached;
      return new Response('', { status: 503, headers: { 'Cache-Control': 'no-store' } });
    })());
    return;
  }

  // Read only this SW generation, not other CacheStorage namespaces: an older
  // image/CSS response must never hijack a newer asset URL.
  // Unclassified requests (including non-navigation HTML) are not shared assets.
  if (!isPublicStaticRequest(req)) return;
  // Legacy/dynamically inserted executable URLs cannot prove release identity.
  // Fetch fresh rather than allowing an old cache hit to override a new deploy.
  // Cache writing below is guarded by BUILD_RELEASE: only URLs whose mao_rev
  // matches this Worker's own release are admitted into the release-scoped
  // CACHE_NAME. The stamp-pwa-release.mjs stamp ensures all build-time URLs
  // (APP_SHELL prefetches, HTML script/link, dynamic loader outputs) carry
  // &mao_rev=, so this branch only sees URLs that intentionally opt out.
  // The imported-user-font route above retains its separate account guard.
  if (/\.(?:js|mjs|css)$/i.test(url.pathname)) {
    event.respondWith(fetch(req, { cache: 'no-store' }).then(function (response) {
      // Only write to this release's cache when the request carries the
      // correct build stamp. An old SW (or any non-stamped request) must not
      // pollute the current release cache.
      const stampedRev = url.searchParams.get('mao_rev');
      if (stampedRev === BUILD_RELEASE && cacheableStaticAsset(response, req)) {
        const cacheWrite = caches.open(CACHE_NAME).then(function (cache) {
          return cache.put(req, response.clone()).catch(function () { return undefined; });
        }).catch(function () { return undefined; });
        event.waitUntil(cacheWrite);
      }
      return response;
    }).catch(function () {
      // Offline: serve the exact release-stamped entry precached at install
      // (APP_SHELL). Exact-URL match only, so a stale/foreign version can
      // never substitute; no cache entry still fails closed with 503.
      return caches.open(CACHE_NAME).then(function (cache) {
        return cache.match(req);
      }).then(function (cached) {
        return cacheableStaticAsset(cached, req) ? cached
          : new Response('', { status: 503, headers: { 'Cache-Control': 'no-store' } });
      }).catch(function () {
        return new Response('', { status: 503, headers: { 'Cache-Control': 'no-store' } });
      });
    }));
    return;
  }
  const lookup = caches.open(CACHE_NAME).then(async cache => {
    let cached = await cache.match(req).catch(() => null);
    if (cached && !cacheableStaticAsset(cached, req)) {
      await cache.delete(req).catch(() => undefined);
      cached = null;
    }
    return { cache, cached };
  }).catch(() => ({ cache: null, cached: null }));
  const result = lookup.then(({ cache, cached }) => {
    if (cached && !shouldRevalidateStatic(req.url, Date.now())) {
      return { response: cached, update: Promise.resolve() };
    }
    if (!cached) shouldRevalidateStatic(req.url, Date.now());
    let cacheWrite = Promise.resolve();
    const fresh = fetch(req).then(response => {
      if (cache && cacheableStaticAsset(response, req)) {
        cacheWrite = cache.put(req, response.clone()).catch(() => undefined);
      } else {
        staticRevalidations.delete(req.url);
      }
      return response;
    }).catch(() => {
      // Allow a later online request to recover instead of suppressing it.
      staticRevalidations.delete(req.url);
      return cached || new Response('', {
        status: 503, headers: { 'Cache-Control': 'no-store' }
      });
    });
    return { response: cached || fresh, update: fresh.then(() => cacheWrite) };
  });
  event.respondWith(result.then(value => value.response));
  event.waitUntil(result.then(value => value.update).catch(() => undefined));
});

// Android/iOS Home Screen Web Push. No remote URL is trusted or stored in
// a notification: the app constructs a fixed same-origin route only on click.
// Note: Android/iOS may independently display a browser/site attribution label.
// 只允许点击时在 Service Worker 内生成固定的本站同源路由。
const MASK_PUSH_WIRE=/^mp1:([a-f0-9]{32}):[a-f0-9]{48}$/;
const MASK_PUSH_ROUTING_DB='__mao_mask_routing_v1__';
const PUSH_MASK_ID=/^[A-Za-z0-9_-]{1,120}$/;
function pushAccountPhysicalPrefix(accountId,role){
 return role==='super_admin'?'':('__mao_account_v1__'+encodeURIComponent(accountId)+'__').repeat(2);
}
async function pushMaskDigest(parts){
 const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(parts))));
 return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
}
async function pushMaskTag(maskId){return (await pushMaskDigest(['mao-mask-tag-v1',maskId])).slice(0,32);}
async function pushMaskWire(maskId,roleId){return 'mp1:'+await pushMaskTag(maskId)+':'+(await pushMaskDigest(['mao-mask-role-v1',maskId,roleId])).slice(0,48);}
async function readMaskPushRouting(accountId,role){
 if(typeof indexedDB==='undefined'||!['user','super_admin'].includes(role))return {state:'unknown'};
 return new Promise(resolve=>{
  let request,db,settled=false,missing=false;
  const timer=setTimeout(()=>finish({state:'unknown'}),2000);
  function finish(result){if(settled)return;settled=true;clearTimeout(timer);try{db?.close();}catch(_){}resolve(result);}
  try{
   request=indexedDB.open(pushAccountPhysicalPrefix(accountId,role)+MASK_PUSH_ROUTING_DB,1);
   request.onupgradeneeded=()=>{missing=true;try{request.transaction.abort();}catch(_){}};
   request.onerror=()=>finish(missing?null:{state:'unknown'});
   request.onblocked=()=>finish({state:'unknown'});
   request.onsuccess=()=>{
    db=request.result;if(settled){db.close();return;}
    try{
     const tx=db.transaction('routing','readonly'),get=tx.objectStore('routing').get(accountId);
     tx.oncomplete=()=>{
      const r=get.result;
      if(!r||r.version!==1||r.accountId!==accountId)return finish({state:'unknown'});
      if(r.state==='pending')return finish({state:'pending'});
      if(r.state!=='active'||!PUSH_MASK_ID.test(r.activeId)||!PUSH_MASK_ID.test(r.legacyOwnerId))return finish({state:'unknown'});
      return finish(r);
     };tx.onabort=tx.onerror=()=>finish({state:'unknown'});
    }catch(_){finish({state:'unknown'});}
   };
  }catch(_){finish({state:'unknown'});}
 });
}
async function pushRoleMatchesMask(roleId,routing){
 const wire=MASK_PUSH_WIRE.exec(roleId);
 if(!routing)return !wire;
 if(routing.state!=='active')return false;
 if(!wire)return routing.activeId===routing.legacyOwnerId;
 return routing.activeId!==routing.legacyOwnerId&&wire[1]===await pushMaskTag(routing.activeId);
}
function pushTargetUrl(data) {
  var scopeUrl = new URL(self.registration.scope);
  var kind = String(data && data.kind || '');
  if (kind === 'chat_message') {
    var roleId = String(data && data.roleId || '');
    if (roleId && roleId.length <= 96 &&
        !/[\u0000-\u001f\u007f]/.test(roleId)) {
      if(MASK_PUSH_WIRE.test(roleId)){
        var maskHome=new URL('./chat/v21/home.html',scopeUrl);
        maskHome.searchParams.set('cloudWire',roleId);maskHome.searchParams.set('account',String(data.accountId||''));
        return maskHome.href;
      }
      if (data.cloudInbox === true || data.maskRouteId) {
        var inbox = new URL('./chat/v21/r21.html', scopeUrl);
        inbox.searchParams.set('chat', roleId);
        inbox.searchParams.set('type', 'role');
        inbox.searchParams.set('account', String(data.accountId || ''));
        if(data.maskRouteId)inbox.searchParams.set('maskRoute',data.maskRouteId);
        return inbox.href;
      }
      return new URL('./chat/chat/chat-detail.html?id=' +
        encodeURIComponent(roleId), scopeUrl).href;
    }
  }
  return new URL(kind === 'test'
    ? './settings/settings.html?page=04' : './index.html', scopeUrl).href;
}

async function pushAccountActive(accountId) {
  if (!/^MAO-[A-Z0-9]{12,24}$/.test(accountId)) return false;
  var response;
  try {
    response = await fetch('/api/accounts/me', {
      method: 'GET', credentials: 'same-origin', cache: 'no-store',
      headers: { 'accept': 'application/json', 'x-mao-account-context': accountId }
    });
  } catch (error) { return false; }
  if (!response || !response.ok) return false;
  var authPayload;
  try { authPayload = await response.json(); }
  catch (error) { return false; }
  var currentAccount = authPayload && authPayload.account;
  return currentAccount && currentAccount.id === accountId &&
    currentAccount.status === 'active' ? currentAccount : false;
}

async function showUnlinkedTestNotification() {
  // Empty test pushes deliberately remain valid with no active browser
  // session; otherwise a sleeping Android/iOS PWA cannot diagnose transport.
  // No remote URL, profile or message text is attached to the OS notification.
  await self.registration.showNotification('推送测试', {
    body: '测试通知已送达，打开小手机查看。',
    tag: 'maomao-test',
    data: { kind: 'test' },
    icon: './assets/mao-launcher-cat-192.png',
    badge: './assets/icon-192.png',
    renotify: false,
    silent: false
  });
}

function visiblePushText(value, limit) {
  if (typeof value !== 'string') return '';
  // Detect links in a presentation-equivalent shadow, while keeping the
  // original Chinese punctuation, emoji and wording outside redacted spans.
  // Browser/OS attribution is independent of these application-owned fields.
  var source = value.replace(/[\u0000-\u001F\u007F-\u009F<>\u2028\u2029]+/g, ' ');
  var shadow = '', offsets = [];
  for (var i = 0; i < source.length; i += 1) {
    var ch = source.charAt(i);
    if (/[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/.test(ch)) continue;
    var code = ch.charCodeAt(0);
    // Fullwidth ASCII is accepted by common URL/IDN parsing; preserve the
    // original character unless its matched span must be removed.
    shadow += code >= 0xFF01 && code <= 0xFF5E ? String.fromCharCode(code - 0xFEE0) : ch;
    offsets.push(i);
  }
  var links = /(?:[a-z][a-z0-9+.-]{1,23}:\/\/|www[.\u3002\uFF61]|(?:mailto|tel|data|javascript|intent|weixin|tg):)[^\s<>]+|\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,63}\b|\b(?:[a-z0-9-]+[.\u3002\uFF61])+(?:[a-z]{2,63}|xn--[a-z0-9-]+)(?::\d{1,5})?(?:[/?#][^\s<>]*)?|\b(?:[0-9]{1,3}[.\u3002\uFF61]){3}[0-9]{1,3}(?::\d{1,5})?(?:[/?#][^\s<>]*)?|\blocalhost(?::\d{1,5})(?:[/?#][^\s<>]*)?|\[[a-f0-9:]*:[a-f0-9:]+\](?::\d{1,5})?(?:[/?#][^\s<>]*)?|(?:[a-z0-9\u4e00-\u9fff-]+\.)+[\u4e00-\u9fff]{2,8}(?:[/?#][^\s<>]*)?|\bMAO-[A-Z0-9]{12,24}\b/gi;
  var cleaned = '', cursor = 0, match;
  while ((match = links.exec(shadow)) !== null) {
    var start = offsets[match.index], end = offsets[match.index + match[0].length - 1] + 1;
    cleaned += source.slice(cursor, start) + ' ';
    cursor = end;
  }
  cleaned += source.slice(cursor);
  cleaned = cleaned.replace(/[\u200B\u200E\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g,' ')
    .replace(/\s+/g,' ').trim();
  return Array.from(cleaned).slice(0, limit).join('');
}

// Explicit, browser-local preference: the local account's role display names
// never have to be uploaded just to put a name on the lock screen.
const ROLE_PREVIEW_DB='mao-local-role-preview-v1';
async function localRolePushPreview(accountId, roleId, accountRole, routing=null) {
  try {
    if(typeof indexedDB==='undefined'||!['user','super_admin'].includes(accountRole))return '';
    // The authenticated page namespaces IndexedDB; the service worker is not
    // wrapped by mao-account-scope.js and must open that exact physical name.
    const maskPrefix=routing?.state==='active'&&routing.activeId!==routing.legacyOwnerId?'__mao_mask_v1__'+routing.activeId.length+'_'+routing.activeId+'__':'';
    const dbName=pushAccountPhysicalPrefix(accountId,accountRole)+maskPrefix+ROLE_PREVIEW_DB;
    const record=await new Promise((resolve,reject)=>{
      let rejected=false;
      const req=indexedDB.open(dbName,1);
      req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('preferences'))req.result.createObjectStore('preferences',{keyPath:'accountId'});};
      req.onerror=req.onblocked=()=>{rejected=true;reject(Error('preview storage unavailable'));};
      req.onsuccess=()=>{
        const db=req.result;
        if(rejected){db.close();return;}
        try{const tx=db.transaction('preferences','readonly'),read=tx.objectStore('preferences').get(accountId);
          tx.oncomplete=()=>{const value=read.result;db.close();resolve(value);};
          tx.onabort=tx.onerror=()=>{db.close();reject(Error('preview storage unavailable'));};
        }catch(error){db.close();reject(error);}
      };
    });
    if(record?.version!==1||record.accountId!==accountId||record.enabled!==true||
        !Array.isArray(record.roles)||record.roles.length>512)return '';
    if(MASK_PUSH_WIRE.test(roleId)){
      if(!routing?.activeId)return '';
      for(const item of record.roles){
        if(Array.isArray(item)&&item.length===2&&typeof item[0]==='string'&&await pushMaskWire(routing.activeId,item[0])===roleId)return visiblePushText(item[1],48);
      }
      return '';
    }
    const match=record.roles.find(item=>Array.isArray(item)&&item.length===2&&item[0]===roleId);
    return match?visiblePushText(match[1],48):'';
  } catch (_) { return ''; }
}

self.addEventListener('push', event => {
  var payload = {};
  try { payload = event.data ? event.data.json() : {}; }
  catch (error) { payload = {}; }
  event.waitUntil((async function () {
    if (!event.data) {
      await showUnlinkedTestNotification();
      return;
    }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return;
    if (payload.type === 'test') {
      await showUnlinkedTestNotification();
      return;
    }

    if (payload.type === 'mao-social-message' && /^msg_[A-Za-z0-9_-]{16,64}$/.test(String(payload.eventId || ''))) {
      event.waitUntil((async function () {
        await self.registration.showNotification('真人消息', {
          body: '你收到了一条新消息',
          tag: 'mao-social-' + payload.eventId,
          data: { socialMessageId: payload.eventId }
        });
      })());
      return;
    }
    if (payload.type !== 'chat_message') return;
    var accountId = String(payload.accountId || '');
    var roleId = String(payload.roleId || '');
    if (!roleId || roleId.length > 96 ||
        /[\u0000-\u001f\u007f]/.test(roleId)) return;
    var activeAccount=await pushAccountActive(accountId);
    if (!activeAccount) return;
    var routing=await readMaskPushRouting(accountId,activeAccount.role);
    if(!await pushRoleMatchesMask(roleId,routing))return;
    var incomingTag = String(payload.tag || '');
    var tag = /^[A-Za-z0-9_-]{1,160}$/.test(incomingTag)
      ? incomingTag : 'maomao-message';
    var cloudInbox = payload.cloudInbox === true;
    var localName=cloudInbox?await localRolePushPreview(accountId,roleId,activeAccount.role,routing):'';
    if(localName){
      // Cache lookup is async: a logout/account switch or opt-out must not
      // turn a delayed push into a private lock-screen disclosure.
      var verifiedAccount=await pushAccountActive(accountId);
      if(!verifiedAccount||verifiedAccount.role!==activeAccount.role)return;
      localName=await localRolePushPreview(accountId,roleId,verifiedAccount.role,routing);
    }
    const latestRouting=await readMaskPushRouting(accountId,activeAccount.role);
    if(!await pushRoleMatchesMask(roleId,latestRouting)||String(latestRouting?.activeId||'')!==String(routing?.activeId||''))return;
    // Without locally verified explicit preview preference and a matching role,
    // preserve the generic cloud lock-screen message.
    await self.registration.showNotification(cloudInbox ? localName || '角色消息' : visiblePushText(payload.title, 48) || '新消息', {
      body: cloudInbox ? (localName ? visiblePushText(payload.body,120)||'发来一条新消息' : '打开查看新消息') : visiblePushText(payload.body, 120) || '发来一条新消息',
      tag: tag,
      data: { kind: 'chat_message', roleId: roleId, accountId: accountId, ...(cloudInbox ? { cloudInbox: true } : {}) },
      icon: './assets/mao-launcher-cat-192.png',
      badge: './assets/icon-192.png',
      renotify: false, silent: false
    });
  })());
});

self.addEventListener('notificationclick', event => {
  var data = event.notification.data || {};
  var socialId = String(data.socialMessageId || '');
  if (/^msg_[A-Za-z0-9_-]{16,64}$/.test(socialId)) {
    event.notification.close();
    var socialTarget = new URL('/chat/contacts/real-chat.html', self.location.origin);
    socialTarget.searchParams.set('notification', socialId);
    event.waitUntil(self.clients.openWindow(socialTarget.href));
    return;
  }
  event.notification.close();
  var notice = event.notification.data || {};
  // Older local self-tests lacked data. Recognize only the exact historical notice.
  if (event.notification.data == null &&
      /^maomao-local-\d{13}$/.test(String(event.notification.tag || '')) &&
      event.notification.title === 'MAOMAO · 本机通知自检' &&
      event.notification.body === '这条通知由当前浏览器生成，不依赖云端服务器。') {
    notice = { kind: 'test' };
  }
  event.waitUntil((async function () {
    var kind = String(notice.kind || '');
    if(kind!=='test'){
      const id=String(notice.accountId||''),account=await pushAccountActive(id);if(!account)return;
      if(kind==='chat_message'){
        const route=await readMaskPushRouting(id,account.role);
        if(!await pushRoleMatchesMask(String(notice.roleId||''),route))return;
        notice=Object.assign({},notice,{maskRouteId:route?.activeId||'unpartitioned-v1'});
      }
    }
    var target = pushTargetUrl(notice);
    var clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (var i = 0; i < clients.length; i += 1) {
      if (clients[i].url === target && 'focus' in clients[i]) return clients[i].focus();
    }
    for (var j = 0; j < clients.length; j += 1) {
      var client = clients[j];
      if (client.url.indexOf(self.registration.scope) === 0 && 'navigate' in client) {
        try {
          const navigated = await client.navigate(target);
          if (navigated) return navigated.focus ? navigated.focus() : undefined;
        } catch (error) {}
      }
    }
    if (self.clients.openWindow) return self.clients.openWindow(target);
    return undefined;
  })());
});
