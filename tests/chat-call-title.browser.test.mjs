/**
 * Real-browser regression: the signed R21 call actions must enter the formal
 * single-role call pages with the requested title already visible, before any
 * connection/mode-switch event. Formal group calls use the group overlay,
 * while missing or unauthenticated groups remain guarded.
 *
 * Run after npm run build: node --test tests/chat-call-title.browser.test.mjs
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { chromium, webkit } from 'playwright';

const PORT = Number(process.env.CHAT_CALL_QA_PORT || 34408);
const origin = process.env.CHAT_CALL_QA_ORIGIN || `http://127.0.0.1:${PORT}`;
const ownsServer = !process.env.CHAT_CALL_QA_ORIGIN;
let server;
let browser;

test('private and authorized group calls open matching formal titles in R21', async (t) => {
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
  browser = await (process.env.ENGINE === 'webkit' ? webkit.launch() : chromium.launch({ executablePath: process.env.CHROMIUM_PATH, headless: true, args: ['--no-sandbox'] }));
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
      avatar: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      members: [{ id: 'call-r1', name: '通话角色' }, { id: '__user', name: '我' }]
    }]));
    localStorage.setItem('chat_history_g1', JSON.stringify([]));
    // Seed an unrelated, synthetic regular account's physical namespace.
    const prefix = '__mao_account_v1__MAO-TESTGATE000001__';
    for (const key of ['ai_custom_characters', 'phone_groups', 'chat_history_call-r1', 'chat_history_g1']) {
      if (localStorage.getItem(prefix + key) === null) {
        localStorage.setItem(prefix + key, localStorage.getItem(key));
      }
    }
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

  async function tapGroupCall() {
    await page.locator('#matrixGrid button[onclick="matrixAction(6)"]').click();
  }

  // A group without the formal authenticated scope cannot enter a call.
  await openR21('g1');
  await tapGroupCall();
  await page.waitForFunction(() => /当前群通话暂不可用/.test(document.body.innerText));
  assert.equal(new URL(page.url()).pathname.endsWith('/chat/v21/r21.html'), true);
  assert.equal(await page.locator('#callRoot, .maomao-call-layer').count(), 0);

  // Vite preview has no Worker-injected scope. Reproduce that HTTP boundary
  // with a synthetic account and the real scope script, never a fake call API.
  const account = { id: 'MAO-TESTGATE000001', role: 'user', status: 'active' };
  await page.route('**/api/accounts/me', r => r.fulfill({ json: { ok: true, account } }));
  await page.route('**/chat/v21/r21.html?**', async r => {
    const response = await r.fetch();
    const body = (await response.text()).replace(/<head[^>]*>/i, head => head +
      `<meta name="mao-account-id" content="${account.id}"><meta name="mao-account-role" content="${account.role}"><script src="/shared/js/mao-account-scope.js"></script>`);
    await r.fulfill({ response, body });
  });
  await openR21('g1');
  await page.waitForFunction(account => window.MaoV21Chat?.callAccountId() === account, account.id);
  await tapGroupCall();
  const layer = page.locator('.maomao-call-layer.is-group');
  await layer.waitFor({ state: 'visible' });
  assert.equal(await layer.getAttribute('aria-label'), '群语音通话');
  assert.equal(await layer.locator('[data-call-title]').innerText(), '群语音通话');
  assert.equal(await layer.locator('[data-role-name]').textContent(), '通话群');
  assert.equal(await layer.locator('[data-group-header-avatar] img').getAttribute('src'),
    await page.evaluate(() => JSON.parse(localStorage.getItem('phone_groups'))[0].avatar));
  assert.equal(await layer.locator('[data-participant-id="call-r1"] .maomao-call-group-name').innerText(), '通话角色');
  assert.equal(await layer.locator('[data-participant-id="__self__"]').count(), 1);
  assert.equal(await layer.locator('[data-participant-id]').count(), 2);
  assert.equal(await page.locator('#callRoot').count(), 0);
  assert.equal(new URL(page.url()).pathname.endsWith('/chat/v21/r21.html'), true);
  await layer.locator('[data-call-action="switch-mode"]').click();
  assert.equal(await layer.getAttribute('aria-label'), '群视频通话');
  assert.equal(await layer.locator('[data-call-title]').innerText(), '群视频通话');
  assert.equal(await layer.locator('[data-participant-id]').count(), 2);
  assert.equal(await layer.locator('[data-switch-label]').innerText(), '切换语音');
  await layer.locator('[data-call-action="end"]').click();
  await layer.waitFor({ state: 'detached' });
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('chat_history_g1') || '[]')
    .filter(m => m.type === 'call' && m.call?.group).length === 1);
  const receipt = await page.evaluate(() => JSON.parse(localStorage.getItem('chat_history_g1')).find(m => m.type === 'call'));
  assert.equal(receipt.callId, receipt.mid);
  assert.equal(receipt.call.participantCount, 2);
  assert.equal(receipt.call.type, 'video');
  assert.equal(receipt.call.title, '群视频通话');
  assert.ok(receipt.call.participants.includes('通话角色'));
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('chat_history_call-r1')).filter(m => m.type === 'call').length), 0);

  // Deleted/unknown group identity must never route to a private call or save a receipt.
  await page.evaluate(() => localStorage.setItem('phone_groups', '[]'));
  await page.locator('#plusBtn').click();
  await page.locator('#matrix.active').waitFor({state: 'visible'});
  await tapGroupCall();
  await page.waitForFunction(() => /当前群通话暂不可用/.test(document.body.innerText));
  assert.equal(await page.locator('#callRoot, .maomao-call-layer').count(), 0);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('chat_history_g1')).filter(m => m.type === 'call').length), 1);

  assert.deepEqual(errors, [], 'no page errors');
});
