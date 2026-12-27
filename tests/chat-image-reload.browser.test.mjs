/**
 * Real-browser regression for the signed R21 attachment contract:
 * a selected image is compressed into a bounded local data URL and persisted
 * through the formal chat runtime, then survives reload and a full re-render;
 * a local file is stored once and restores as a byte-identical browser download.
 *
 * Requires a built site and a local preview on PORT (default 34407).
 * Run: npm run build && node --test tests/chat-image-reload.browser.test.mjs
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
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

test('R21 image survives reload/re-render and file restores as an identical download', async (t) => {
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
  await page.waitForURL(url => url.pathname.endsWith('/chat/v21/r21.html') && url.searchParams.get('id') === 'img-r1');
  await page.waitForFunction(() => window.MaoV21Chat?.current?.()?.id === 'img-r1');
  assert.equal(await page.locator('#chatStream .msg').count(), 0);

  // Real plus → PHOTO → browser file chooser path.
  await page.locator('#plusBtn').click();
  await page.locator('#matrix.active').waitFor({ state: 'visible' });
  const chooserPromise = page.waitForEvent('filechooser');
  await page.locator('#matrixGrid button[onclick="matrixAction(0)"]').click();
  const chooser = await chooserPromise;
  await chooser.setFiles({ name: 'reload.png', mimeType: 'image/png', buffer: PNG });
  const imageMessage = page.locator('#chatStream .msg .paperpic .photo');
  await imageMessage.waitFor({ state: 'visible' });
  assert.equal(await imageMessage.count(), 1, 'uploaded image renders immediately');
  const imageState = await imageMessage.evaluate(async el => {
    const raw = el.style.backgroundImage || '';
    const src = (raw.match(/url\(["']?([^"')]+)["']?\)/) || [])[1] || raw;
    const probe = new Image();
    const decoded = await new Promise(resolve => {
      probe.onload = () => resolve({ complete: true, width: probe.naturalWidth });
      probe.onerror = () => resolve({ complete: false, width: 0 });
      probe.src = src;
    });
    return { src, ...decoded };
  });
  assert.ok(imageState.src.startsWith('data:image/jpeg;base64,'), 'R21 compresses the chosen image into a bounded data URL');
  assert.equal(imageState.complete, true);
  assert.ok(imageState.width > 0, 'persisted image decodes');
  const storedImage = await page.evaluate(() => JSON.parse(localStorage.getItem('chat_history_img-r1') || '[]')[0]);
  assert.equal(storedImage?.type, 'image');
  assert.ok(storedImage?.mid, 'image message keeps a formal mid');
  assert.ok(storedImage?.photo?.startsWith('data:image/jpeg;base64,'), 'image is persisted through runtime');
  assert.ok(!JSON.stringify(storedImage).includes('blob:'), 'no stale blob URL is written');

  await page.reload({ waitUntil: 'load' });
  await page.waitForURL(url => url.pathname.endsWith('/chat/v21/r21.html'));
  await page.waitForFunction(() => window.MaoV21Chat?.current?.()?.id === 'img-r1');
  await imageMessage.waitFor({ state: 'visible' });
  const restored = await imageMessage.evaluate(async el => {
    const raw = el.style.backgroundImage || '';
    const src = (raw.match(/url\(["']?([^"')]+)["']?\)/) || [])[1] || raw;
    const probe = new Image();
    const decoded = await new Promise(resolve => {
      probe.onload = () => resolve({ complete: true, width: probe.naturalWidth });
      probe.onerror = () => resolve({ complete: false, width: 0 });
      probe.src = src;
    });
    return { src, ...decoded };
  });
  assert.equal(restored.src, storedImage.photo, 'reloaded image resolves the same durable payload');
  assert.equal(restored.complete, true);
  assert.ok(restored.width > 0, 'reloaded image decodes');

  // Full re-render path must reuse the same durable image record.
  await page.evaluate(() => window.renderChat());
  await imageMessage.waitFor({ state: 'visible' });
  assert.equal(await page.locator('#chatStream .msg').count(), 1, 're-render keeps one message, not a duplicate');

  // Real document upload, formal persistence, reload, and actual browser download.
  const bytes = Buffer.from('V19 file archive fixture\n档案内容', 'utf8');
  await page.locator('#plusBtn').click();
  await page.locator('#matrix.active').waitFor({ state: 'visible' });
  await page.locator('#matrixExtra .folder-head').first().click();
  await page.locator('#matrixExtra button[onclick="matrixAction(2)"]').click();
  await page.locator('#overlay.active').waitFor({ state: 'visible' });
  const fileChooserPromise = page.waitForEvent('filechooser');
  await page.locator('#overlayContent button[onclick="window.v21PickLocalFile()"]').click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles({ name: 'archive-fixture.txt', mimeType: 'text/plain', buffer: bytes });
  const ticket = page.locator('#chatStream .ticket.file-ticket');
  await ticket.waitFor({ state: 'visible' });
  assert.match(await ticket.innerText(), /FILE ARCHIVE/);
  assert.match(await ticket.innerText(), /archive-fixture\.txt/);
  const storedFile = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('chat_history_img-r1') || '[]').find(m => m.type === 'file'));
  assert.ok(storedFile?.mid, 'file message keeps a formal mid');
  assert.deepEqual({ name: storedFile.file.name, size: storedFile.file.size, kind: storedFile.file.kind },
    { name: 'archive-fixture.txt', size: bytes.length, kind: 'TXT' });
  assert.equal(storedFile.file.created, false);
  assert.match(storedFile.file.url, /^data:text\/plain;base64,/);
  assert.deepEqual(Buffer.from(storedFile.file.url.split(',')[1], 'base64'), bytes);

  await page.reload({ waitUntil: 'load' });
  await page.waitForURL(url => url.pathname.endsWith('/chat/v21/r21.html'));
  await page.waitForFunction(() => window.MaoV21Chat?.current?.()?.id === 'img-r1');
  await ticket.waitFor({ state: 'visible' });
  await ticket.click();
  await page.locator('#overlay.active .chat-file-download').waitFor({ state: 'visible' });
  const downloading = page.waitForEvent('download');
  await page.locator('#overlay.active .chat-file-download').click();
  const download = await downloading;
  assert.equal(download.suggestedFilename(), 'archive-fixture.txt');
  assert.deepEqual(await readFile(await download.path()), bytes, 'restored file must be byte-identical');
  await page.keyboard.press('Escape');
  await page.locator('#overlay').waitFor({ state: 'hidden' });
  assert.deepEqual(errors, [], 'no page errors');
});