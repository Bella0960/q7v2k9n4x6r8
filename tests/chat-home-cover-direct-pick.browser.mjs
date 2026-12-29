/**
 * 聊天封面直接选图真实浏览器回归（Chromium + WebKit 双内核）。
 *
 * 覆盖：未自定义灰底（首帧不闪演示图）、已存保留（预设/http/用户照片，
 * 横幅与抽屉墙纸同步）、点击横幅/抽屉直达系统选图且取消不变、
 * 选图落盘并重载保留、双账号隔离（同一浏览器上下文、真实 account-scope
 * 命名空间）。只用合成账号与本地静态服务，不连生产。
 *
 * 运行：node tests/chat-home-cover-direct-pick.browser.mjs
 * 可选：MAO_COVER_ENGINES=chromium 只跑单内核（默认 chromium,webkit）。
 */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium, webkit, devices} from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ACCOUNT_A = 'MAO-COVERSYNTHA001';
const ACCOUNT_B = 'MAO-COVERSYNTHB001';
const MIME = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.ico': 'image/x-icon'};

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname === '/api/accounts/me') {
    const id = req.headers['x-mao-account-context'] || ACCOUNT_A;
    res.writeHead(200, {'content-type': 'application/json', 'cache-control': 'no-store'});
    res.end(JSON.stringify({ok: true, account: {id, role: 'user', status: 'active'}}));
    return;
  }
  const file = path.resolve(root, '.' + decodeURIComponent(url.pathname));
  if (!file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
  try {
    let body = await readFile(file);
    if (url.pathname === '/chat/v21/home.html') {
      // 复刻 Worker 注入：账号 meta + account-scope 在所有应用脚本前执行。
      const account = url.searchParams.get('mao_account') || ACCOUNT_A;
      const tags = `<meta name="mao-account-id" content="${account}">` +
        '<meta name="mao-account-role" content="user">' +
        '<script src="/shared/js/mao-account-scope.js" data-mao-account-scope></script>';
      body = Buffer.from(body.toString('utf8').replace(/<head\b[^>]*>/i, m => m + tags));
    }
    res.writeHead(200, {'content-type': MIME[path.extname(file)] || 'application/octet-stream',
      'cache-control': 'no-store'});
    res.end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const origin = 'http://127.0.0.1:' + server.address().port;
const homeUrl = account => `${origin}/chat/v21/home.html?mao_account=${account}`;
// 1x1 红色 PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
  'base64');

async function coverState(page) {
  return page.evaluate(() => {
    const hc = document.getElementById('homeCover');
    const dw = document.getElementById('drawerWallPhoto');
    const cs = hc ? getComputedStyle(hc) : null;
    return {
      cover: window.__MAO_V21_STATE__?.cover ?? null,
      cls: hc?.className || '',
      bg: cs?.backgroundImage || '',
      bgColor: cs?.backgroundColor || '',
      drawerBg: dw ? getComputedStyle(dw).backgroundImage : '',
      drawerColor: dw ? getComputedStyle(dw).backgroundColor : '',
      saved: localStorage.getItem('chat_list_cover_v1'),
      overlayGrid: !!document.querySelector('.cover-grid'),
    };
  });
}

async function runEngine(name, launcher, device) {
  const browser = await launcher.launch(name === 'chromium' ? {args: ['--no-sandbox']} : {});
  const results = [];
  const check = (label, fn) => { fn(); results.push(label); };
  try {
    const ctx = await browser.newContext({...device, viewport: {width: 390, height: 844},
      serviceWorkers: 'block', reducedMotion: 'reduce'});
    await ctx.route('**/*', r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
    const page = await ctx.newPage();
    page.setDefaultTimeout(20000);
    // 首帧采样：记录每一帧横幅的类名/背景，断言从未出现演示图。
    await page.addInitScript(() => {
      window.__coverFrames = [];
      const sample = () => {
        const hc = document.getElementById('homeCover');
        if (hc) window.__coverFrames.push(hc.className + '|' + getComputedStyle(hc).backgroundImage);
        if (window.__coverFrames.length < 240) requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    });

    // 1) 未自定义：灰 #dedede，首帧不闪演示图，抽屉同步灰
    await page.goto(homeUrl(ACCOUNT_A));
    await page.waitForSelector('#homeCover');
    await page.waitForTimeout(600);
    let st = await coverState(page);
    const frames = await page.evaluate(() => window.__coverFrames);
    check('uncustomized-grey', () => {
      assert.equal(st.cover, '');
      assert.doesNotMatch(st.cls, /snow|forest|ridge/);
      assert.equal(st.bg, 'none');
      assert.equal(st.bgColor, 'rgb(222, 222, 222)');
      assert.equal(st.drawerBg, 'none');
      assert.equal(st.drawerColor, 'rgb(222, 222, 222)');
      assert.ok(frames.length > 0, 'frames sampled');
      for (const f of frames) assert.doesNotMatch(f, /snow|forest|ridge|r21-/);
    });

    // 2) 已存保留：预设 / http（资料）/ 用户照片，横幅+抽屉同步
    await page.evaluate(() => localStorage.setItem('chat_list_cover_v1', 'forest'));
    await page.reload(); await page.waitForTimeout(500);
    st = await coverState(page);
    check('saved-preset-kept', () => {
      assert.match(st.bg, /r21-forest/);
      assert.equal(st.drawerBg, st.bg);
    });
    await page.evaluate(originUrl => {
      localStorage.removeItem('chat_list_cover_v1');
      localStorage.setItem('myProfile', JSON.stringify({cover: originUrl + '/chat/chat/assets/r21-ridge.jpg'}));
    }, origin);
    await page.reload(); await page.waitForTimeout(500);
    st = await coverState(page);
    check('http-cover-kept', () => {
      assert.match(st.bg, /r21-ridge\.jpg/);
      assert.equal(st.drawerBg, st.bg);
      assert.match(st.cover, /^http:\/\//);
    });
    await page.evaluate(() => {
      localStorage.removeItem('myProfile');
      localStorage.setItem('chat_list_cover_v1',
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==');
    });
    await page.reload(); await page.waitForTimeout(500);
    st = await coverState(page);
    check('saved-photo-kept', () => {
      assert.match(st.bg, /data:image\/png/);
      assert.equal(st.drawerBg, st.bg);
    });

    // 3) 点击横幅直达系统选图（无预设网格），取消不变；抽屉墙纸同样
    const before = st;
    let chooserPromise = page.waitForEvent('filechooser');
    await page.locator('.homebanner').click();
    let chooser = await chooserPromise;
    check('banner-direct-picker', () => assert.ok(chooser));
    st = await coverState(page);
    assert.equal(st.overlayGrid, false);
    await page.evaluate(() => {
      document.getElementById('v21HomeCoverInput')?.dispatchEvent(new Event('cancel'));
    });
    await page.waitForTimeout(200);
    st = await coverState(page);
    check('cancel-unchanged', () => {
      assert.equal(st.cover, before.cover);
      assert.equal(st.bg, before.bg);
      assert.equal(st.drawerBg, before.drawerBg);
      assert.equal(st.saved, before.saved);
    });
    chooserPromise = page.waitForEvent('filechooser');
    await page.evaluate(() => document.querySelector('.drawer-wall').click());
    chooser = await chooserPromise;
    check('drawer-direct-picker', () => assert.ok(chooser));
    await page.evaluate(() => {
      document.getElementById('v21HomeCoverInput')?.dispatchEvent(new Event('cancel'));
    });

    // 4) 选图落盘：横幅+抽屉同步更新，重载保留
    chooserPromise = page.waitForEvent('filechooser');
    await page.locator('.homebanner').click();
    chooser = await chooserPromise;
    await chooser.setFiles({name: 'cover.png', mimeType: 'image/png', buffer: PNG});
    await page.waitForFunction(() =>
      (localStorage.getItem('chat_list_cover_v1') || '').startsWith('data:image/jpeg'));
    st = await coverState(page);
    const pickedSaved = st.saved;
    check('pick-persisted', () => {
      assert.match(st.bg, /data:image\/jpeg/);
      assert.equal(st.drawerBg, st.bg);
    });
    await page.reload(); await page.waitForTimeout(500);
    st = await coverState(page);
    check('pick-survives-reload', () => {
      assert.equal(st.saved, pickedSaved);
      assert.match(st.bg, /data:image\/jpeg/);
      assert.equal(st.drawerBg, st.bg);
    });

    // 5) 双账号隔离：同上下文切 B 账号应为灰底，B 的选择不串回 A
    await page.goto(homeUrl(ACCOUNT_B));
    await page.waitForSelector('#homeCover');
    await page.waitForTimeout(600);
    st = await coverState(page);
    check('account-b-isolated-grey', () => {
      assert.equal(st.cover, '');
      assert.equal(st.bg, 'none');
      assert.equal(st.saved, null);
    });
    await page.evaluate(() => localStorage.setItem('chat_list_cover_v1', 'ridge'));
    await page.reload(); await page.waitForTimeout(500);
    st = await coverState(page);
    check('account-b-own-cover', () => assert.match(st.bg, /r21-ridge/));
    await page.goto(homeUrl(ACCOUNT_A));
    await page.waitForSelector('#homeCover');
    await page.waitForTimeout(600);
    st = await coverState(page);
    check('account-a-unchanged-by-b', () => {
      assert.equal(st.saved, pickedSaved);
      assert.match(st.bg, /data:image\/jpeg/);
    });
    await ctx.close();
  } finally {
    await browser.close();
  }
  console.log(`${name}: PASS ${results.length} checks (${results.join(', ')})`);
  return results.length;
}

const engines = (process.env.MAO_COVER_ENGINES || 'chromium,webkit').split(',').map(s => s.trim());
let total = 0;
try {
  for (const name of engines) {
    if (name === 'chromium') total += await runEngine('chromium', chromium, devices['Pixel 7']);
    else if (name === 'webkit') total += await runEngine('webkit', webkit, devices['iPhone 13']);
    else throw new Error('unknown engine ' + name);
  }
  console.log(`chat-home-cover-direct-pick browser: PASS ${total} checks, engines=${engines.join('+')}`);
} finally {
  server.close();
}
