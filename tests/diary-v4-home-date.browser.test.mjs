import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, sep, extname } from 'node:path';
import { chromium, webkit } from 'playwright';

// 日记实际入口（桌面磁贴 / 教程）是 diary/diary-v19-hidden-functions-v4.html，
// 其首页大日期原为原稿静态 24.10；应改为设备本地实际日期并跨日/月/年、回前台刷新。
// DIARY_TEST_ROOT 仅供独立候选目录本地验证时覆盖服务根；放进仓库 tests/ 后默认即仓库根。
const root = process.env.DIARY_TEST_ROOT || resolve(fileURLToPath(new URL('..', import.meta.url)));

const HISTORICAL = [
  { id: 'hist_latest', date: '2026-11-25', title: '旧页', content: '十一月的旧记录。', author: 'me', tags: [], createdAt: '2026-11-25T20:00:00+08:00', updatedAt: '2026-11-25T20:00:00+08:00' },
  { id: 'hist_old', date: '2025-01-02', title: '更旧', content: '去年的记录。', author: 'me', tags: [], createdAt: '2025-01-02T20:00:00+08:00', updatedAt: '2025-01-02T20:00:00+08:00' }
];

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf'
};

async function serve() {
  const server = createServer(async (req, res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      const path = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
      if (!path.startsWith(root + sep)) { res.writeHead(403).end(); return; }
      const data = await readFile(path);
      res.writeHead(200, { 'Content-Type': MIME[extname(path).toLowerCase()] || 'application/octet-stream' }).end(data);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { server, base: 'http://127.0.0.1:' + server.address().port };
}

// 从桌面磁贴点入日记（真实入口链），而不是直达日记页。
async function openDiaryFromDesktop(browser, base, { time, entries }) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    timezoneId: 'Asia/Shanghai'
  });
  const page = await context.newPage();
  await page.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.origin !== base) return route.abort();
    return route.continue();
  });
  await page.clock.install({ time: new Date(time) });
  await page.addInitScript(seed => {
    localStorage.setItem('char_peek_enabled', '0');
    localStorage.setItem('maomao_diary_entries_v1', JSON.stringify(seed));
  }, entries);
  await page.goto(base + '/index.html');
  const tile = page.locator('[data-drag="app_diary"]');
  await tile.waitFor({ state: 'attached' });
  assert.equal(await tile.getAttribute('data-href'), 'diary/diary-v19-hidden-functions-v4.html');
  await tile.scrollIntoViewIfNeeded().catch(() => {});
  await tile.click({ force: true });
  await page.waitForURL('**/diary/diary-v19-hidden-functions-v4.html');
  await page.waitForSelector('#p-diary .bigdate');
  await page.waitForFunction(() =>
    document.querySelector('script[data-maomao-diary-app]')?.dataset.started === '1');
  return { context, page };
}

const bigDate = page => page.evaluate(() => {
  const el = document.querySelector('#p-diary .bigdate');
  return el ? el.textContent.trim() : null;
});

for (const [name, launcher] of [['chromium', chromium], ['webkit', webkit]]) {
  test(`diary v4 home date follows device local date (${name})`, { timeout: 180000 }, async () => {
    const { server, base } = await serve();
    let browser;
    try {
      browser = await launcher.launch({
        headless: true, ...(name === 'chromium' ? { args: ['--no-sandbox'] } : {}),
        // 本机 WebKit 缺系统库时可指向用户态依赖构建；仓库 CI 不设此变量。
        ...(name === 'webkit' && process.env.DIARY_WEBKIT_EXECUTABLE
          ? { executablePath: process.env.DIARY_WEBKIT_EXECUTABLE } : {})
      });

      // 1) 桌面磁贴点入：有历史日记时首页仍是今天（2026-12-29），不是静态 24.10，
      //    且保留原稿 110px 版式。
      const { context, page } = await openDiaryFromDesktop(browser, base, {
        time: '2026-12-29T12:00:00+08:00', entries: HISTORICAL
      });
      assert.equal(await bigDate(page), '29.12', 'home big date is today, not static 24.10');
      assert.equal(await page.evaluate(() =>
        getComputedStyle(document.querySelector('#p-diary .bigdate')).fontSize), '110px');

      // 2) 回前台跨日更新：12-29 -> 12-30（visibilitychange / pageshow）。
      await page.clock.setFixedTime(new Date('2026-12-30T08:00:00+08:00'));
      await page.evaluate(() => {
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new Event('pageshow'));
      });
      await page.waitForFunction(() =>
        document.querySelector('#p-diary .bigdate')?.textContent.trim() === '30.12');

      // 3) 页面开着跨月+跨年：2026-12-30 -> 2027-01-01，无需重新进入。
      await page.clock.setSystemTime(new Date('2027-01-01T00:00:05+08:00'));
      await page.clock.runFor(61000);
      await page.waitForFunction(() =>
        document.querySelector('#p-diary .bigdate')?.textContent.trim() === '01.01');

      // 4) 历史日记原日期不变：存储未改，点片段进阅读页仍是 25.11。
      const stored = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('maomao_diary_entries_v1')));
      assert.deepEqual(stored.map(e => [e.id, e.date]),
        [['hist_latest', '2026-11-25'], ['hist_old', '2025-01-02']]);
      await page.locator('[data-home-read="hist_latest"]').first().click();
      await page.waitForSelector('#p-diaryRead.active .read-head strong');
      assert.equal((await page.locator('#p-diaryRead .read-head strong').textContent()).trim(), '25.11');
      await context.close();

      // 5) 无日记时也是今天，且保留原稿两位补零版式（03.02）；大日期点开日历仍可用。
      const empty = await openDiaryFromDesktop(browser, base, {
        time: '2027-02-03T09:00:00+08:00', entries: []
      });
      assert.equal(await bigDate(empty.page), '03.02');
      await empty.page.locator('#p-diary .bigdate').click();
      await empty.page.waitForSelector('#diary-layer.open .d-cal');
      await empty.context.close();
    } finally {
      if (browser) await browser.close();
      server.close();
    }
  });
}
