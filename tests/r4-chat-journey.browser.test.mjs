// 第四轮真实用户旅程：首页进入单聊/群聊、群设置与成员管理、创建群聊、对话设置、
// 长按菜单、加号菜单、发送与流式回复、聊天背景保存及角色隔离、线下赴约往返、
// 朋友圈真实角色数据。同时锁定两个本轮修复：背景空白点击与输入聚焦不再横向偏移。
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const MOCK_BASE = 'https://mock-maomao.test/v1';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const sseFor = text => String(text).match(/[\s\S]{1,6}/g).map(p => 'data: ' + JSON.stringify({ choices: [{ delta: { content: p } }] }) + '\n\n').join('') + 'data: [DONE]\n\n';

const server = await startPwaBuiltServer({ root: 'dist' });
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const requests = [];
  await context.route(MOCK_BASE + '/**', async route => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' } });
    try { requests.push(JSON.parse(req.postData() || '{}')); } catch (_) {}
    return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/event-stream' }, body: sseFor('收到，已经记下了。') });
  });
  await context.route('**/api/accounts/me', route => route.fulfill({ json: { ok: true, account: { id: 'MAO-FOUNDER000001', role: 'super_admin', status: 'active' } } }));
  await context.addInitScript(() => {
    if (localStorage.getItem('__r4_chat_journey_seeded')) return;
    localStorage.setItem('__r4_chat_journey_seeded', '1');
    localStorage.setItem('myProfile', JSON.stringify({ nickname: '旅程测试', avatar: '' }));
    localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'A', name: '林深', persona: '安静而细心的人', createdAt: 1 }, { id: 'B', name: '周遥', persona: '直接开朗', createdAt: 1 }]));
    localStorage.setItem('phone_current_contact', 'A');
    const now = Date.now();
    localStorage.setItem('phone_groups', JSON.stringify([{ id: 'G', name: '周末三人组', groupName: '周末三人组', type: 'group', owner: 'me', members: [{ id: 'A', name: '林深', role: 'member' }, { id: 'B', name: '周遥', role: 'member' }], settings: {} }]));
    localStorage.setItem('moments', JSON.stringify([{ id: 'm1', authorId: 'A', author: '林深', content: '今天的风很轻。', time: now - 3600e3, likes: 1, comments: 0, commentList: [] }]));
    localStorage.setItem('chat_history_A', JSON.stringify([{ mid: 'seed_a1', role: 'user', from: 'me', type: 'text', text: '早上好', time: now - 20000 }, { mid: 'seed_a2', role: 'assistant', type: 'text', text: '早上好，今天也要慢一点。', time: now - 19000 }]));
    localStorage.setItem('chat_history_B', JSON.stringify([{ mid: 'seed_b1', role: 'user', from: 'me', type: 'text', text: 'B 的独立消息', time: now - 18000 }]));
    localStorage.setItem('chat_history_G', JSON.stringify([{ mid: 'seed_g1', role: 'user', from: 'me', type: 'text', text: '群里集合', time: now - 17000 }]));
    localStorage.setItem('api_profiles_v1', JSON.stringify([{ id: 'p1', name: 'mock', provider: 'custom', baseUrl: 'https://mock-maomao.test/v1', apiKey: 'synthetic-key', model: 'mock-model', temperature: 0.5, maxTokens: 256 }]));
    localStorage.setItem('api_active_profile', 'p1');
    localStorage.setItem('api_settings', JSON.stringify({ apiKey: 'synthetic-key', model: 'mock-model', baseUrl: 'https://mock-maomao.test/v1' }));
    localStorage.setItem('sticker_libraries', '[]');
  });

  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message).slice(0, 180)));

  // 1. 首页 -> 单聊
  await page.goto(server.origin + '/chat/v21/home.html', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.archive-swipe[data-conversation="A"] .conversation', { timeout: 10000 });
  await page.locator('.archive-swipe[data-conversation="A"] .conversation').click();
  await page.waitForURL(u => u.pathname.endsWith('/chat/v21/r21.html'), { timeout: 10000 });
  await page.locator('#p-chat.active').waitFor({ timeout: 10000 });
  assert.equal(new URL(page.url()).searchParams.get('chat'), 'A');
  assert.equal(await page.locator('#chatName').innerText(), '林深');

  // 2. 首页 -> 群聊 -> 群设置 -> 成员管理
  await page.goto(server.origin + '/chat/v21/home.html', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.archive-swipe[data-conversation="G"] .conversation', { timeout: 10000 });
  await page.locator('.archive-swipe[data-conversation="G"] .conversation').click();
  await page.waitForURL(u => u.pathname.endsWith('/chat/v21/r21.html'), { timeout: 10000 });
  await page.locator('#p-chat.active').waitFor({ timeout: 10000 });
  assert.equal(new URL(page.url()).searchParams.get('chat'), 'G');
  assert.equal(await page.locator('#chatName').innerText(), '周末三人组');
  await page.locator('#p-chat header button', { hasText: 'MENU' }).click();
  await page.locator('#p-groupSettings.active').waitFor({ timeout: 8000 });
  assert.match(await page.locator('#p-groupSettings').innerText(), /群成员管理/);
  await page.evaluate(() => window.go('manage'));
  await page.locator('#p-manage.active').waitFor({ timeout: 8000 });
  // 第五轮 P0-04：统一成员视图必须包含本人（2 个角色 + 本人 = 3），且本人为群主。
  assert.equal(await page.locator('[data-v21-manage-member]').count(), 3);
  assert.equal(await page.locator('[data-v21-manage-member="me"]').count(), 1);
  assert.match(await page.locator('[data-v21-manage-member="me"]').innerText(), /群主/);

  // 3. 创建群聊并进入新群
  await page.goto(server.origin + '/chat/v21/home.html', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => window.newGroup && window.newGroup());
  await page.waitForSelector('#v21GroupCreator', { timeout: 5000 });
  await page.locator('#v21GroupName').fill('新建测试群');
  await page.locator('[data-v21-group-member][value="A"]').check();
  await page.locator('#v21GroupCreate').click();
  await page.waitForURL(u => u.pathname.endsWith('/chat/v21/r21.html') && u.searchParams.get('type') === 'group', { timeout: 10000 });
  await page.locator('#p-chat.active').waitFor({ timeout: 10000 });
  assert.equal(await page.locator('#chatName').innerText(), '新建测试群');
  const newGroup = await page.evaluate(() => JSON.parse(localStorage.getItem('phone_groups') || '[]').slice(-1)[0]);
  assert.equal(newGroup.groupName, '新建测试群');
  assert.equal(newGroup.members.length, 1);

  // 4. 单聊设置 01-07 -> 返回 -> 真实长按菜单 -> 加号菜单
  await page.goto(server.origin + '/chat/v21/r21.html?chat=A&name=%E6%9E%97%E6%B7%B1&type=role', { waitUntil: 'domcontentloaded' });
  await page.locator('#p-chat.active').waitFor({ timeout: 10000 });
  await page.locator('#p-chat header button', { hasText: 'MENU' }).click();
  await page.locator('#p-chatSettings.active').waitFor({ timeout: 8000 });
  const settingsText = await page.locator('#p-chatSettings').innerText();
  for (const idx of ['01', '02', '03', '04', '05', '06', '07']) assert.ok(settingsText.includes(idx), '对话设置应保留板块 ' + idx);
  await page.locator('#p-chatSettings header button', { hasText: 'BACK' }).click();
  await page.locator('#p-chat.active').waitFor({ timeout: 5000 });
  await page.waitForTimeout(450);
  const msg = page.locator('#chatStream [data-archive-message]').first();
  await msg.waitFor({ timeout: 6000 });
  const box = await msg.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(650);
  await page.mouse.up();
  await page.waitForSelector('#r12Menu', { timeout: 5000 });
  assert.match(await page.locator('#r12Menu').innerText(), /引用/);
  await page.locator('#overlay .close').click();
  await page.locator('#overlay').waitFor({ state: 'hidden', timeout: 5000 });
  await page.locator('#plusBtn').click();
  await page.locator('#matrix.active').waitFor({ timeout: 5000 });
  assert.ok(await page.locator('#matrixGrid button').count() >= 10);
  await page.locator('#plusBtn').click();
  await page.waitForTimeout(200);

  // 5. 发送与流式回复；输入聚焦后手机容器不得横向偏移
  await page.locator('#messageInput').fill('这是一条真实旅程消息');
  assert.equal(await page.locator('.phone').evaluate(el => el.scrollLeft), 0, '输入聚焦不应让 .phone 横向滚动');
  assert.equal(await page.locator('#p-chat').evaluate(el => el.getBoundingClientRect().left), 0);
  await page.locator('#p-chat .composer button.send').click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('chat_history_A') || '[]').some(m => m.role === 'assistant' && /收到，已经记下了/.test(m.text || '')), null, { timeout: 10000 });
  assert.ok(requests.length >= 1);

  // 6. 单聊空白点击不弹背景选择器；原设置入口 #p-wallpaper 更换保存；角色 B 不串联；刷新后恢复
  const streamBox = await page.locator('#chatStream').boundingBox();
  for (let i = 0; i < 4; i++) {
    await page.mouse.click(streamBox.x + 4, streamBox.y + streamBox.height - 30);
    assert.equal(await page.locator('#overlay.active').count(), 0, '单聊空白点击不得打开背景选择器');
  }
  await page.locator('#p-chat header button', { hasText: 'MENU' }).click();
  await page.locator('#p-chatSettings.active').waitFor({ timeout: 5000 });
  await page.evaluate(() => document.querySelector('#p-chatSettings button[onclick*="wallpaper"]')?.click());
  await page.locator('#p-wallpaper.active').waitFor({ timeout: 5000 });
  await page.locator('#p-wallpaper #wpGrid .photo').nth(1).click();
  await page.locator('#p-wallpaper button', { hasText: '[ SAVE ]' }).click();
  await page.waitForFunction(() => !document.querySelector('#p-wallpaper')?.classList.contains('active'));
  await page.waitForFunction(() => /r21-forest\.jpg/.test(document.getElementById('p-chat').style.backgroundImage));
  const storedA = await page.evaluate(() => window.v21R4LoadBgValue ? window.v21R4LoadBgValue('chat_bg_A') : window.MAOMAOWallpaperStore.getByKey('chat_bg_A'));
  assert.match(String(storedA), /r21-forest\.jpg$/);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#p-chat.active').waitFor({ timeout: 10000 });
  await page.waitForFunction(() => /r21-forest\.jpg/.test(document.getElementById('p-chat').style.backgroundImage));
  await page.goto(server.origin + '/chat/v21/r21.html?chat=B&name=%E5%91%A8%E9%81%A5&type=role', { waitUntil: 'domcontentloaded' });
  await page.locator('#p-chat.active').waitFor({ timeout: 10000 });
  await page.waitForTimeout(500);
  const bgB = await page.locator('#p-chat').evaluate(el => el.style.backgroundImage);
  assert.equal(/r21-forest\.jpg/.test(bgB), false, 'B 角色不应串用 A 聊天背景');

  // 7. 单聊 -> 线下赴约 -> 返回原单聊
  await page.goto(server.origin + '/chat/v21/r21.html?chat=A&name=%E6%9E%97%E6%B7%B1&type=role', { waitUntil: 'domcontentloaded' });
  await page.locator('#p-chat.active').waitFor({ timeout: 10000 });
  // 第五轮 P0-01：点击角色名称展开线上/线下/角色档案/聊天头像选择，再选“线下 · 赴约”。
  await page.locator('#chatName').click();
  await page.locator('#chatModeSheet').waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await page.locator('#chatModeSheet [data-chat-mode]').count(), 4);
  await page.locator('#chatModeSheet [data-chat-mode="offline"]').click();
  await page.waitForURL(u => u.pathname.endsWith('/chat/date/date.html'), { timeout: 10000 });
  assert.equal(new URL(page.url()).searchParams.get('from'), 'chat');
  assert.equal(new URL(page.url()).searchParams.get('id'), 'A');
  await page.locator('#backLink').click();
  await page.waitForURL(u => u.pathname.endsWith('/chat/v21/r21.html'), { timeout: 10000 });
  await page.locator('#p-chat.active').waitFor({ timeout: 10000 });
  assert.equal(new URL(page.url()).searchParams.get('chat'), 'A');

  // 8. 朋友圈读取真实角色数据且不落演示角色
  await page.goto(server.origin + '/chat/v21/r21.html?page=moments', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(700);
  const momentsText = await page.locator('#p-moments').innerText();
  assert.ok(momentsText.includes('林深'));
  assert.equal(momentsText.includes('静寂观测站'), false);
  assert.deepEqual(errors, []);
  console.log('PASS R4 chat journey @ 390px');
} finally {
  await browser?.close();
  await server.close();
}