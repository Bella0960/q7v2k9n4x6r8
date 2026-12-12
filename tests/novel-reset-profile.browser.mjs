/**
 * APP-NOVEL-003: 小说工坊「恢复默认资料」真实浏览器验收
 * 存储拒写时不得丢掉未保存姓名/头像/旧持久化资料；恢复正常时默认资料仍可保存。
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const port = Number(process.env.NOVEL_RESET_QA_PORT || 4181);
const origin = 'http://127.0.0.1:' + port;
const url = origin + '/novel/novel-me.html';
const vite = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url));
const server = spawn(process.execPath,
  [vite, 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
  { stdio: 'ignore' });
let browser;
const KEY = 'maomao_novel_author_profile_v1';
try {
  let ready = false;
  for (let i = 0; i < 60; i++) {
    if (server.exitCode !== null) throw new Error('Vite preview exited');
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(500) });
      if (response.status === 200) { ready = true; break; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  assert.equal(ready, true, 'Vite preview must serve novel page');
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });

  for (const width of [375, 390, 430]) {
    const context = await browser.newContext({
      viewport: { width, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block'
    });
    try {
      await context.route('**/*', route => route.request().url().startsWith(origin + '/')
        ? route.continue() : route.abort());
      await context.addInitScript(key => {
        if (localStorage.getItem(key) === null) {
          localStorage.setItem(key, JSON.stringify({ name: '旧作者', avatar: '旧头', bio: '旧简介', dailyGoal: 2000 }));
        }
        window.__failProfileWrites = false;
        const original = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) {
          if (k === key && window.__failProfileWrites) throw new DOMException('QuotaExceededError', 'QuotaExceededError');
          return original.call(this, k, v);
        };
      }, KEY);
      const page = await context.newPage();
      const pageErrors = [];
      page.on('pageerror', error => pageErrors.push(error.message));
      const response = await page.goto(url, { waitUntil: 'domcontentloaded' });
      assert.equal(response.status(), 200);
      await page.locator('#authorName').waitFor();

      // 未保存编辑
      await page.locator('#authorName').fill('未保存作者');
      await page.locator('#avatarText').fill('新头');
      await page.evaluate(() => { window.__failProfileWrites = true; });
      await page.locator('#resetProfile').click();
      await page.waitForFunction(() => document.getElementById('saveState').textContent.includes('失败'));
      assert.equal(await page.locator('#authorName').inputValue(), '未保存作者', '拒写时不得丢失未保存姓名');
      assert.equal(await page.locator('#avatarText').inputValue(), '新头', '拒写时不得丢失未保存头像文字');
      assert.equal(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).name, KEY), '旧作者', '拒写时旧持久化资料必须保留');
      assert.ok((await page.locator('#saveState').textContent()).includes('恢复默认失败'));

      // 恢复正常后仍可恢复默认
      await page.evaluate(() => { window.__failProfileWrites = false; });
      await page.locator('#resetProfile').click();
      await page.waitForFunction(() => document.getElementById('saveState').textContent.includes('已恢复默认资料'));
      assert.equal(await page.locator('#authorName').inputValue(), '未命名作者');
      assert.equal(await page.locator('#avatarText').inputValue(), '写作');
      assert.equal(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).name, KEY), '未命名作者', '正常恢复必须持久化默认资料');
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('#authorName').waitFor();
      assert.equal(await page.locator('#authorName').inputValue(), '未命名作者', '刷新后默认资料应保持');

      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true,
        width + 'px 视口不得横向溢出');
      assert.deepEqual(pageErrors, [], '页面不得有未捕获异常');
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  server.kill('SIGTERM');
}
console.log('NOVEL_RESET_PROFILE_BROWSER_OK');
