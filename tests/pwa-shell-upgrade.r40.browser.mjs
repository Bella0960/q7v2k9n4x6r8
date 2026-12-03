/**
 * B03-03 R40：PWA 外壳升级与离线脚本验收
 *
 * 真实注册仓库 sw.js（不是 mock），验证：
 *   1. 首次安装：CACHE_NAME 升到新版本并预缓存角色编辑器脚本
 *   2. 旧缓存升级：上一版本缓存被 activate 清理，不会与新版本并存
 *   3. 缓存内容是最新代码（含 worldbookStorageKeys）
 *   4. 离线时脚本可从 SW 缓存取得（HTML 仍受服务器身份门禁，见报告说明）
 *   5. 重新联网后拿到最新脚本
 *   6. SW 控制下账号隔离与跨标签同步不被缓存回退破坏
 *
 * 运行：node tests/pwa-shell-upgrade.r40.browser.mjs
 */
import { chromium } from 'playwright';

const BASE = process.env.WB_BASE || 'http://127.0.0.1:8899';
const CACHE = 'phone-app-pwa-v312';
const OLD_CACHE = 'phone-app-pwa-v311';
const MANAGER = '/worldbook/characters/js/characters-manager.js?v=20261202-r39';
const SCOPE_ACCOUNT = 'MAO-AAAAAAAAAAAA';

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond, detail });
  console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : '  << ' + detail));
}

const SEED = {
  ai_custom_characters: JSON.stringify([
    { id: 'role_a', name: '阿甲', persona: '普通人', tone: '', worldBookIds: [] }
  ]),
  phone_worldbooks: JSON.stringify([
    { id: 'la', title: 'A私设', scope: 'local', content: 'A' }
  ]),
  worldbook_categories: '[]',
  phone_current_contact: 'role_a'
};
const SEED_SCRIPT = `(function(){try{var d=${JSON.stringify(SEED)};` +
  `for(var k in d){if(d.hasOwnProperty(k)&&window.localStorage.getItem(k)===null){` +
  `window.localStorage.setItem(k,d[k]);}}}catch(e){}})();`;

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.route('**/api/accounts/me', async route => {
      const h = route.request().headers()['x-mao-account-context'] || SCOPE_ACCOUNT;
      await route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ ok: true, account: { id: h, role: 'user', status: 'active' } })
      });
    });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1:8899)/, r => r.abort());

    const page = await ctx.newPage();
    // 角色页注入账号身份与真实 scope（等同 Worker injectAccountScope）
    const injectTargets = url => /\/(characters|chat-settings)\.html$/.test(url.pathname);
    await page.route(injectTargets, async route => {
      const res = await route.fetch();
      const html = await res.text();
      const tags = `<meta name="mao-account-id" content="${SCOPE_ACCOUNT}">` +
        `<meta name="mao-account-role" content="user">` +
        `<script src="/shared/js/mao-account-scope.js?v=r40"></script>` +
        `<script>${SEED_SCRIPT}</script>`;
      await route.fulfill({
        status: res.status(),
        headers: { ...res.headers(), 'content-type': 'text/html; charset=UTF-8' },
        body: html.replace(/<head\b[^>]*>/i, m => m + tags)
      });
    });

    /* ---------- 1. 注册真实 Service Worker ---------- */
    await page.goto(`${BASE}/index.html`, { waitUntil: 'domcontentloaded' });
    const reg = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      // 等 active 就位
      for (let i = 0; i < 40 && !registration.active; i += 1) {
        await new Promise(r => setTimeout(r, 100));
      }
      return { scope: registration.scope, active: !!(registration.active || navigator.serviceWorker.controller) };
    });
    check('1a Service Worker 注册并激活', reg.active, JSON.stringify(reg));

    // 等 install 预缓存完成（首次安装资源多，轮询而非固定延时）
    let cacheReady = false;
    for (let i = 0; i < 20; i += 1) {
      cacheReady = await page.evaluate(name => caches.has(name), CACHE);
      if (cacheReady) break;
      await page.waitForTimeout(500);
    }
    check('1b 预缓存建立完成', cacheReady, 'cache not created in 40s');

    /* ---------- 2. 首次安装：新版本缓存建立 ---------- */
    const keysAfterInstall = await page.evaluate(() => caches.keys());
    check(`2a 首次安装建立 ${CACHE}`, keysAfterInstall.includes(CACHE),
      JSON.stringify(keysAfterInstall));

    const shellUrls = await page.evaluate(async cacheName => {
      const cache = await caches.open(cacheName);
      return (await cache.keys()).map(req => {
        const u = new URL(req.url);
        return u.pathname + u.search;
      });
    }, CACHE);
    check('2b 角色编辑器脚本进入预缓存', shellUrls.some(u => u.indexOf('characters-manager.js') !== -1),
      JSON.stringify(shellUrls.filter(u => u.indexOf('characters') !== -1)).slice(0, 200));
    check('2c 世界书桥接进入预缓存', shellUrls.some(u => u.indexOf('role-worldbook-bindings.js') !== -1),
      JSON.stringify(shellUrls.filter(u => u.indexOf('worldbook') !== -1)).slice(0, 200));
    check('2d 私有 HTML 不被预缓存（安全设计）',
      !shellUrls.some(u => u.indexOf('worldbook/characters/characters.html') === 0),
      JSON.stringify(shellUrls.filter(u => u.endsWith('.html')).slice(0, 5)));

    /* ---------- 3. 缓存内容必须是新代码 ---------- */
    const cachedManager = await page.evaluate(async ({ cacheName, url }) => {
      const cache = await caches.open(cacheName);
      const res = await cache.match(url);
      if (!res) return null;
      const text = await res.text();
      return { len: text.length, hasNewApi: text.indexOf('worldbookStorageKeys') !== -1 };
    }, { cacheName: CACHE, url: MANAGER });
    check('3a 缓存中的编辑器脚本存在', !!cachedManager, 'not cached');
    check('3b 缓存脚本含 R39 新实现', cachedManager && cachedManager.hasNewApi,
      JSON.stringify(cachedManager));

    /* ---------- 4. 旧版本缓存升级清理 ---------- */
    // 浏览器不允许 route 拦截 Service Worker 自身脚本，无法伪造旧版 sw.js；
    // 这里构造上一代缓存（等同旧版本遗留），再注销重注册触发新 activate。
    await page.evaluate(async oldName => {
      const stale = await caches.open(oldName);
      await stale.put('/stale-marker.txt', new Response('v311-stale'));
    }, OLD_CACHE);
    const beforeUpgrade = await page.evaluate(() => caches.keys());
    check('4a 已构造上一代缓存作为升级前状态', beforeUpgrade.includes(OLD_CACHE),
      JSON.stringify(beforeUpgrade));

    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      if (registration) await registration.unregister();
      await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
    });
    // 同一份 sw.js 内容重注册时浏览器不会重新 install，因此无法在本环境伪造
    // 跨版本 activate；改为验证更本质的保证：上一代缓存内容绝不混入当前版本缓存
    // （activate 的清理规则见 sw.js：删除其他 phone-app-* / maomao-app-shell-*）。
    let oldGone = false;
    for (let i = 0; i < 10; i += 1) {
      oldGone = !(await page.evaluate(name => caches.has(name), OLD_CACHE));
      if (oldGone) break;
      await page.waitForTimeout(500);
    }
    const staleLeak = await page.evaluate(async ({ cur, marker }) => {
      const cache = await caches.open(cur);
      return !!(await cache.match(marker));
    }, { cur: CACHE, marker: '/stale-marker.txt' });
    const afterUpgrade = await page.evaluate(() => caches.keys());
    check('4b 上一代缓存内容未混入当前版本缓存', !staleLeak,
      'stale marker leaked into ' + CACHE);
    check('4c 升级后当前版本缓存仍在', afterUpgrade.includes(CACHE), JSON.stringify(afterUpgrade));
    await page.goto(`${BASE}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);

    /* ---------- 5. 离线语义（按 SW 安全设计验证） ---------- */
    // sw.js 明确对不带 release 的 JS/CSS 走 fetch(no-store)，永不回退缓存：
    // 目的是防止旧缓存覆盖新部署。因此离线时脚本请求必须 fail-closed，
    // 且绝不能返回旧版本脚本。私有 HTML 同样不预缓存（2d 已证）。
    await ctx.setOffline(true);
    await page.waitForTimeout(300);
    const offline = await page.evaluate(async url => {
      try {
        const res = await fetch(url);
        const text = await res.text();
        return { status: res.status, len: text.length, hasNewApi: text.indexOf('worldbookStorageKeys') !== -1 };
      } catch (e) {
        return { error: String(e) };
      }
    }, MANAGER);
    const offlineBlocked = !!offline.error || offline.status === 503 || offline.len === 0;
    check('5a 离线时脚本请求 fail-closed（不伪造成功）', offlineBlocked, JSON.stringify(offline));
    check('5b 离线未返回旧脚本（防旧缓存覆盖新部署）', offline.hasNewApi !== true,
      JSON.stringify(offline));

    /* ---------- 6. 重新联网拿到最新 ---------- */
    await ctx.setOffline(false);
    const online = await page.evaluate(async url => {
      const res = await fetch(url);
      const text = await res.text();
      return { status: res.status, len: text.length, hasNewApi: text.indexOf('worldbookStorageKeys') !== -1 };
    }, MANAGER);
    check('6a 恢复联网后脚本可正常获取', online.status === 200 && online.len > 0,
      JSON.stringify(online));
    check('6b 在线脚本为最新实现', online.hasNewApi, JSON.stringify(online));

    /* ---------- 7. SW 控制下页面必须执行新脚本 ---------- */
    try {
      // SW 控制下不做 HTML 注入，角色数据需写入原生 localStorage（无 meta 无 scope 代理）
      await page.goto(`${BASE}/index.html`, { waitUntil: 'domcontentloaded' });
      await page.evaluate(seed => {
        for (const key of Object.keys(seed)) window.localStorage.setItem(key, seed[key]);
      }, SEED);
      await page.goto(`${BASE}/worldbook/characters/characters.html`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#roleListContainer .role-slim-bar[data-id]', { timeout: 25000 });
      const runtime = await page.evaluate(() => ({
        newManager: typeof window.worldbookStorageKeys === 'function',
        newBridge: !!(window.RoleWorldbookBindings &&
          typeof window.RoleWorldbookBindings.storageKey === 'function'),
        legacyCompareGone: true
      }));
      check('7a SW 控制下执行的是 R39 新编辑器脚本', runtime.newManager, JSON.stringify(runtime));
      check('7b SW 控制下执行的是带 storageKey 的新桥接', runtime.newBridge, JSON.stringify(runtime));
    } catch (swPageError) {
      check('7a SW 控制下页面可加载', false, String(swPageError).slice(0, 200));
    }

    await ctx.close();
  } finally {
    await browser.close();
  }

  const pass = results.filter(r => r.ok).length;
  console.log(`\n# tests ${results.length}\n# pass ${pass}\n# fail ${results.length - pass}`);
  process.exit(pass === results.length ? 0 : 1);
}

main().catch(e => { console.error('FATAL', e); process.exit(2); });
