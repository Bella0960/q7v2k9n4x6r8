// P0-04 聊天功能菜单与富消息正式接线回归（使用隔离 origin、mock 服务商，不依赖真实 API Key）
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const MOCK_BASE = 'https://mock-maomao.test/v1';
const GROUP_ID = 'g_p0_group_rich';
const STICKER = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="#888"/></svg>');
const PNG_STICKER = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

function sseFor(text) {
  return String(text).match(/[\s\S]{1,6}/g)
    .map((piece) => 'data: ' + JSON.stringify({ choices: [{ delta: { content: piece } }] }) + '\n\n')
    .join('') + 'data: [DONE]\n\n';
}

const server = await startPwaBuiltServer({ root: 'dist' });
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  let mockStatus = 200;
  let beforeResponse = null;
  const requests = [];
  const isGenerationRequest = (item) => {
    const first = item && item.payload && Array.isArray(item.payload.messages) ? item.payload.messages[0] : null;
    return !(first && typeof first.content === 'string' && first.content.includes('你是翻译引擎'));
  };
  const generationRequests = () => requests.filter(isGenerationRequest);
  await context.route(MOCK_BASE + '/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      return route.fulfill({
        status: 204,
        headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
      });
    }
    let payload = {};
    try { payload = JSON.parse(req.postData() || '{}'); } catch (_) {}
    requests.push({ url: req.url(), payload });
    if (beforeResponse && isGenerationRequest({payload})) await beforeResponse();
    if (mockStatus !== 200) {
      return route.fulfill({
        status: mockStatus,
        headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' },
        body: JSON.stringify({ error: { message: 'mock rich provider failure' } })
      });
    }
    return route.fulfill({
      status: 200,
      headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/event-stream' },
      body: sseFor('新回复NEW_REPLY：已按当前上下文重玩。')
    });
  });
  await context.addInitScript((seed) => {
    if (localStorage.getItem('__p0_rich_seeded')) return;
    localStorage.setItem('__p0_rich_seeded', '1');
    localStorage.setItem('ai_custom_characters', JSON.stringify(seed.roles));
    localStorage.setItem('phone_groups', JSON.stringify([seed.group]));
    localStorage.setItem('myProfile', JSON.stringify({ nickname: 'test' }));
    localStorage.setItem('api_profiles_v1', JSON.stringify([seed.profile]));
    localStorage.setItem('api_active_profile', seed.profile.id);
    localStorage.setItem('api_settings', JSON.stringify(seed.profile));
    localStorage.setItem('sticker_libraries', JSON.stringify([{ id: 'lib_test_1', name: '测试贴纸', stickers: [{ id: 'st_test_1', desc: '灰块', img: seed.pngSticker }] }]));
    localStorage.setItem('chat_history_A', JSON.stringify(seed.historyA));
    localStorage.setItem('chat_history_B', '[]');
    localStorage.setItem('chat_history_' + seed.group.id, '[]');
  }, {
    roles: [
      { id: 'A', name: '测试角色', persona: 'A persona', createdAt: 1 },
      { id: 'B', name: '转发对象', persona: 'B persona', createdAt: 1 }
    ],
    group: {
      id: GROUP_ID,
      name: 'P0测试群',
      groupName: 'P0测试群',
      type: 'group',
      members: [
        { id: 'A', name: '测试角色', type: 'character' },
        { id: 'B', name: '转发对象', type: 'character' }
      ],
      settings: {}
    },
    profile: {
      id: 'gp_rich_1', name: '富消息测试方案', provider: 'custom', baseUrl: MOCK_BASE,
      apiKey: 'synthetic-rich-key', model: 'mock-rich-model', temperature: 0.7, maxTokens: 512
    },
    pngSticker: PNG_STICKER,
    historyA: [
      { mid: 'sticker_seed_1', role: 'assistant', type: 'sticker', photo: STICKER, text: '[表情]', time: Date.now() - 9000 },
      { mid: 'legacy_music_1', role: 'assistant', type: 'music_invite', music: { trackName: '旧歌', artist: '旧人', inviteId: 'inv_legacy_1', status: 'pending' }, text: '邀请你一起听歌', time: Date.now() - 8000 },
      { mid: 'gift_seed_received', role: 'assistant', type: 'gift', gift: { name: '一枝枯梅', tag: '一枝枯梅' }, text: '[礼物] 一枝枯梅', accepted: false, time: Date.now() - 7600 },
      { mid: 'u_seed_1', role: 'user', from: 'me', type: 'text', text: '你好', time: Date.now() - 7000 },
      { mid: 'old_reply_1', role: 'assistant', type: 'text', text: '旧回复OLD_REPLY', turnId: 'turn_old', bubbleIndex: 0, bubbleCount: 1, time: Date.now() - 6000 }
    ]
  });

  async function openRole(page) {
    await page.goto(server.origin + '/chat/v21/r21.html?id=A', { waitUntil: 'domcontentloaded' });
    await page.locator('#p-home.active, #p-chat.active').first().waitFor({ timeout: 15000 });
    await page.evaluate(() => {
      try { window.MaoV21Chat.open({ id: 'A', name: '测试角色', type: 'role' }); window.MaoV21Chat.refresh(); } catch (_) {}
      try { window.openChat('测试角色', 'role', 'A'); } catch (_) {}
      try { if (!document.querySelector('#p-chat.active')) window.changeRoute('chat'); } catch (_) {}
    });
    await page.locator('#p-chat.active').waitFor({ timeout: 8000 });
    await page.locator('#chatStream').waitFor({ timeout: 8000 });
  }
  async function openGroup(page) {
    await page.goto(server.origin + '/chat/v21/r21.html?id=' + GROUP_ID, { waitUntil: 'domcontentloaded' });
    await page.locator('#p-home.active, #p-chat.active').first().waitFor({ timeout: 15000 });
    await page.evaluate((gid) => {
      try { window.MaoV21Chat.open({ id: gid, name: 'P0测试群', type: 'group' }); window.MaoV21Chat.refresh(); } catch (_) {}
      try { window.openChat('P0测试群', 'group', gid); } catch (_) {}
      try { if (!document.querySelector('#p-chat.active')) window.changeRoute('chat'); } catch (_) {}
    }, GROUP_ID);
    await page.locator('#p-chat.active').waitFor({ timeout: 8000 });
    await page.locator('#chatStream').waitFor({ timeout: 8000 });
  }
  const rawA = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('chat_history_A') || '[]'));
  const rawGroup = (page) => page.evaluate((gid) => JSON.parse(localStorage.getItem('chat_history_' + gid) || '[]'), GROUP_ID);
  const rawB = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('chat_history_B') || '[]'));
  const viewIndex = (page, mid) => page.evaluate((mid) => {
    const st = window.__MAO_V21_R21_STATE__;
    return st.messages[st.contact].findIndex((m) => m.mid === mid);
  }, mid);

  const pageErrors = [];
  const page = await context.newPage();
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await openRole(page);
  await page.locator('#chatStream .music-ticket').waitFor({ timeout: 8000 });
  assert.match(await page.locator('#chatStream .music-ticket').innerText(), /旧歌/, '旧版一起听歌邀请应渲染为音乐卡片');
  assert.match(await page.locator('#chatStream .music-ticket').innerText(), /LISTEN TOGETHER/);
  assert.equal(await page.locator('#chatStream .sticker-photo, #chatStream img[src^="data:image"]').count() >= 1, true, '种子贴纸应显示图片');
  const legacySticker=page.locator('#chatStream [data-r21-sticker-preview]').first();
  const legacyStickerImage=legacySticker.locator('img');
  assert.equal(await legacySticker.getAttribute('onclick'),null,'历史贴纸不得将图片地址写入内联动作');
  assert.equal(await legacyStickerImage.getAttribute('src'),STICKER,'历史 SVG 图片地址应原样保留');
  await page.waitForFunction(()=>document.querySelector('#chatStream [data-r21-sticker-preview] img')?.naturalWidth===20);
  await legacySticker.click();
  const legacyLarge=page.locator('#overlayContent img.fullphoto');
  await legacyLarge.waitFor();
  assert.equal(await legacyLarge.getAttribute('src'),STICKER);
  await page.waitForFunction(()=>document.querySelector('#overlayContent img.fullphoto')?.naturalWidth===20);
  await page.locator('#overlayContent button.close').click();

  // 收到的礼物：原稿 GIFT VOUCHER 签收浮层，签收状态写回正式历史。
  const receivedGiftTicket = page.locator('#chatStream .ticket').filter({ hasText: '一枝枯梅' }).first();
  await receivedGiftTicket.click();
  await page.locator('#overlay button', { hasText: '签收' }).click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('chat_history_A') || '[]').some((m) => m.mid === 'gift_seed_received' && m.accepted === true), null, { timeout: 8000 });
  assert.match(await page.locator('#chatStream .ticket').filter({ hasText: '一枝枯梅' }).last().innerText(), /\[ 已签收 \]/);

  // 1) 重玩：成功替换旧回复，请求体排除旧回复。
  await page.evaluate(() => window.extraMatrixAction(5));
  await page.locator('#confirmAction').click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('chat_history_A') || '[]').some((m) => /新回复NEW_REPLY/.test(m.text || '')), null, { timeout: 15000 });
  let raw = await rawA(page);
  assert.equal(raw.some((m) => m.mid === 'old_reply_1'), false, '重玩成功后旧回复应被替换');
  assert.equal(raw.filter((m) => /新回复NEW_REPLY/.test(m.text || '')).length, 1, '重玩只新增一条新回复');
  assert.equal(raw.some((m) => m.mid === 'legacy_music_1') && raw.some((m) => m.mid === 'sticker_seed_1'), true, '重玩不能误删其他历史消息');
  const replayGen = generationRequests();
  assert.equal(replayGen.length, 1, '重玩应只发起一次聊天生成请求（外语自动翻译另计）');
  assert.equal(JSON.stringify(replayGen[0].payload).includes('旧回复OLD_REPLY'), false, '重玩请求上下文不应包含被替换的旧回复');
  assert.equal(JSON.stringify(replayGen[0].payload).includes('你好'), true, '重玩请求应保留原始用户上下文');
  assert.match(await page.locator('#chatStream').innerText(), /新回复NEW_REPLY/);

  // 2) 重玩失败：旧回复保持不变，不落半成品。
  mockStatus = 500;
  await page.evaluate(() => window.extraMatrixAction(5));
  await page.locator('#confirmAction').click();
  await page.waitForFunction((n) => window.__maoReplayLast && true, requests.length, { timeout: 2000 }).catch(() => {});
  await page.waitForFunction(() => true, null, { timeout: 100 }).catch(() => {});
  await page.waitForTimeout(1800);
  raw = await rawA(page);
  assert.equal(generationRequests().length >= 2, true, '失败重玩应发起请求');
  assert.equal(raw.filter((m) => /新回复NEW_REPLY/.test(m.text || '')).length, 1, '重玩失败后原新回复仍在且不重复');
  assert.equal(raw.some((m) => m.mid === 'old_reply_1'), false, '失败重玩不得复活旧回复');
  mockStatus = 200;
  await page.evaluate(() => { try { window.closeOverlay(); } catch (_) {} });

  // 3) 纪念日 / 礼物 / 旁白 / 音乐分享 -> 专用结构写入正式历史并渲染原稿组件。
  await page.evaluate(() => window.extraMatrixAction(6));
  await page.locator('#r4AnniName').fill('相识纪念日');
  await page.locator('#r4AnniDate').fill('2026-12-19');
  await page.locator('#r4AnniName').locator('xpath=ancestor::div[contains(@class,"overlay") or contains(@class,"sheet")][1]').locator('button.primary').click();
  await page.waitForFunction(() => { const h = JSON.parse(localStorage.getItem('chat_history_A') || '[]'); return h.some((m) => m.type === 'anniversary' && m.anniversary && m.anniversary.name === '相识纪念日'); }, null, { timeout: 8000 });
  assert.match(await page.locator('#chatStream .anniversary').last().innerText(), /12 \. 19/);

  await page.evaluate(() => window.extraMatrixAction(1));
  await page.locator('#gitGiftList .setting-row, .overlay .setting-row').first().click();
  await page.waitForFunction(() => { const h = JSON.parse(localStorage.getItem('chat_history_A') || '[]'); return h.some((m) => m.type === 'gift' && m.gift && m.gift.name === '一束花'); }, null, { timeout: 8000 });
  assert.match(await page.locator('#chatStream .ticket').filter({ hasText: '一束花' }).last().innerText(), /GIFT VOUCHER/);

  await page.evaluate(() => window.extraMatrixAction(7));
  await page.locator('#r4NarrText').fill('窗外的雨落在旧铁皮上。');
  await page.evaluate(() => window.v21R4SendNarration());
  await page.waitForFunction(() => { const h = JSON.parse(localStorage.getItem('chat_history_A') || '[]'); return h.some((m) => m.type === 'narration' && /旧铁皮/.test(m.text || '')); }, null, { timeout: 8000 });
  assert.match(await page.locator('#chatStream .narration').last().innerText(), /旧铁皮/);

  await page.locator('#r4NarrText').waitFor({state:'hidden'});
  await page.evaluate(() => window.matrixAction(3));
  await page.locator('#r4SongName').fill('灰色轨迹');
  await page.locator('#r4SongArtist').fill('Beyond');
  await page.evaluate(() => window.v21R4SendSong());
  await page.waitForFunction(() => { const h = JSON.parse(localStorage.getItem('chat_history_A') || '[]'); return h.some((m) => m.type === 'music' && m.music && m.music.trackName === '灰色轨迹'); }, null, { timeout: 8000 });
  assert.match(await page.locator('#chatStream .music-ticket').filter({ hasText: '灰色轨迹' }).last().innerText(), /Beyond/);

  // 4) 待办：原稿 B2 待办落盘 + 完成状态切换持久化。
  await page.evaluate(() => window.extraMatrixAction(14));
  await page.locator('#b2Task').fill('交房租');
  await page.locator('#b2Due').fill('2026-12-25');
  await page.locator('#b2Note').fill('记得转账');
  await page.evaluate(() => window.b2SendTodo());
  await page.waitForFunction(() => { const h = JSON.parse(localStorage.getItem('chat_history_A') || '[]'); return h.some((m) => m.type === 'todo' && m.text === '交房租'); }, null, { timeout: 8000 });
  raw = await rawA(page);
  let todoRaw = raw.find((m) => m.type === 'todo' && m.text === '交房租');
  assert.equal(todoRaw.due, '2026-12-25');
  assert.equal(todoRaw.note, '记得转账');
  assert.equal(todoRaw.done, false);
  const todoIndex = await viewIndex(page, todoRaw.mid);
  await page.evaluate((i) => window.b2ToggleTodo(i), todoIndex);
  await page.waitForFunction(() => { const h = JSON.parse(localStorage.getItem('chat_history_A') || '[]'); return h.some((m) => m.type === 'todo' && m.text === '交房租' && m.done === true); }, null, { timeout: 8000 });
  assert.match(await page.locator('#chatStream .b2-slip').filter({ hasText: '交房租' }).last().innerText(), /\[ 已完成 \]/);

  // 5) 朋友圈分享：专用字段写入并渲染 B2 卡片。
  await page.evaluate(() => window.appendChatMessage({ type: 'momentShare', text: '今天下雨了', author: '测试角色', date: '12.19', excerpt: '碎片记录' }));
  await page.waitForFunction(() => { const h = JSON.parse(localStorage.getItem('chat_history_A') || '[]'); return h.some((m) => m.type === 'momentShare' && m.text === '今天下雨了'); }, null, { timeout: 8000 });
  raw = await rawA(page);
  const momentRaw = raw.find((m) => m.type === 'momentShare' && m.text === '今天下雨了');
  assert.equal(momentRaw.author, '测试角色');
  assert.equal(momentRaw.date, '12.19');
  assert.equal(momentRaw.excerpt, '碎片记录');
  assert.match(await page.locator('#chatStream .b2-slip').filter({ hasText: '今天下雨了' }).last().innerText(), /MOMENTS \/ SHARE/);

  // 6) 贴纸：从加号表情菜单点击自定义贴纸，正式落盘 stickerId 并可在刷新后解析图片。
  await page.evaluate(() => window.extraMatrixAction(2));
  const stickerButton = page.locator('.overlay .chat-sticker-grid button').first();
  await stickerButton.waitFor({ timeout: 5000 });
  await page.waitForFunction(() => {
    const img = document.querySelector('.overlay .chat-sticker-grid button img');
    return !!(img && img.naturalWidth > 0);
  }, null, { timeout: 8000 });
  await stickerButton.click();
  await page.waitForFunction(() => { const h = JSON.parse(localStorage.getItem('chat_history_A') || '[]'); return h.some((m) => m.type === 'sticker' && m.stickerId === 'st_test_1'); }, null, { timeout: 8000 });
  raw = await rawA(page);
  const newSticker = raw.filter((m) => m.type === 'sticker').pop();
  assert.equal(newSticker.stickerId, 'st_test_1');
  await page.waitForFunction(() => document.querySelectorAll('#chatStream img').length >= 2, null, { timeout: 8000 });

  // 7) 引用：引用快照随发送消息落盘。
  const quoteIndex = await viewIndex(page, 'u_seed_1');
  await page.evaluate((i) => window.messageAction(i, 1), quoteIndex);
  await page.waitForFunction(() => { const el = document.getElementById('quoteDraft'); return el && !el.hidden && el.textContent.includes('你好'); }, null, { timeout: 5000 });
  await page.locator('#messageInput').fill('引用回复测试');
  await page.evaluate(() => window.sendMsg());
  await page.waitForFunction(() => { const h = JSON.parse(localStorage.getItem('chat_history_A') || '[]'); return h.some((m) => m.role === 'user' && m.text === '引用回复测试' && m.quote); }, null, { timeout: 8000 });
  raw = await rawA(page);
  const quoteRaw = raw.find((m) => m.text === '引用回复测试');
  assert.equal(quoteRaw.quote.mid, 'u_seed_1');
  assert.match(quoteRaw.quote.text, /你好/);

  // 8) 收藏：原文持久化 favorite 标记，收藏列表来自正式数据。
  const favMid = todoRaw.mid;
  const favIndex = await viewIndex(page, favMid);
  await page.evaluate((i) => window.messageAction(i, 8), favIndex);
  await page.waitForFunction((mid) => {
    const h = JSON.parse(localStorage.getItem('chat_history_A') || '[]');
    return h.some((m) => m.mid === mid && m.favorite === true);
  }, favMid, { timeout: 8000 });
  const favorites = await page.evaluate(() => window.MaoV21Chat.listFavorites ? window.MaoV21Chat.listFavorites() : []);
  assert.equal(favorites.some((r) => r && r.message && r.message.mid === favMid), true, '收藏列表应包含已收藏消息');

  // 9) 转发：媒体消息保留富字段到目标会话；互动类富消息按原稿降级为纯文本。
  const stickerIndex = await viewIndex(page, 'sticker_seed_1');
  await page.evaluate((i) => window.extraMessageAction(i, 4), stickerIndex);
  const targetButton = page.locator('.overlay .add-option').filter({ hasText: '转发对象' });
  await targetButton.waitFor({ timeout: 5000 });
  await targetButton.click();
  await page.waitForFunction(() => {
    const h = JSON.parse(localStorage.getItem('chat_history_B') || '[]');
    return h.some((m) => m.forwarded === true && m.type === 'sticker');
  }, null, { timeout: 8000 });
  let b = await rawB(page);
  const forwardedSticker = b.find((m) => m.forwarded === true && m.type === 'sticker');
  assert.equal(forwardedSticker.photo, STICKER, '转发贴纸应保留原图片字段');
  assert.equal(String(forwardedSticker.text || '').startsWith('[转发]'), false, '转发不应只落 [转发] 文本');
  const giftRaw = (await rawA(page)).find((m) => m.type === 'gift' && m.gift && m.gift.name === '一束花');
  const giftForward = await page.evaluate((mid) => window.MaoV21Chat.forwardMessage(mid, 'B'), giftRaw.mid);
  assert.equal(giftForward.ok, true);
  b = await rawB(page);
  const forwardedGift = b[b.length - 1];
  assert.equal(forwardedGift.type, 'text');
  assert.match(forwardedGift.text, /\[ 礼物 \] 一束花/);

  // 10) 刷新恢复：全部专用富消息、收藏、重玩结果与转发在刷新后保持。
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#p-home.active, #p-chat.active').first().waitFor({ timeout: 15000 });
  await page.evaluate(() => {
    try { window.MaoV21Chat.open({ id: 'A', name: '测试角色', type: 'role' }); window.MaoV21Chat.refresh(); } catch (_) {}
    try { window.openChat('测试角色', 'role', 'A'); } catch (_) {}
    try { if (!document.querySelector('#p-chat.active')) window.changeRoute('chat'); } catch (_) {}
  });
  await page.locator('#p-chat.active').waitFor({ timeout: 8000 });
  await page.locator('#chatStream .anniversary').waitFor({ timeout: 8000 });
  raw = await rawA(page);
  assert.equal(raw.some((m) => m.mid === 'old_reply_1'), false);
  assert.equal(raw.filter((m) => /新回复NEW_REPLY/.test(m.text || '')).length >= 1, true);
  assert.equal(raw.some((m) => m.type === 'anniversary' && m.anniversary.name === '相识纪念日'), true);
  assert.equal(raw.some((m) => m.type === 'gift' && m.gift.name === '一束花'), true);
  assert.equal(raw.some((m) => m.type === 'narration' && /旧铁皮/.test(m.text)), true);
  assert.equal(raw.some((m) => m.type === 'music' && m.music.trackName === '灰色轨迹'), true);
  assert.equal(raw.some((m) => m.type === 'todo' && m.done === true), true);
  assert.equal(raw.some((m) => m.type === 'momentShare' && m.author === '测试角色'), true);
  assert.equal(raw.some((m) => m.type === 'sticker' && m.stickerId === 'st_test_1'), true);
  await page.waitForFunction(() => document.querySelectorAll('#chatStream img').length >= 2, null, { timeout: 8000 });
  assert.equal(raw.some((m) => m.text === '引用回复测试' && m.quote && m.quote.mid === 'u_seed_1'), true);
  assert.equal(raw.some((m) => m.mid === favMid && m.favorite === true), true);
  assert.match(await page.locator('#chatStream .anniversary').innerText(), /相识纪念日/);
  assert.match(await page.locator('#chatStream .ticket').filter({ hasText: '一束花' }).innerText(), /GIFT VOUCHER/);
  assert.match(await page.locator('#chatStream .ticket').filter({ hasText: '一枝枯梅' }).innerText(), /\[ 已签收 \]/);
  assert.match(await page.locator('#chatStream .narration').innerText(), /旧铁皮/);
  assert.equal(await page.locator('#chatStream .music-ticket').count(), 2, '旧版一起听歌与新版音乐分享均应恢复');
  assert.match(await page.locator('#chatStream .b2-slip').filter({ hasText: '交房租' }).innerText(), /\[ 已完成 \]/);
  assert.match(await page.locator('#chatStream .b2-slip').filter({ hasText: '今天下雨了' }).innerText(), /MOMENTS \/ SHARE/);
  assert.match(await page.locator('#chatStream').innerText(), /引用回复测试/);
  const favAfter = await page.evaluate(() => window.MaoV21Chat.listFavorites ? window.MaoV21Chat.listFavorites() : []);
  assert.equal(favAfter.some((r) => r && r.message && r.message.mid === favMid), true, '刷新后收藏仍应存在');

  // 11) 群投票 / 群接龙：原稿交互叠层 + 专用结构 + 投票/接龙/关闭状态刷新保持。
  const groupPage = await context.newPage();
  groupPage.on('pageerror', (e) => pageErrors.push('group: ' + e.message));
  await openGroup(groupPage);
  await groupPage.evaluate(() => window.extraMatrixAction(11));
  await groupPage.locator('#interactionTitle').waitFor({ timeout: 5000 });
  await groupPage.locator('#interactionTitle').fill('周末去哪');
  await groupPage.locator('#interactionOptions').fill('东湖\n江汉路');
  await groupPage.evaluate(() => window.v21R4SendGroupInteraction('poll'));
  await groupPage.waitForFunction((gid) => { const h = JSON.parse(localStorage.getItem('chat_history_' + gid) || '[]'); return h.some((m) => m.type === 'group_poll'); }, GROUP_ID, { timeout: 8000 });
  let gRaw = await rawGroup(groupPage);
  let pollRaw = gRaw.find((m) => m.type === 'group_poll');
  assert.equal(pollRaw.poll.question, '周末去哪');
  assert.deepEqual(pollRaw.poll.options, ['东湖', '江汉路']);
  assert.equal(pollRaw.poll.closed, false);
  await groupPage.locator('#chatStream .interaction-paper .setting-row').nth(1).click();
  await groupPage.waitForFunction((gid) => { const h = JSON.parse(localStorage.getItem('chat_history_' + gid) || '[]'); const p = h.find((m) => m.type === 'group_poll'); return p && p.poll.votes.__user === 1; }, GROUP_ID, { timeout: 8000 });
  assert.equal(await groupPage.locator('#chatStream .interaction-paper .setting-row').nth(1).getAttribute('aria-pressed'), 'true');
  await groupPage.locator('#chatStream .interaction-paper .setting-row').nth(1).click();
  await groupPage.waitForFunction((gid) => { const h = JSON.parse(localStorage.getItem('chat_history_' + gid) || '[]'); const p = h.find((m) => m.type === 'group_poll'); return p && p.poll.votes.__user === -1; }, GROUP_ID, { timeout: 8000 });
  await groupPage.locator('#chatStream .interaction-paper .setting-row').nth(0).click();
  await groupPage.waitForFunction((gid) => { const h = JSON.parse(localStorage.getItem('chat_history_' + gid) || '[]'); const p = h.find((m) => m.type === 'group_poll'); return p && p.poll.votes.__user === 0; }, GROUP_ID, { timeout: 8000 });
  const pollIndex = await viewIndex(groupPage, pollRaw.mid);
  await groupPage.evaluate((i) => window.endDemoInteraction(i), pollIndex);
  await groupPage.locator('#confirmAction').click();
  await groupPage.waitForFunction((gid) => { const h = JSON.parse(localStorage.getItem('chat_history_' + gid) || '[]'); const p = h.find((m) => m.type === 'group_poll'); return p && p.poll.closed === true; }, GROUP_ID, { timeout: 8000 });
  assert.match(await groupPage.locator('#chatStream .interaction-paper').last().innerText(), /\[ 已结束 \]/);
  assert.equal(await groupPage.locator('#chatStream .interaction-paper .setting-row').first().isDisabled(), true);

  await groupPage.evaluate(() => window.extraMatrixAction(12));
  await groupPage.locator('#interactionTitle').waitFor({ timeout: 5000 });
  await groupPage.locator('#interactionTitle').fill('今天吃什么');
  await groupPage.evaluate(() => window.v21R4SendGroupInteraction('chain'));
  await groupPage.waitForFunction((gid) => { const h = JSON.parse(localStorage.getItem('chat_history_' + gid) || '[]'); return h.some((m) => m.type === 'group_chain'); }, GROUP_ID, { timeout: 8000 });
  gRaw = await rawGroup(groupPage);
  const chainRaw = gRaw.find((m) => m.type === 'group_chain');
  assert.equal(chainRaw.chain.title, '今天吃什么');
  assert.equal(chainRaw.chain.entries.length, 0);
  const chainIndex = await viewIndex(groupPage, chainRaw.mid);
  await groupPage.locator('#chatStream .interaction-paper').filter({ hasText: '今天吃什么' }).locator('button', { hasText: 'JOIN' }).click();
  await groupPage.locator('#chainEntry').waitFor({ timeout: 5000 });
  await groupPage.locator('#chainEntry').fill('火锅');
  await groupPage.evaluate((i) => window.saveChain(i), chainIndex);
  await groupPage.waitForFunction((gid) => { const h = JSON.parse(localStorage.getItem('chat_history_' + gid) || '[]'); const c = h.find((m) => m.type === 'group_chain'); return c && c.chain.entries.length === 1 && c.chain.entries[0].text === '火锅'; }, GROUP_ID, { timeout: 8000 });
  let gRaw2 = await rawGroup(groupPage);
  let chainNow = gRaw2.find((m) => m.type === 'group_chain');
  assert.equal(chainNow.chain.entries[0].byMe, true);
  assert.match(await groupPage.locator('#chatStream .interaction-paper').filter({ hasText: '今天吃什么' }).innerText(), /01　火锅/);
  await groupPage.locator('#chatStream .interaction-paper').filter({ hasText: '今天吃什么' }).locator('button', { hasText: 'EDIT' }).click();
  await groupPage.locator('#chainEntry').waitFor({ timeout: 5000 });
  assert.equal(await groupPage.locator('#chainEntry').inputValue(), '火锅');
  await groupPage.locator('#chainEntry').fill('麻辣烫');
  await groupPage.evaluate((i) => window.saveChain(i), chainIndex);
  await groupPage.waitForFunction((gid) => { const h = JSON.parse(localStorage.getItem('chat_history_' + gid) || '[]'); const c = h.find((m) => m.type === 'group_chain'); return c && c.chain.entries.length === 1 && c.chain.entries[0].text === '麻辣烫'; }, GROUP_ID, { timeout: 8000 });
  await groupPage.evaluate((i) => window.endDemoInteraction(i), chainIndex);
  await groupPage.locator('#confirmAction').click();
  await groupPage.waitForFunction((gid) => { const h = JSON.parse(localStorage.getItem('chat_history_' + gid) || '[]'); const c = h.find((m) => m.type === 'group_chain'); return c && c.chain.closed === true; }, GROUP_ID, { timeout: 8000 });

  await groupPage.reload({ waitUntil: 'domcontentloaded' });
  await groupPage.locator('#p-home.active, #p-chat.active').first().waitFor({ timeout: 15000 });
  await groupPage.evaluate((gid) => {
    try { window.MaoV21Chat.open({ id: gid, name: 'P0测试群', type: 'group' }); window.MaoV21Chat.refresh(); } catch (_) {}
    try { window.openChat('P0测试群', 'group', gid); } catch (_) {}
    try { if (!document.querySelector('#p-chat.active')) window.changeRoute('chat'); } catch (_) {}
  }, GROUP_ID);
  await groupPage.locator('#p-chat.active').waitFor({ timeout: 8000 });
  await groupPage.locator('#chatStream .interaction-paper').first().waitFor({ timeout: 8000 });
  gRaw = await rawGroup(groupPage);
  const pollAfter = gRaw.find((m) => m.type === 'group_poll');
  const chainAfter = gRaw.find((m) => m.type === 'group_chain');
  assert.equal(pollAfter.poll.closed, true);
  assert.equal(pollAfter.poll.votes.__user, 0);
  assert.equal(chainAfter.chain.closed, true);
  assert.equal(chainAfter.chain.entries.length, 1);
  assert.equal(chainAfter.chain.entries[0].text, '麻辣烫');
  assert.equal(await groupPage.locator('#chatStream .interaction-paper').count(), 2);
  assert.match(await groupPage.locator('#chatStream').innerText(), /麻辣烫/);
  assert.match(await groupPage.locator('#chatStream').innerText(), /\[ 已结束 \]/);

  // Replay an earlier group turn, not the last reply. A later speaker
  // and later user text must not affect routing or the request payload.
  const oldTurn = [
    {mid:'earlier-user',role:'user',type:'text',text:'@测试角色 BEFORE_REPLAY',time:10001},
    {mid:'earlier-a',turnId:'historical-turn',role:'assistant',memberId:'B',type:'text',text:'重玩原第一句',time:10002},
    {mid:'earlier-b',turnId:'historical-turn',role:'assistant',memberId:'B',type:'text',text:'重玩原第二句',time:10003},
    {mid:'later-user',role:'user',type:'text',text:'后续用户绝密剧情',time:10004},
    {mid:'later-reply',role:'assistant',type:'text',memberId:'A',text:'后续回复绝密剧情',time:10005}
  ];
  await groupPage.evaluate(({gid,rows}) => {
    const key = 'chat_history_'+gid;
    const history = JSON.parse(localStorage.getItem(key)||'[]');
    localStorage.setItem(key,JSON.stringify(history.concat(rows)));
    window.MaoV21Chat.refresh();
  },{gid:GROUP_ID,rows:oldTurn});
  const beforeReplay = await rawGroup(groupPage);
  const count = generationRequests().length;
  const replay = await groupPage.evaluate(()=>window.MaoV21Chat.regenerateReply('earlier-b'));
  assert.equal(replay.ok,true,JSON.stringify(replay));
  assert.equal(generationRequests().length,count+1);
  const body = JSON.stringify(generationRequests().at(-1).payload);
  assert.match(body,/BEFORE_REPLAY/);
  assert.doesNotMatch(body,/后续用户绝密剧情|后续回复绝密剧情|重玩原第一句|重玩原第二句/);
  const afterReplay = await rawGroup(groupPage);
  assert.deepEqual(afterReplay.slice(0,-3),beforeReplay.slice(0,-4));
  assert.deepEqual(afterReplay.slice(-2),beforeReplay.slice(-2));
  assert.equal(afterReplay.at(-3).memberId,'B');
  assert.equal(afterReplay.at(-3).time,10002);
  assert.match(afterReplay.at(-3).text,/NEW_REPLY/);

  // Another tab edits the target while the provider is responding.
  beforeResponse = async () => {
    beforeResponse = null;
    await groupPage.evaluate(gid=>{
      const key='chat_history_'+gid, rows=JSON.parse(localStorage.getItem(key));
      rows.at(-3).text='CONCURRENT_EDIT';
      localStorage.setItem(key,JSON.stringify(rows));
    },GROUP_ID);
  };
  const stale = await groupPage.evaluate(mid=>window.MaoV21Chat.regenerateReply(mid),afterReplay.at(-3).mid);
  assert.equal(stale.ok,false);
  assert.equal(stale.code,'REPLAY_TARGET_CHANGED');
  const afterEdit = await rawGroup(groupPage);
  assert.equal(afterEdit.at(-3).text,'CONCURRENT_EDIT');
  assert.deepEqual(afterEdit.slice(-2),beforeReplay.slice(-2));

  // 12) 直播间：单聊菜单进入 companion/live.html，并写入当前联系人供直播间读取。
  const livePage = await context.newPage();
  await openRole(livePage);
  await livePage.evaluate(() => window.extraMatrixAction(8));
  const expectedLiveURL = new URL('/companion/live.html?roleId=A', server.origin).href;
  await livePage.waitForURL((url) => url.href === expectedLiveURL, { timeout: 10000 });
  assert.equal(livePage.url(), expectedLiveURL, '直播入口应携带准确角色ID');
  assert.equal(await livePage.evaluate(() => localStorage.getItem('phone_current_contact')), 'A');
  await livePage.close();

  assert.deepEqual(pageErrors, [], '过程中不应出现未捕获页面错误');
  console.log('P0_04_RICH_MESSAGES_PASS', JSON.stringify({
    replayRequests: generationRequests().length,
    rawA: (await rawA(page)).length,
    rawGroup: (await rawGroup(groupPage)).length,
    rawB: (await rawB(page)).length
  }));
} finally {
  if (browser) await browser.close();
  await server.close();
}