/**
 * Real-browser regression: opening a call must show the requested mode's title
 * immediately, before connection or mode-switch events.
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

test('private video/voice and group calls initialize the correct title', async (t) => {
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

  async function openCall(id, mode) {
    await page.goto(`${origin}/chat/chat/chat-detail.html?id=${id}`, { waitUntil: 'load' });
    await page.waitForTimeout(1400);
    await page.locator('#plus-action-btn').click();
    await page.waitForTimeout(300);
    if (mode === 'group') {
      await page.locator('[data-plus-section="group"]').click();
      await page.waitForTimeout(300);
      await page.locator('[data-feat="group-call"]').first().click();
    } else if (mode === 'video') {
      await page.locator('[data-plus-section="more"]').click();
      await page.waitForTimeout(300);
      await page.locator('[data-feat="video"]').first().click();
    } else {
      await page.locator('[data-feat="voice"]').first().click();
    }
    await page.waitForTimeout(500);
    return page.evaluate(() => {
      const layer = document.querySelector('.maomao-call-layer');
      if (!layer) return null;
      return {
        title: layer.querySelector('[data-call-title]')?.textContent,
        aria: layer.getAttribute('aria-label'),
        switchLabel: layer.querySelector('[data-switch-label]')?.textContent,
        video: layer.classList.contains('is-video'),
        group: layer.classList.contains('is-group')
      };
    });
  }

  const video = await openCall('call-r1', 'video');
  assert.deepEqual(video, { title: '视频通话', aria: '视频通话', switchLabel: '切换语音', video: true, group: false });

  const voice = await openCall('call-r1', 'voice');
  assert.deepEqual(voice, { title: '语音通话', aria: '语音通话', switchLabel: '切换视频', video: false, group: false });

  const group = await openCall('g1', 'group');
  assert.deepEqual(group, { title: '群语音通话', aria: '群语音通话', switchLabel: '切换视频', video: false, group: true });

  assert.deepEqual(errors, [], 'no page errors');
});
