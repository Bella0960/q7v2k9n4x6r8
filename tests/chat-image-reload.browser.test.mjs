/**
 * Real-browser regression: assetId-backed chat images must recover after reload
 * and after a full re-render, even though history rows are assembled in a
 * detached DocumentFragment before being mounted.
 *
 * Requires a built site and a local preview on PORT (default 34407).
 * Run: npm run build && node tests/chat-image-reload.browser.mjs
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { chromium } from 'playwright';

const PORT = Number(process.env.CHAT_IMAGE_QA_PORT || 34407);
const origin = process.env.CHAT_IMAGE_QA_ORIGIN || `http://127.0.0.1:${PORT}`;
const ownsServer = !process.env.CHAT_IMAGE_QA_ORIGIN;
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

let server;
let browser;

test('asset images survive reload and cached full re-render', async (t) => {
  if (ownsServer) {
    server = spawn(process.execPath, [
      'node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1',
      '--port', String(PORT), '--strictPort'
    ], { cwd: process.cwd(), stdio: 'ignore' });
    for (let i = 0; i < 100; i++) {
      if (server.exitCode !== null) assert.fail('vite preview exited early; run npm run build first');
      try {
        const res = await fetch(origin + '/chat/chat/chat.html');
        if (res.ok) break;
      } catch {}
      await new Promise(r => setTimeout(r, 150));
    }
  }
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    headless: true,
    args: ['--no-sandbox']
  });
  t.after(async () => {
    await browser?.close();
    if (ownsServer) server?.kill();
  });

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce'
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e).slice(0, 160)));
  // Never reach a real model/account endpoint from this local fixture.
  await page.route(/\/api\/|openai|deepseek|minimax|anthropic|chat\/completions/i, r => r.abort());

  await page.addInitScript(() => {
    localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'img-r1', name: '图片角色', avatar: '' }]));
    if (!sessionStorage.getItem('image-reload-seeded')) {
      sessionStorage.setItem('image-reload-seeded', '1');
      localStorage.setItem('chat_history_img-r1', JSON.stringify([]));
    }
  });

  await page.goto(origin + '/chat/chat/chat-detail.html?id=img-r1', { waitUntil: 'load' });
  await page.waitForTimeout(1500);

  // Upload through the real plus → privacy consent → file chooser path.
  await page.locator('#plus-action-btn').click();
  await page.waitForTimeout(300);
  await page.locator('[data-feat="img"]').first().click();
  await page.waitForTimeout(300);
  const chooserPromise = page.waitForEvent('filechooser');
  const consent = page.locator('#chatImagePrivacyContinue');
  if (await consent.count()) await consent.click();
  const chooser = await chooserPromise;
  await chooser.setFiles({ name: 'reload.png', mimeType: 'image/png', buffer: PNG });
  await page.waitForTimeout(3500);

  const blobImages = () => page.evaluate(() =>
    [...document.querySelectorAll('#chat-messages img.msg-media-img')]
      .filter(img => (img.getAttribute('src') || '').startsWith('blob:')).length
  );

  assert.equal(await blobImages(), 1, 'uploaded image is visible');

  // Cached URL + detached fragment: the exact regression path.
  await page.evaluate(() => {
    if (typeof renderAllMessages !== 'function') throw new Error('renderAllMessages unavailable');
    renderAllMessages();
  });
  await page.waitForTimeout(1000);
  assert.equal(await blobImages(), 1, 'cached image attaches during full re-render');

  // Fresh document: asynchronous IDB read + detached fragment.
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(3000);
  assert.equal(await blobImages(), 1, 'image restores after reload');
  const decoded = await page.evaluate(() => {
    const img = document.querySelector('#chat-messages img.msg-media-img');
    return img ? { complete: img.complete, naturalWidth: img.naturalWidth } : null;
  });
  assert.ok(decoded && decoded.complete && decoded.naturalWidth > 0,
    `restored image decodes: ${JSON.stringify(decoded)}`);

  // bfcache-like lifecycle: pagehide revokes URLs; persisted pageshow re-renders.
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  await page.waitForTimeout(150);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await page.waitForTimeout(2500);
  assert.equal(await blobImages(), 1, 'bfcache-style restore resolves a fresh object URL');
  assert.deepEqual(errors, [], 'no page errors');

  const stored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('chat_history_img-r1') || '[]')
  );
  const imageMessage = stored.find(m => m.type === 'image');
  assert.ok(imageMessage?.assetId && imageMessage?.mid, 'message keeps assetId and mid');
  assert.ok(!String(imageMessage.img || '').startsWith('data:'), 'no new base64 payload in chat history');
});
