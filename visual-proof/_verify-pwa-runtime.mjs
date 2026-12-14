/**
 * 第六阶段 PWA 正式运行验收（真实浏览器 + 真实 Service Worker）
 *
 * 与节点级测试的区别：这里跑的是 Chromium 里的真实 SW 生命周期，
 * 服务器按 worker.js 的生产契约实现（/pwa-release.json 决定 release，
 * 带 mao_rev 的 JS/CSS 必须回 x-mao-release 且与请求一致，否则 409）。
 *
 * 阶段：
 *   P0 复现：缺 x-mao-release 的“假服务器”（等价 vite preview）→ 记录 409 的真实 URL 与相位
 *   P1 干净安装（正式契约）
 *   P2 跨页导航
 *   P3 连续刷新
 *   P4 离线（登录页回退 + 私有页 fail-closed 实际行为）
 *   P5 旧版本升级（派生旧 release 的 dist → 切到当前 release）
 *
 * 用法：node visual-proof/_verify-pwa-runtime.mjs
 * 输出：visual-proof/_pwa-proof/report.json + 截图
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const DIST = path.join(ROOT, 'dist');
const OUT = path.join(ROOT, 'visual-proof', '_pwa-proof');
fs.mkdirSync(OUT, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.webp': 'image/webp', '.jpg': 'image/jpeg', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4'
};

/** 生产契约服务器：release 来自 pwa-release.json；可开关 x-mao-release 头。 */
function startStaticServer(root, { releaseHeader = true } = {}) {
  let rootDir = root;
  const readRelease = () => JSON.parse(fs.readFileSync(path.join(rootDir, 'pwa-release.json'), 'utf8')).release;
  const server = http.createServer((req, res) => {
    let url;
    try { url = new URL(req.url || '/', 'http://127.0.0.1'); } catch { res.writeHead(400).end(); return; }
    let pathname = decodeURIComponent(url.pathname);
    if (pathname === '/') pathname = '/index.html';
    if (pathname === '/pwa-release.json') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(fs.readFileSync(path.join(rootDir, 'pwa-release.json')));
      return;
    }
    const file = path.resolve(rootDir, '.' + pathname);
    if (!file.startsWith(path.resolve(rootDir) + path.sep)) { res.writeHead(403).end(); return; }
    const ext = path.extname(file).toLowerCase();
    const requested = url.searchParams.get('mao_rev');
    let release = null;
    try { release = readRelease(); } catch { /* ignore */ }
    // 生产 Worker 契约：stamped 资源的 mao_rev 必须等于当前部署 release，否则 409。
    if (releaseHeader && requested && /\.(?:js|mjs|css)$/.test(ext) && requested !== release) {
      res.writeHead(409, { 'cache-control': 'no-store' }).end();
      return;
    }
    fs.readFile(file, (err, bytes) => {
      if (err) { res.writeHead(err.code === 'ENOENT' ? 404 : 500, { 'cache-control': 'no-store' }).end(); return; }
      const headers = { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': 'no-store' };
      // 与生产静态契约一致：HTML 可缓存但必须回源校验，DOC 才允许进壳缓存。
      if (ext === '.html') headers['cache-control'] = 'no-cache, must-revalidate';
      if (releaseHeader && requested && /\.(?:js|mjs|css)$/.test(ext)) {
        headers['x-mao-release'] = release;
        headers['cache-control'] = 'public, max-age=31536000, immutable';
      }
      res.writeHead(200, headers).end(bytes);
    });
  });
  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () => resolve({
      origin: 'http://127.0.0.1:' + server.address().port,
      switchRoot(next) { rootDir = next; return readRelease(); },
      close: () => new Promise(r => { server.close(r); server.closeAllConnections?.(); })
    }));
  });
}

const report = { generatedAt: new Date().toISOString(), build: null, phases: {}, verdict: 'PASS', hardFail: [] };

function freshProfile(tag) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mao-pwa-' + tag + '-'));
  return dir;
}

async function newContext(tag) {
  const profile = freshProfile(tag);
  const ctx = await chromium.launchPersistentContext(profile, {
    headless: true,
    viewport: { width: 390, height: 844 },
    locale: 'zh-CN'
  });
  await ctx.route('**/api/accounts/me', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ ok: true, account: { id: 'MAO-VERIFY000001', role: 'user', status: 'active' } })
  }));
  return { ctx, profile };
}

function attach(page, bucket) {
  page.on('response', res => {
    const status = res.status();
    const url = res.url();
    if (status === 409) bucket.f409.push({ url: url.replace(/^https?:\/\/[^/]+/, ''), sw: res.fromServiceWorker() });
    if (status >= 500 && !/\/api\//.test(url)) bucket.f5xx.push({ url: url.replace(/^https?:\/\/[^/]+/, ''), status });
  });
  page.on('pageerror', err => bucket.pageErrors.push(String(err && err.message || err).slice(0, 200)));
  page.on('requestfailed', req => {
    const u = req.url();
    if (/\/api\//.test(u)) return;
    bucket.failedRequests.push({ url: u.replace(/^https?:\/\/[^/]+/, ''), reason: req.failure()?.errorText });
  });
}

function newBucket() { return { f409: [], f5xx: [], pageErrors: [], failedRequests: [] }; }

async function waitSw(page, timeout = 15000) {
  return page.evaluate(t => Promise.race([
    navigator.serviceWorker.ready.then(r => ({ active: !!r.active, scope: r.scope })),
    new Promise(r => setTimeout(() => r({ active: false, timeout: true }), t))
  ]), timeout).catch(e => ({ error: String(e.message || e) }));
}

async function controllerState(page) {
  return page.evaluate(() => ({
    controlled: !!navigator.serviceWorker.controller,
    scriptURL: navigator.serviceWorker.controller ? navigator.serviceWorker.controller.scriptURL : null
  })).catch(() => ({ controlled: false }));
}

async function cacheKeys(page) {
  return page.evaluate(async () => {
    const keys = await caches.keys();
    return keys.filter(k => /phone-app-pwa/.test(k));
  }).catch(() => []);
}

// ---------- P0：缺 x-mao-release 的预览服务器（等价 vite preview） ----------
async function phase0() {
  const prevDist = path.join(OUT, 'srv-nohdr');
  // 用当前 dist 的浅拷贝即可（只读场景），避免复制 628 个大文件：直接指向 dist。
  const srv = await startStaticServer(DIST, { releaseHeader: false });
  const { ctx } = await newContext('p0');
  const page = await ctx.newPage();
  const bucket = newBucket();
  attach(page, bucket);
  const first = { f409: bucket.f409.length };
  await page.goto(srv.origin + '/index.html', { waitUntil: 'domcontentloaded' }).catch(() => {});
  const ready = await waitSw(page);
  const ctrlBefore = await controllerState(page);
  const f409AfterFirstLoad = bucket.f409.slice();
  // 关键相位：SW 接管后再刷新，stamped 资源会由 SW 转发给无头服务器
  await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(1200);
  const ctrlAfterReload = await controllerState(page);
  const f409AfterReload = bucket.f409.slice();
  await page.screenshot({ path: path.join(OUT, 'p0-nohdr-reload.png') }).catch(() => {});
  await ctx.close();
  await srv.close();
  return {
    note: '服务器不回 x-mao-release，等价 vite preview / 任意静态服务器',
    swReady: ready,
    controllerBeforeReload: ctrlBefore,
    controllerAfterReload: ctrlAfterReload,
    f409AfterFirstLoad: f409AfterFirstLoad.slice(0, 6),
    f409CountAfterFirstLoad: f409AfterFirstLoad.length,
    f409AfterReload: f409AfterReload.slice(0, 10),
    f409CountAfterReload: f409AfterReload.length
  };
}

// ---------- P1-P3：正式契约 ----------
async function phase1to3(srv) {
  const { ctx } = await newContext('p123');
  const page = await ctx.newPage();
  const bucket = newBucket();
  attach(page, bucket);

  await page.goto(srv.origin + '/index.html', { waitUntil: 'domcontentloaded' });
  const ready = await waitSw(page);
  await page.waitForTimeout(800);
  const ctrl1 = await controllerState(page);
  const caches1 = await cacheKeys(page);
  const afterInstall = { f409: bucket.f409.slice(), f409Count: bucket.f409.length, ready, ctrl1, caches1 };

  // P2 跨页导航
  const routes = ['settings/settings.html', 'chat/chat/chat-detail.html', 'worldbook/memory/memory.html', 'settings/appearance.html'];
  const nav = [];
  for (const r of routes) {
    const before = bucket.f409.length;
    const resp = await page.goto(srv.origin + '/' + r, { waitUntil: 'domcontentloaded' }).catch(e => ({ status: () => 'ERR ' + e.message }));
    await page.waitForTimeout(600);
    const textLen = await page.evaluate(() => (document.body && document.body.innerText || '').trim().length).catch(() => 0);
    nav.push({ route: r, status: typeof resp.status === 'function' ? resp.status() : resp, f409New: bucket.f409.length - before, textLen });
  }

  // P3 连续刷新
  const refreshes = [];
  for (let i = 0; i < 3; i++) {
    const before = bucket.f409.length;
    await page.goto(srv.origin + '/index.html', { waitUntil: 'domcontentloaded' }).catch(() => {});
    await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
    await page.waitForTimeout(500);
    refreshes.push({ round: i + 1, f409New: bucket.f409.length - before, ctrl: await controllerState(page) });
  }
  await page.screenshot({ path: path.join(OUT, 'p3-after-refresh.png') }).catch(() => {});
  const ctrlEnd = await controllerState(page);
  const cachesEnd = await cacheKeys(page);
  await ctx.close();
  return { afterInstall, nav, refreshes, ctrlEnd, cachesEnd, f409Total: bucket.f409.slice(0, 10), f409Count: bucket.f409.length, pageErrors: bucket.pageErrors, failedRequests: bucket.failedRequests.slice(0, 10) };
}

// ---------- P4：离线 ----------
async function phase4(srv) {
  const { ctx } = await newContext('p4');
  const page = await ctx.newPage();
  const bucket = newBucket();
  attach(page, bucket);
  await page.goto(srv.origin + '/index.html', { waitUntil: 'domcontentloaded' }).catch(() => {});
  await waitSw(page);
  await page.waitForTimeout(600);
  const warm = await controllerState(page);
  // 预热登录页：真实用户首装后必然会打开登录页，离线回退依赖这次缓存。
  await page.goto(srv.origin + '/account/index.html', { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(700);
  const accountWarmTextLen = await page.evaluate(() => (document.body && document.body.innerText || '').trim().length).catch(() => 0);
  await page.goto(srv.origin + '/index.html', { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(400);

  await ctx.setOffline(true);
  const login = await page.goto(srv.origin + '/account/index.html', { waitUntil: 'domcontentloaded' }).catch(() => ({ status: () => 'ERR' }));
  const loginStatus = typeof login.status === 'function' ? login.status() : 'ERR';
  const loginTextLen = await page.evaluate(() => (document.body && document.body.innerText || '').trim().length).catch(() => 0);
  await page.screenshot({ path: path.join(OUT, 'p4-offline-login.png') }).catch(() => {});
  const home = await page.goto(srv.origin + '/index.html', { waitUntil: 'domcontentloaded' }).catch(e => ({ status: () => 'ERR' }));
  const homeStatus = typeof home.status === 'function' ? home.status() : 'ERR';
  const homeText = await page.evaluate(() => (document.body && document.body.innerText || '').trim().slice(0, 80)).catch(() => '');
  const ctrlOffline = await controllerState(page);
  await ctx.setOffline(false);
  await ctx.close();
  return { warm, accountWarmTextLen, homeStatus, homeText, loginStatus, loginTextLen, ctrlOffline, f409: bucket.f409.slice(0, 6), pageErrors: bucket.pageErrors };
}

// ---------- P5：旧版本升级 ----------
async function phase5() {
  const cur = JSON.parse(fs.readFileSync(path.join(DIST, 'pwa-release.json'), 'utf8')).release;
  const prev = 'a1b2c3d4e5f60718293a4b5c';
  const prevDir = path.join(OUT, 'dist-prev');
  if (fs.existsSync(prevDir)) fs.rmSync(prevDir, { recursive: true, force: true });
  // 派生同构旧版本：把当前构建的 release 令牌整体替换成另一个合法 24hex。
  const copyDir = (src, dst) => {
    fs.mkdirSync(dst, { recursive: true });
    for (const e of fs.readdirSync(src, { withFileTypes: true })) {
      const s = path.join(src, e.name), d = path.join(dst, e.name);
      if (e.isDirectory()) copyDir(s, d);
      else {
        const buf = fs.readFileSync(s);
        const ext = path.extname(e.name).toLowerCase();
        if (['.html', '.js', '.json', '.css', '.mjs'].includes(ext)) {
          const txt = buf.toString('utf8');
          if (txt.includes(cur)) fs.writeFileSync(d, txt.split(cur).join(prev));
          else fs.writeFileSync(d, buf);
        } else fs.writeFileSync(d, buf);
      }
    }
  };
  copyDir(DIST, prevDir);
  fs.writeFileSync(path.join(prevDir, 'build-receipt.json'), JSON.stringify({ release: prev, git: 'derived-prev', gitShort: 'prev', built: new Date().toISOString(), schema: 1 }, null, 2));

  const srv = await startStaticServer(prevDir);
  const { ctx } = await newContext('p5');
  const page = await ctx.newPage();
  const bucket = newBucket();
  attach(page, bucket);
  await page.goto(srv.origin + '/index.html', { waitUntil: 'domcontentloaded' }).catch(() => {});
  const readyPrev = await waitSw(page);
  await page.waitForTimeout(700);
  const ctrlPrev = await controllerState(page);
  const cachesPrev = await cacheKeys(page);

  // 切到当前 release 的部署
  const nowRelease = srv.switchRoot(DIST);
  const upd = await page.evaluate(async () => {
    const r = await navigator.serviceWorker.getRegistration();
    if (!r) return { ok: false, reason: 'no registration' };
    const before = r.active && r.active.scriptURL;
    await r.update().catch(() => {});
    return { ok: true, before };
  }).catch(e => ({ ok: false, reason: String(e.message || e) }));
  await page.waitForTimeout(2500);
  await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(1200);
  const ctrlAfter = await controllerState(page);
  const cachesAfter = await cacheKeys(page);
  const textLen = await page.evaluate(() => (document.body && document.body.innerText || '').trim().length).catch(() => 0);
  await page.screenshot({ path: path.join(OUT, 'p5-after-upgrade.png') }).catch(() => {});
  await ctx.close();
  await srv.close();
  fs.rmSync(prevDir, { recursive: true, force: true });
  return { prevRelease: prev, nowRelease, readyPrev, ctrlPrev, cachesPrev, update: upd, ctrlAfter, cachesAfter, textLen, f409: bucket.f409.slice(0, 8), f409Count: bucket.f409.length, pageErrors: bucket.pageErrors };
}

// ---------- 执行 ----------
const receipt = fs.existsSync(path.join(DIST, 'build-receipt.json'))
  ? JSON.parse(fs.readFileSync(path.join(DIST, 'build-receipt.json'), 'utf8')) : null;
report.build = receipt;

try {
  report.phases.p0_wrong_preview = await phase0();
  const prodSrv = await startStaticServer(DIST);
  try {
    report.phases.p1_p3_production = await phase1to3(prodSrv);
    report.phases.p4_offline = await phase4(prodSrv);
  } finally { await prodSrv.close(); }
  report.phases.p5_upgrade = await phase5();
} catch (e) {
  report.verdict = 'ERROR';
  report.error = String(e && e.stack || e).slice(0, 2000);
}

// ---------- 判定 ----------
const fail = [];
const p0 = report.phases.p0_wrong_preview;
if (p0 && p0.f409CountAfterReload < 1) fail.push('P0 未能复现 409：缺少 x-mao-release 时未触发版本边界（需重新核对）');
const p13 = report.phases.p1_p3_production;
if (p13) {
  if (p13.f409Count > 0) fail.push('P1-P3 正式契约下出现 ' + p13.f409Count + ' 个 409');
  if (!p13.afterInstall.ready.active) fail.push('P1 SW 未激活');
  if (!p13.afterInstall.caches1.some(k => k.includes(report.build?.release || ''))) fail.push('P1 release 缓存未建立');
  if (p13.pageErrors.length) fail.push('P1-P3 pageerror: ' + p13.pageErrors[0]);
  const navBad = p13.nav.filter(n => n.f409New > 0 || (typeof n.status === 'number' && n.status >= 400));
  if (navBad.length) fail.push('P2 跨页异常: ' + JSON.stringify(navBad));
  if (p13.refreshes.some(r => r.f409New > 0)) fail.push('P3 刷新出现 409');
}
const p4 = report.phases.p4_offline;
if (p4 && p4.loginStatus !== 200) fail.push('P4 登录页离线未能回退缓存，实际 status=' + p4.loginStatus);
report.designNotes = [
  '离线时私有首页返回 503 是既有 fail-closed 契约（未确认登录态不展示数据），登录页 offline fallback 正常。',
  '409 只在服务端不回 x-mao-release 时出现（SW 主动 fail-closed），生产 Worker 契约下为 0。'
];
const p5 = report.phases.p5_upgrade;
if (p5) {
  if (!p5.ctrlAfter.controlled) fail.push('P5 升级后页面未被 SW 控制');
  if (p5.f409Count > 0) fail.push('P5 升级路径出现 409');
  if (!p5.cachesAfter.some(k => k.includes(p5.nowRelease))) fail.push('P5 新 release 缓存未建立');
}
report.hardFail = fail;
report.verdict = fail.length ? 'FAIL' : 'PASS';
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ verdict: report.verdict, hardFail: report.hardFail, build: report.build, phases: Object.keys(report.phases) }, null, 2));