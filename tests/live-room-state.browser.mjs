// 直播间关注/点赞状态按角色恢复的真实浏览器验收。
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';

const PORT = Number(process.env.LIVE_STATE_QA_PORT || 34934);
const base = process.env.BASE_URL || `http://127.0.0.1:${PORT}/`;
const origin = new URL(base).origin;
let server = null;
let browser = null;
const results = [];
const check = (name, ok, detail = '') => {
  results.push(Boolean(ok));
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` :: ${detail}` : ''}`);
};

try {
  if (!process.env.BASE_URL) {
    server = spawn(process.execPath, [
      new URL('../node_modules/vite/bin/vite.js', import.meta.url).pathname,
      '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'
    ], { stdio: 'ignore' });
    let ready = false;
    for (let i = 0; i < 90; i += 1) {
      if (server.exitCode !== null) throw new Error('vite exited');
      try {
        const response = await fetch(new URL('companion/live.html', base), { signal: AbortSignal.timeout(600) });
        if (response.ok) { ready = true; break; }
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    assert.ok(ready, 'local vite not ready');
  }

  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block'
  });
  await context.route('**/*', route => {
    if (route.request().url().startsWith(origin + '/')) route.continue();
    else route.abort();
  });
  await context.addInitScript(() => {
    localStorage.setItem('ai_custom_characters', JSON.stringify([
      { id: 'live-role-a', name: '主播A' },
      { id: 'live-role-b', name: '主播B' }
    ]));
    if (!localStorage.getItem('qa-live-state-seeded')) {
      localStorage.setItem('phone_current_contact', 'live-role-a');
      localStorage.removeItem('maomao_live_room_state_v1');
      localStorage.setItem('maomao_live_bg_v1', JSON.stringify({ type: 'preset', key: 'midnight' }));
      localStorage.setItem('qa-live-state-seeded', '1');
    }
  });

  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(new URL('companion/live.html', base).href, { waitUntil: 'domcontentloaded' });
  await page.locator('#followBtn').waitFor();

  assert.equal(await page.locator('#followBtn').textContent(), '+ 关注');
  assert.equal(await page.locator('#likeCount').textContent(), '0');
  await page.locator('#followBtn').click();
  await page.locator('#likeBtn').click();
  await page.locator('#likeBtn').click();
  await page.waitForFunction(() => document.getElementById('followBtn').textContent === '已关注');
  await page.waitForFunction(() => document.getElementById('likeCount').textContent === '2');

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#followBtn').waitFor();
  await page.waitForFunction(() => document.getElementById('followBtn').textContent === '已关注');
  await page.waitForFunction(() => document.getElementById('likeCount').textContent === '2');
  const persisted = await page.evaluate(() => localStorage.getItem('maomao_live_room_state_v1'));
  check('刷新后关注和点赞恢复', /live-role-a/.test(persisted) && /"followed":true/.test(persisted), persisted);

  const bg = await page.evaluate(() => getComputedStyle(document.querySelector('.live-room')).getPropertyValue('--stage-bg'));
  check('直播间背景继续恢复', /linear-gradient|radial-gradient/.test(bg), bg.slice(0, 80));

  await page.evaluate(() => localStorage.setItem('phone_current_contact', 'live-role-b'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#followBtn').waitFor();
  const isolated = await page.evaluate(() => ({
    follow: document.getElementById('followBtn').textContent,
    likes: document.getElementById('likeCount').textContent
  }));
  check('切换主播后状态隔离', isolated.follow === '+ 关注' && isolated.likes === '0', JSON.stringify(isolated));

  const overflow = [];
  for (const width of [360, 375, 390, 393, 412, 430, 600, 768]) {
    await page.setViewportSize({ width, height: width >= 600 ? 1024 : 844 });
    await page.waitForTimeout(80);
    const fit = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    if (fit[0] > fit[1] + 1) overflow.push([width, ...fit]);
  }
  check('八档宽度无横向溢出', overflow.length === 0, JSON.stringify(overflow));
  check('无未捕获 JS 错误', errors.length === 0, JSON.stringify(errors));

  await context.close();
} catch (error) {
  console.error('HARNESS ERROR', error);
  results.push(false);
} finally {
  await browser?.close();
  server?.kill('SIGTERM');
}

const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} live state checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
