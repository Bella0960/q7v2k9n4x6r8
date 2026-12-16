import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const require = createRequire('D:/MAOMAO/worktrees/mao-cumulative-20261216/');
const { chromium } = require('playwright');
const { startPwaBuiltServer } = await import(pathToFileURL('D:/MAOMAO/worktrees/mao-cumulative-20261216/tests/helpers/pwa-built-server.mjs').href);

const ROOT = 'D:/MAOMAO/worktrees/mao-cumulative-20261216';
const OUT_DIR = 'D:/MAOMAO/cache/integration-20261216';
mkdirSync(OUT_DIR, { recursive: true });
const release = JSON.parse(readFileSync(`${ROOT}/dist/pwa-release.json`, 'utf8')).release;
const sw = readFileSync(`${ROOT}/dist/sw.js`, 'utf8');
const versionFiles = ['index.html','settings/settings.html','chat/chat/chat.html','chat/chat/chat-detail.html'].map(file => {
  const html = readFileSync(`${ROOT}/dist/${file}`, 'utf8');
  return {
    file,
    meta: html.includes(`name="mao-build-release" content="${release}"`),
    stamped: html.includes(`mao_rev=${release}`)
  };
});
const version = {
  release,
  swBuildRelease: sw.includes(`const BUILD_RELEASE = '${release}';`),
  swCacheName: sw.includes(`const CACHE_NAME = 'phone-app-pwa-v`) && sw.includes(release),
  files: versionFiles
};

const server = await startPwaBuiltServer({ root: `${ROOT}/dist`, port: 4398 });
const browser = await chromium.launch({ headless: true });
const result = {
  startedAt: new Date().toISOString(),
  origin: server.origin,
  release,
  version,
  weakNetwork: null,
  continuous: null,
  note: '本地静态资源弱网限速与短周期连续导航；不代表真实移动运营商、AI 流式接口或云端账号弱网。'
};
const routes = [
  '/index.html',
  '/chat/chat/chat.html',
  '/chat/chat/chat-detail.html?id=probe',
  '/settings/settings.html',
  '/forum/forum.html',
  '/diary/diary.html'
];
try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow'
  });
  const page = await context.newPage();
  const pageErrors = [];
  const failedRequests = [];
  const badResponses = [];
  page.on('pageerror', e => pageErrors.push({ stage: 'audit', message: e.message }));
  page.on('requestfailed', r => failedRequests.push({ url: r.url(), failure: r.failure()?.errorText || 'failed' }));
  page.on('response', r => { if (r.status() >= 500) badResponses.push({ url: r.url(), status: r.status() }); });

  await page.goto(server.origin + '/index.html', { waitUntil: 'load', timeout: 45000 });
  await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller), null, { timeout: 45000 });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  // 约 1.6 Mbps 下行 / 0.8 Mbps 上行，300ms RTT；仅作用于本次本地浏览器上下文。
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 300,
    downloadThroughput: 200 * 1024,
    uploadThroughput: 100 * 1024
  });
  const weak = [];
  for (const path of ['/index.html', '/settings/settings.html', '/chat/chat/chat.html']) {
    const t0 = Date.now();
    const resp = await page.goto(server.origin + path, { waitUntil: 'domcontentloaded', timeout: 45000 });
    weak.push({ path, status: resp?.status() ?? null, durationMs: Date.now() - t0 });
  }
  result.weakNetwork = { profile: 'latency300ms_down1.6Mbps_up0.8Mbps', navigations: weak };
  await page.screenshot({ path: `${OUT_DIR}/weak-settings.png`, fullPage: false });

  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const t0 = Date.now();
  const visits = [];
  for (let cycle = 1; cycle <= 3; cycle++) {
    for (const path of routes) {
      const start = Date.now();
      let status = null, error = null;
      try {
        const resp = await page.goto(server.origin + path, { waitUntil: 'domcontentloaded', timeout: 30000 });
        status = resp?.status() ?? null;
        await page.waitForTimeout(650);
      } catch (e) { error = e.message; }
      visits.push({ cycle, path, status, durationMs: Date.now() - start, error });
    }
  }
  // 保持同一页面与浏览器上下文存活 30 秒，观察延迟错误；不模拟后台保活。
  await page.goto(server.origin + '/index.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(30000);
  const swState = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    const cacheNames = await caches.keys();
    return {
      controller: navigator.serviceWorker.controller?.scriptURL || null,
      active: reg?.active?.scriptURL || null,
      state: reg?.active?.state || null,
      cacheNames
    };
  });
  result.continuous = {
    durationMs: Date.now() - t0,
    cycles: 3,
    dwellMs: 30000,
    visits,
    swState,
    pageErrors,
    failedRequests: failedRequests.slice(-50),
    badResponses
  };
  await context.close();
} finally {
  await browser.close();
  await server.close();
  result.finishedAt = new Date().toISOString();
  writeFileSync(`${OUT_DIR}/runtime-resilience.json`, JSON.stringify(result, null, 2), 'utf8');
  console.log(JSON.stringify({
    release: result.release,
    version: result.version,
    weak: result.weakNetwork?.navigations,
    continuousMs: result.continuous?.durationMs,
    errors: result.continuous?.pageErrors.length,
    failed: result.continuous?.failedRequests.length,
    bad: result.continuous?.badResponses.length,
    sw: result.continuous?.swState
  }, null, 2));
}
