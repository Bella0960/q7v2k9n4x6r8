/* 小手机 PWA Service Worker
 * 页面与静态资源均采用缓存优先+后台更新，断网/慢网时秒开。
 */
const CACHE_NAME = 'phone-app-pwa-v206';
const FONT_ASSET_CACHE = 'maomao-font-assets-v1';
// v196 release: sweep orphaned role-owned media refs during avatar cleanup.
const APP_SHELL = [
  './',
  './index.html',
  './tutorial/tutorial.html',
  './forum/forum.html',
  './forum/forum-detail.html',
  './forum/forum-settings.html',
  './forum/forum-gossip.js',
  './forum/forum-world-events.js?v=20261111v1',
  './inspect-phone/select.html',
  './inspect-phone/phone.html',
  './inspect-phone/inspect-feature.js?v=20261111v1',
  './tutorial/tutorial.js?v=20261111v3',
  './beauty/beauty.html',
  './theme-store/theme-store.html',
  './chat/chat/chat.html',
  './chat/contacts/contacts.html',
  './chat/moments/moments.html',
  './chat/footprint/footprint.html',
  './wallet/takeout.html',
  './assets/takeout/s1-noodle.jpg',
  './assets/takeout/s2-milktea.jpg',
  './assets/takeout/s3-bbq.jpg',
  './assets/takeout/s4-salad.jpg',
  './assets/takeout/s5-coffee.jpg',
  './assets/takeout/s6-bento.jpg',
  './assets/takeout/d1-noodle.jpg',
  './assets/takeout/d2-beef.jpg',
  './assets/takeout/d4-bingfen.jpg',
  './assets/takeout/d5-boba.jpg',
  './assets/takeout/d6-matcha.jpg',
  './assets/takeout/d7-taro.jpg',
  './assets/takeout/d8-skewer.jpg',
  './assets/takeout/d9-eggplant.jpg',
  './assets/takeout/d10-chive.jpg',
  './assets/takeout/d11-salad.jpg',
  './assets/takeout/d12-bowl.jpg',
  './assets/takeout/d13-americano.jpg',
  './assets/takeout/d14-latte.jpg',
  './assets/takeout/d15-croissant.jpg',
  './assets/takeout/d16-bento.jpg',
  './shared/js/chat-beauty.js?v=20261102v3',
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
  './chat/date/date.html',
  './chat/date/journey.html',
  './chat/chat/chat-detail.html',
  './chat/chat/chat-settings.html',
  './chat/chat/js/chat-extras.js?t=20261107imagevision1',
  './worldbook/characters/characters.html',
  './worldbook/characters/js/characters-manager.js?v=20261107v11',
  './travel/dream-travel.html',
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
  './shared/js/phone/phone_context.js?v=20261102npc1',
  'shared/js/phone/chat-message-policy.js?v=20261029v5',
  './shared/js/phone/chat-image-vision.js?v=20261113v1',
  'shared/js/phone/chat-send-policy.js?v=20261029v2',
  'shared/js/phone/chat-context-policy.js?v=20261107vision1',
  './shared/js/phone/chat-presence-policy.js?v=20261102v17',
  './shared/js/phone/chat-heart-policy.js?v=20261126mind1',
  './shared/js/phone/role-public-timeline.js?v=20261102v1',
  './shared/js/phone/group-chat-policy.js?v=20261102v5',
  './shared/js/phone/chat-followup-policy.js?v=20261102v1',
  'shared/js/phone/phone_stream.js',
  'shared/js/phone/memory_recall.js?v=20261024v2',
  'shared/js/phone/memory_space_v2.js?v=20261024v1',
  './shared/js/chat-notifier.js?v=20261102v3',
  'shared/js/phone/storage/repository.js',
  'shared/js/phone/storage/media-repository.js?v=20261107v2',
  './shared/js/phone/role-sticker-library.js?v=20261107v2',
  './shared/js/phone/role-avatar-library.js?v=20261113v1',
  'shared/js/phone/phone_api.js?v=20261106v1',
  'shared/js/phone/image-generation.js?v=20261106v1',
  './shared/js/phone/role-gallery-image-autonomy.js?v=20261111v2',
  'desktop/js/script.js',
  'shared/js/statusbar-control.js',
  'shared/js/nav.js',
  'shared/js/sound-system.js',
  'shared/js/memory.js',
  'shared/js/mask.js',
  'settings/js/settings.js',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/mao-bunny-192.png',
  './assets/mao-bunny-512.png',
  './assets/avatar-bunny.svg',
  './assets/avatar-cat.svg',
  './assets/avatar-cat-dark.svg'
];

// Protected HTML must reach the server's session gate, even if a stale
// or relative-path manifest accidentally includes it.
function requiresOnlineAuthPage(entry) {
  try {
    const url = new URL(entry, self.registration.scope);
    return url.origin === self.location.origin && (
      /(?:^|\/)admin\//.test(url.pathname) ||
      /(?:^|\/)chat\/chat\/cloud-inbox\.html$/.test(url.pathname) ||
      /(?:^|\/)chat\/contacts\/(?:real-(?:chat|friends)|scan-friend)\.html$/.test(url.pathname)
    );
  } catch {
    return true;
  }
}

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async cache => {
      // Vite 在构建时生成全部 HTML 页面清单，避免手机端只缓存少数入口。
      let pageEntries = [];
      try {
        const response = await fetch('./pwa-pages.json', { cache: 'no-store' });
        if (response.ok) {
          const entries = await response.json();
          if (Array.isArray(entries)) {
            pageEntries = entries.filter(entry => typeof entry === 'string' && entry.endsWith('.html') && !requiresOnlineAuthPage(entry));
          }
        }
      } catch (error) {
        // 清单不可用时仍继续安装已有核心资源，不阻塞整个 PWA。
      }

      const resources = Array.from(new Set(APP_SHELL.concat(pageEntries))).filter(entry => !requiresOnlineAuthPage(entry));
      await Promise.all(resources.map(url => cache.add(url).catch(() => undefined)));
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith('phone-app-') && key !== CACHE_NAME)
        .map(key => caches.delete(key))))
      .then(async () => {
        const cache = await caches.open(CACHE_NAME);
        const entries = await cache.keys();
        await Promise.all(entries.filter(entry => requiresOnlineAuthPage(entry.url)).map(entry => cache.delete(entry)));
      })
      .then(() => self.clients.claim())
  );
});

// 页面发来 SKIP_WAITING 时立刻接管，让 index.html 的 controllerchange 触发自动刷新
self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('push', event => {
  let data;
  try { data = event.data?.json(); } catch { return; }
  if (data?.type === 'chat_message' && /^maomao-chat-[A-Za-z0-9_-]{16,128}$/.test(data.tag) &&
      /^MAO-[A-Z0-9]{12,24}$/.test(data.accountId)) {
    const source = new URL(data.url || '/', self.location.origin);
    const role = source.searchParams.get('id');
    if (source.origin !== self.location.origin || source.pathname !== '/chat/chat/chat-detail.html' ||
        !role || role.length > 96) return;
    event.waitUntil((async () => {
      try {
        const response = await fetch(new URL('/api/accounts/me', self.location.origin), {
          credentials: 'same-origin', cache: 'no-store'
        });
        if (!response.ok) return;
        const { account } = await response.json();
        if (account?.status !== 'active' || account.id !== data.accountId) return;
        await self.registration.showNotification('角色消息', {
          body: '打开查看新消息', tag: data.tag, data: { cloudRole: role, accountId: data.accountId, cloudInbox: data.cloudInbox === true }
        });
      } catch { /* The inbox remains available after reconnecting. */ }
    })());
    return;
  }
  if (data?.type !== 'mao-social-message' || !/^msg_[A-Za-z0-9_-]{16,64}$/.test(data.eventId)) return;
  event.waitUntil(self.registration.showNotification('真人消息', {
    body: '你收到了一条新消息',
    tag: 'mao-social-' + data.eventId,
    data: { socialMessageId: data.eventId }
  }));
});

self.addEventListener('notificationclick', event => {
  const data = event.notification.data;
  if (data?.cloudRole && /^MAO-[A-Z0-9]{12,24}$/.test(data.accountId)) {
    event.notification.close();
    const target = new URL(data.cloudInbox ? '/chat/chat/cloud-inbox.html' : '/chat/chat/chat-detail.html', self.location.origin);
    target.searchParams.set('id', data.cloudRole);
    target.searchParams.set('account', data.accountId);
    event.waitUntil(self.clients.openWindow(target.href));
    return;
  }
  const id = event.notification.data?.socialMessageId;
  if (!/^msg_[A-Za-z0-9_-]{16,64}$/.test(id)) return;
  event.notification.close();
  const target = new URL('/chat/contacts/real-chat.html', self.location.origin);
  target.searchParams.set('notification', id);
  event.waitUntil(self.clients.openWindow(target.href));
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/') || requiresOnlineAuthPage(url.href)) return;

  // Administrator pages and diagnostics must always reach the server's session gate.
  if (url.pathname.startsWith('/admin/') || url.pathname === '/api/admin/cloud' ||
      url.pathname.startsWith('/api/admin/cloud/')) return;

  // User-imported fonts are cached once by font-loader.js and served as same-origin
  // font resources. Keep this cache separate from the versioned app-shell cache.
  const fontAssetPrefix = new URL('__maomao_fonts/', self.registration.scope).pathname;
  if (url.pathname.startsWith(fontAssetPrefix)) {
    event.respondWith(
      caches.open(FONT_ASSET_CACHE).then(function (cache) {
        return cache.match(req).then(function (cached) {
          return cached || new Response('', {
            status: 404,
            headers: { 'Cache-Control': 'no-store' }
          });
        });
      })
    );
    return;
  }

  // 页面导航采用“缓存优先、后台更新”：
  // 已缓存的应用立即打开，不让慢网络/VPN 阻塞页面；缓存未命中时才等待网络。
  // 绝不把 index.html 当作其他应用的兜底页面，避免点开应用却重新显示桌面。
  if (req.mode === 'navigate') {
    event.respondWith((async function () {
      var cachedPromise = caches.match(req).catch(function () { return null; });
      var cacheWritePromise = null;
      var networkPromise = fetch(req).then(function (response) {
        if (response && response.ok && !response.headers.get('cache-control')?.includes('no-store')) {
          var copy = response.clone();
          // 写回缓存单独成 Promise：失败只影响缓存，不影响已成功的网络响应。
          cacheWritePromise = caches.open(CACHE_NAME)
            .then(function (cache) { return cache.put(req, copy); })
            .catch(function () { return undefined; });
        }
        return response;
      }).catch(function () {
        return null;
      });

      // 后台生命周期必须覆盖“取网络 + 打开缓存 + 写入缓存”的完整异步过程。
      var updatePromise = networkPromise.then(function () { return cacheWritePromise; });
      event.waitUntil(updatePromise.then(function () { return undefined; }));

      var cached = await cachedPromise;
      if (cached) return cached;

      var fresh = await networkPromise;
      if (fresh) return fresh;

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
  if (url.pathname.endsWith('/shared/js/font-loader.js')) {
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

  // 静态文件缓存优先，并在后台更新缓存。
  event.respondWith(
    caches.match(req).then(cached => {
      const fresh = fetch(req).then(response => {
        if (response && response.ok && !response.headers.get('cache-control')?.includes('no-store')) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(req, copy));
        }
        return response;
      }).catch(() => cached);
      return cached || fresh;
    })
  );
});

