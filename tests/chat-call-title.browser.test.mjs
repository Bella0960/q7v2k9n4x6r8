/**
 * Real-browser regression: the signed R21 call actions must enter the formal
 * single-role call pages with the requested title already visible, before any
 * connection/mode-switch event. Group conversations stay guarded in R21.
 *
 * Run after npm run build: node --test tests/chat-call-title.browser.test.mjs
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { chromium } from 'playwright';

const PORT = Number(process.env.CHAT_CALL_QA_PORT || 34408);
const origin = process.env.CHAT_CALL_QA_ORIGIN || `http://127.0.0.1:${PORT}`;
const ownsServer = !process.env.CHAT_CALL_QA_ORIGIN;
let server;
let browser;

test('private video/voice calls open the matching formal title in R21', async (t) => {
  if (ownsServer) {
    server = spawn(process.execPath, [
      'node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1',
      '--port', String(PORT), '--strictPort'
    ], { cwd: process.cwd(), stdio: 'ignore' });
    for (let i = 0; i < 100; i++) {
      if (server.exitCode !== null) assert.fail('vite preview exited early; run npm run build first');
      try { if ((await fetch(origin + '/chat/chat/chat.html')).ok) break; } catch {}
      await new Promise(r => setTimeout(r, 150));
    }
  }
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, headless: true, args: ['--no-sandbox'] });
  t.after(async () => { await browser?.close(); if (ownsServer) server?.kill(); });

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e).slice(0, 160)));
  await page.route(/\/api\/|openai|deepseek|minimax|anthropic|chat\/completions/i, r => r.abort());

  await page.addInitScript(() => {
    localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'call-r1', name: '通话角色', avatar: '' }]));
    localStorage.setItem('chat_history_call-r1', JSON.stringify([
      { role: 'assistant', type: 'text', text: '你好', time: Date.now() }
    ]));
    localStorage.setItem('phone_groups', JSON.stringify([{
      id: 'g1', name: '通话群', ownerId: '__user',
      members: [{ id: 'call-r1', name: '通话角色' }, { id: '__user', name: '我' }]
    }]));
    localStorage.setItem('chat_history_g1', JSON.stringify([]));
  });

  async function openR21(id) {
    await page.goto(`${origin}/chat/chat/chat-detail.html?id=${id}`, { waitUntil: 'load' });
    await page.waitForURL(url => url.pathname.endsWith('/chat/v21/r21.html') && url.searchParams.get('id') === id);
    await page.waitForFunction(id => window.MaoV21Chat?.current?.()?.id === id, id);
    await page.locator('#plusBtn').click();
    await page.locator('#matrix.active').waitFor({ state: 'visible' });
  }

  async function openCall(kind) {
    await openR21('call-r1');
    await page.locator('#matrixGrid button[onclick="matrixAction(6)"]').click();
    await page.locator('#overlay.active').waitFor({ state: 'visible' });
    await page.locator(`#overlayContent button[onclick*="startCall('${kind}')"]`).click();
    const path = kind === 'video' ? '/chat/call/video-call.html' : '/chat/call/voice-call.html';
    await page.waitForURL(url => url.pathname.endsWith(path) && url.searchParams.get('id') === 'call-r1' && url.searchParams.get('type') === kind);
    const title = kind === 'video' ? '视频通话' : '语音通话';
    const mainTitle = page.locator('#callRoot');
    await mainTitle.waitFor({ state: 'visible' });
    // The formal call page carries the mode in title/aria/type and shows the contact as its hero title.
    assert.equal(await page.title(), title);
    assert.equal(await mainTitle.getAttribute('aria-label'), title);
    assert.equal(await page.locator('body').getAttribute('data-call-type'), kind);
    assert.equal(await page.locator('#callTitle').innerText(), '通话角色');
    if (await page.locator('#callName').count()) assert.equal(await page.locator('#callName').innerText(), '通话角色');
    return { title, aria: await mainTitle.getAttribute('aria-label'), type: await page.locator('body').getAttribute('data-call-type') };
  }

  assert.deepEqual(await openCall('video'), { title: '视频通话', aria: '视频通话', type: 'video' });
  assert.deepEqual(await openCall('voice'), { title: '语音通话', aria: '语音通话', type: 'voice' });

  // R21 does not fake a group call from the one-to-one matrix; it keeps the signed guard.
  await openR21('g1');
  await page.locator('#matrixGrid button[onclick="matrixAction(6)"]').click();
  await page.locator('#overlay.active').waitFor({ state: 'visible' });
  await page.locator('#overlayContent button[onclick*="startCall(\'video\')"]').click();
  await page.waitForFunction(() => /请从单人角色对话发起通话/.test(document.body.innerText));
  assert.equal(new URL(page.url()).pathname.endsWith('/chat/v21/r21.html'), true, 'group call guard stays on R21');
  assert.equal(await page.locator('#callRoot').count(), 0);

  assert.deepEqual(errors, [], 'no page errors');
});