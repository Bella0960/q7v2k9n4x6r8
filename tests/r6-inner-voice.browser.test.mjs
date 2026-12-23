// 第六轮 P0-12/P0-13：真实生成心声、解析、落库、单聊角色头像点击与逐字解密。
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const MOCK = 'https://mock-maomao.test/v1';
const sseFor = text => String(text).match(/[\s\S]{1,9}/g).map(p => 'data: ' + JSON.stringify({ choices: [{ delta: { content: p } }] }) + '\n\n').join('') + 'data: [DONE]\n\n';
const server = await startPwaBuiltServer({ root: 'dist' });
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const requests = [];
  let nonstreamReply = '';
  await context.route(MOCK + '/**', async route => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' } });
    let body = {};
    try { body = JSON.parse(req.postData() || '{}'); } catch (_) {}
    requests.push(body);
    const all = String(JSON.stringify(body.messages || []));
    const isThird = /第三轮/.test(all);
    const isSecond = /第二轮/.test(all);
    const content = isThird
      ? JSON.stringify({ text: 'JSON正文。', innerVoice: 'JSON隐藏心声' })
      : isSecond
        ? JSON.stringify({ text: '非流式正文。', innerVoice: '非流式心声' })
        : '第一句。\n\n第二句。\n[心声:第一轮隐藏心声]';
    if (body.stream === false) {
      nonstreamReply = content;
      return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' }, body: JSON.stringify({ choices: [{ message: { content } }] }) });
    }
    return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/event-stream' }, body: sseFor(content) });
  });
  await context.route('**/api/accounts/me', route => route.fulfill({ json: { ok: true, account: { id: 'MAO-FOUNDER000001', role: 'super_admin', status: 'active' } } }));
  await context.addInitScript(() => {
    if (localStorage.getItem('__r6_heart_seeded')) return;
    localStorage.setItem('__r6_heart_seeded', '1');
    localStorage.setItem('myProfile', JSON.stringify({ nickname: '心声测试用户', avatar: '' }));
    localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'A', name: '林深', persona: '安静细心，喜欢在雨夜读书', signature: '慢慢说', createdAt: 1 }]));
    const now = Date.now();
    localStorage.setItem('chat_history_A', JSON.stringify([
      { mid: 'legacy-no-heart', role: 'assistant', from: 'them', type: 'text', text: '旧消息没有心声。', time: now - 60000 }
    ]));
    localStorage.setItem('v21_chat_settings_A', JSON.stringify({ chatPortraits: { role: true, self: true }, chatAvatar: true }));
    localStorage.setItem('api_profiles_v1', JSON.stringify([{ id: 'p1', name: 'mock', provider: 'custom', baseUrl: 'https://mock-maomao.test/v1', apiKey: 'synthetic-key-r6-heart', model: 'mock-heart-model', temperature: 0.5, maxTokens: 320 }]));
    localStorage.setItem('api_active_profile', 'p1');
    localStorage.setItem('api_settings', JSON.stringify({ apiKey: 'synthetic-key-r6-heart', model: 'mock-heart-model', baseUrl: 'https://mock-maomao.test/v1' }));
    localStorage.setItem('sticker_libraries', '[]');
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message).slice(0, 180)));
  await page.goto(server.origin + '/chat/v21/r21.html?chat=A&name=%E6%9E%97%E6%B7%B1&type=role', { waitUntil: 'domcontentloaded' });
  await page.locator('#p-chat.active').waitFor({ timeout: 10000 });
  await page.waitForFunction(() => document.querySelectorAll('#chatStream .msg.them .chat-avatar-mini').length >= 1, null, { timeout: 6000 });

  assert.equal(await page.locator('#chatStream .chat-heart-entry').count(), 0, '消息底部不得常驻心声按钮');
  assert.equal(await page.locator('#chatStream .inner-voice').count(), 0, '普通聊天不得直接显示心声');

  // 旧消息没有心声：点击头像打开原稿浮层并明确显示暂无记录，不能读取“最新一条”。
  await page.locator('#chatStream [data-archive-message="0"] .chat-avatar-mini').click();
  await page.locator('#overlay.active').waitFor({ timeout: 3000 });
  assert.match(await page.locator('#overlayContent').innerText(), /暂无心声记录/);
  await page.locator('#overlay .close').click();

  // 第一轮：流式多气泡 + 隐藏心声标记；必须请求真实 AI、提示词要求每轮生成、落库文本/心声分离。
  await page.locator('#messageInput').fill('第一轮');
  await page.locator('#p-chat .composer button.send').click();
  await page.waitForFunction(() => {
    const h = JSON.parse(localStorage.getItem('chat_history_A') || '[]');
    return h.some(m => m.role === 'assistant' && m.text === '第一句。') && h.some(m => m.text === '第二句。');
  }, null, { timeout: 10000 });
  assert.equal(requests.length, 1, '第一轮必须发起一次真实生成请求');
  const firstSystem = String(requests[0].messages?.[0]?.content || '');
  assert.match(firstSystem, /每一轮角色回复都必须生成/, '系统提示必须要求每轮生成心声');
  assert.match(firstSystem, /\[心声:/, '系统提示必须包含心声隐藏标记格式');
  assert.equal(requests[0].model, 'mock-heart-model');

  const firstStored = await page.evaluate(() => {
    const h = JSON.parse(localStorage.getItem('chat_history_A') || '[]').filter(m => m.role === 'assistant');
    const first = h.find(m => m.text === '第一句。');
    const second = h.find(m => m.text === '第二句。');
    return { first, second, history: h };
  });
  assert.ok(firstStored.first && firstStored.second, '多气泡必须正式落库');
  assert.equal(firstStored.first.turnId, firstStored.second.turnId, '同一轮多气泡必须共享正式 turnId');
  assert.equal(firstStored.second.innerVoice, '第一轮隐藏心声', '心声必须保存到消息关联字段');
  assert.equal(/心声/.test(firstStored.first.text + firstStored.second.text), false, '心声不得混入可见正文');
  const firstHearts = await page.evaluate(() => window.ChatHeartPolicy.readHistory(localStorage, { conversationId: 'A', speakerId: 'A' }).records);
  assert.ok(firstHearts.some(r => r.turnId === firstStored.first.turnId && r.text === '第一轮隐藏心声'), '心声必须写入正式 v2 历史');
  assert.equal(await page.locator('#chatStream .chat-heart-entry').count(), 0);
  assert.equal(await page.locator('#chatStream .inner-voice').count(), 0);
  assert.equal(/\[心声/.test(await page.locator('#chatStream').innerText()), false, '可见聊天不能出现心声标记');

  // 点击第一条角色消息（本轮第一气泡）头像：星号隐藏 -> 50ms 逐字解密。
  const firstBubble = page.locator('#chatStream .msg.them').filter({ hasText: '第一句。' }).first();
  const firstIndex = await firstBubble.getAttribute('data-archive-message');
  await firstBubble.locator('.chat-avatar-mini').click();
  await page.locator('#overlay.active').waitFor({ timeout: 3000 });
  const voice = page.locator('#specialVoice');
  assert.equal(await voice.textContent(), '******');
  assert.equal(await voice.getAttribute('data-inner-state'), 'hidden');
  await page.evaluate(() => {
    window.__r6VoiceChunks = [];
    const el = document.getElementById('specialVoice');
    if (!el) return;
    window.__r6VoiceObserver = new MutationObserver(() => {
      const t = el.textContent || '';
      if (t && t !== '******' && !window.__r6VoiceChunks.includes(t)) window.__r6VoiceChunks.push(t);
    });
    window.__r6VoiceObserver.observe(el, { childList: true, characterData: true, subtree: true });
  });
  await voice.click();
  await voice.click(); // 重复点击不得产生多个计时器或重复文字
  await page.waitForFunction(() => document.getElementById('specialVoice')?.getAttribute('data-inner-state') === 'decrypted', null, { timeout: 5000 });
  assert.equal(await voice.textContent(), '第一轮隐藏心声');
  const chunks = await page.evaluate(() => window.__r6VoiceChunks || []);
  assert.ok(chunks.length > 2, '必须逐字解密而非一次性显示');
  assert.ok(chunks[0].length >= 1 && chunks[0].length < '第一轮隐藏心声'.length);
  await page.locator('#overlay .close').click();
  assert.equal(await page.locator('#overlay.active').count(), 0);

  // 同轮第二气泡头像也应显示同一生成批次心声，而不是最新记录或空白。
  const secondBubble = page.locator('#chatStream .msg.them').filter({ hasText: '第二句。' }).first();
  await secondBubble.locator('.chat-avatar-mini').click();
  await page.locator('#overlay.active #specialVoice').waitFor({ timeout: 3000 });
  assert.equal(await page.locator('#specialVoice').textContent(), '******', '每次打开必须重新隐藏');
  await page.locator('#specialVoice').click();
  await page.waitForFunction(() => document.getElementById('specialVoice')?.textContent === '第一轮隐藏心声', null, { timeout: 5000 });
  await page.locator('#overlay .close').click();

  // 第二轮：per-role 非流式 JSON 响应，innerVoice 字段必须保留并解析。
  await page.evaluate(() => localStorage.setItem('chat_stream_A', '0'));
  await page.locator('#messageInput').fill('第二轮');
  await page.locator('#p-chat .composer button.send').click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('chat_history_A') || '[]').some(m => m.role === 'assistant' && m.text === '非流式正文。'), null, { timeout: 10000 });
  assert.equal(requests[requests.length - 1].stream, false, '第二轮必须走非流式请求');
  const secondStored = await page.evaluate(() => JSON.parse(localStorage.getItem('chat_history_A') || '[]').find(m => m.role === 'assistant' && m.text === '非流式正文。'));
  assert.equal(secondStored.innerVoice, '非流式心声', '非流式 JSON innerVoice 不得丢失');
  assert.equal(/非流式心声/.test(secondStored.text), false);
  const secondBubbleNew = page.locator('#chatStream .msg.them').filter({ hasText: '非流式正文。' }).first();
  await secondBubbleNew.locator('.chat-avatar-mini').click();
  await page.locator('#overlay.active #specialVoice').waitFor({ timeout: 3000 });
  await page.locator('#specialVoice').click();
  await page.waitForFunction(() => document.getElementById('specialVoice')?.textContent === '非流式心声', null, { timeout: 5000 });
  await page.locator('#overlay .close').click();

  // 第三轮：流式 JSON 响应，innerVoice 字段同样保留，正文被解析为可见文本。
  await page.evaluate(() => localStorage.setItem('chat_stream_A', '1'));
  await page.locator('#messageInput').fill('第三轮');
  await page.locator('#p-chat .composer button.send').click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('chat_history_A') || '[]').some(m => m.role === 'assistant' && m.text === 'JSON正文。'), null, { timeout: 10000 });
  assert.equal(requests[requests.length - 1].stream, true, '第三轮必须走流式请求');
  const thirdStored = await page.evaluate(() => JSON.parse(localStorage.getItem('chat_history_A') || '[]').find(m => m.role === 'assistant' && m.text === 'JSON正文。'));
  assert.equal(thirdStored.innerVoice, 'JSON隐藏心声', '流式 JSON innerVoice 不得丢失');
  assert.equal(/JSON隐藏心声/.test(thirdStored.text), false, 'JSON 心声不得混入正文');
  assert.equal(await page.locator('#chatStream .chat-heart-entry').count(), 0);

  // 点击最新消息头像读取自己的心声；再点第一轮气泡仍读取第一轮心声（防“永远读最新”）。
  const thirdBubble = page.locator('#chatStream .msg.them').filter({ hasText: 'JSON正文。' }).first();
  await thirdBubble.locator('.chat-avatar-mini').click();
  await page.locator('#overlay.active #specialVoice').waitFor({ timeout: 3000 });
  await page.locator('#specialVoice').click();
  await page.waitForFunction(() => document.getElementById('specialVoice')?.textContent === 'JSON隐藏心声', null, { timeout: 5000 });
  await page.locator('#overlay .close').click();
  await firstBubble.locator('.chat-avatar-mini').click();
  await page.locator('#overlay.active #specialVoice').waitFor({ timeout: 3000 });
  await page.locator('#specialVoice').click();
  await page.waitForFunction(() => document.getElementById('specialVoice')?.textContent === '第一轮隐藏心声', null, { timeout: 5000 });
  await page.locator('#overlay .close').click();

  // 点击自己消息的头像仍进入原资料入口，不弹出心声浮层。
  const myMessage = page.locator('#chatStream .msg.me').first();
  if (await myMessage.count()) {
    await myMessage.locator('.chat-avatar-mini').click();
    await page.locator('#overlay.active').waitFor({ timeout: 3000 });
    assert.equal(await page.locator('#specialVoice').count(), 0, '我的头像不得打开心声浮层');
    await page.locator('#overlay .close').click().catch(() => {});
    if (await page.locator('#overlay.active').count()) await page.locator('#overlay').click({ position: { x: 4, y: 4 } });
  }

  // 刷新后：消息与头像入口仍在、仍可读取对应心声，历史无心声消息仍为暂无记录。
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#p-chat.active').waitFor({ timeout: 10000 });
  await page.waitForFunction(() => document.querySelectorAll('#chatStream .msg.them .chat-avatar-mini').length >= 1, null, { timeout: 6000 });
  await page.locator('#chatStream [data-archive-message="0"] .chat-avatar-mini').click();
  await page.locator('#overlay.active').waitFor({ timeout: 3000 });
  assert.match(await page.locator('#overlayContent').innerText(), /暂无心声记录/);
  await page.locator('#overlay .close').click();
  const refreshedFirst = page.locator('#chatStream .msg.them').filter({ hasText: '第一句。' }).first();
  await refreshedFirst.locator('.chat-avatar-mini').click();
  await page.locator('#overlay.active #specialVoice').waitFor({ timeout: 3000 });
  await page.locator('#specialVoice').click();
  await page.waitForFunction(() => document.getElementById('specialVoice')?.textContent === '第一轮隐藏心声', null, { timeout: 5000 });
  await page.locator('#overlay .close').click();

  assert.equal(errors.length, 0, '页面不得出现运行时错误：' + errors.join(' | '));
  console.log('PASS R6 heart generation, JSON/marker parse, storage, avatar entry, decrypt, per-message isolation');
} finally {
  await browser?.close();
  await server.close();
}
