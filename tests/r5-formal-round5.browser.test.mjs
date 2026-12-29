// 第五轮正式产品回归：聊天顶部/赴约 Header B 与侧栏、群聊本人/群主与封面、
// 通讯录点击翻译与分组 CRUD、心声默认隐藏与逐字解密、外语自动翻译与折叠持久化、
// 单聊设置 01–07 runtime 消费（上下文限制/时间感知/流式/静音/自动续聊/正在输入）、
// R3 预设长按重命名与连续弹性开关稳定性。
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const MOCK = 'https://mock-maomao.test/v1';
const sseFor = text => String(text).match(/[\s\S]{1,6}/g).map(p => 'data: ' + JSON.stringify({ choices: [{ delta: { content: p } }] }) + '\n\n').join('') + 'data: [DONE]\n\n';
const server = await startPwaBuiltServer({ root: 'dist' });
const waitForNode = async (predicate, timeout = 8000, label = 'condition') => {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    try { if (await predicate()) return; } catch (_) {}
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('Timed out waiting for ' + label);
};
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });

  /* ===================== 1. 单聊：自动翻译 / 心声 / 通讯录 / 赴约 ===================== */
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const requests = [];
    await context.route(MOCK + '/**', async route => {
      const req = route.request();
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' } });
      let body = {}; try { body = JSON.parse(req.postData() || '{}'); } catch (_) {}
      requests.push(body);
      const sys = (body.messages && body.messages[0] && body.messages[0].content) || '';
      const content = /翻译引擎/.test(sys) ? '早上好，我很好。' : '收到。';
      if (body.stream === false) return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' }, body: JSON.stringify({ choices: [{ message: { content } }] }) });
      return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/event-stream' }, body: sseFor(content) });
    });
    await context.route('**/api/accounts/me', route => route.fulfill({ json: { ok: true, account: { id: 'MAO-FOUNDER000001', role: 'super_admin', status: 'active' } } }));
    await context.addInitScript(() => {
      if (localStorage.getItem('__r5_chat_seeded')) return;
      localStorage.setItem('__r5_chat_seeded', '1');
      localStorage.setItem('myProfile', JSON.stringify({ nickname: '回归用户', avatar: '' }));
      localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'A', name: '林深', persona: '安静而细心的人', signature: '喜欢安静', createdAt: 1 }, { id: 'B', name: '周遥', persona: '直接开朗', createdAt: 1 }]));
      localStorage.setItem('phone_current_contact', 'A');
      const now = Date.now();
      localStorage.setItem('chat_history_A', JSON.stringify([
        { mid: 'en1', role: 'assistant', from: 'them', type: 'text', text: 'Good morning, how are you?', innerVoice: '其实我今天有点累。', time: now - 30000 },
        { mid: 'zh1', role: 'assistant', from: 'them', type: 'text', text: '今天天气不错。', time: now - 20000 },
        { mid: 'u1', role: 'user', from: 'me', type: 'text', text: '早上好', time: now - 10000 }
      ]));
      localStorage.setItem('api_profiles_v1', JSON.stringify([{ id: 'p1', name: 'mock', provider: 'custom', baseUrl: 'https://mock-maomao.test/v1', apiKey: 'synthetic-key', model: 'mock-model', temperature: 0.5, maxTokens: 256 }]));
      localStorage.setItem('api_active_profile', 'p1');
      localStorage.setItem('api_settings', JSON.stringify({ apiKey: 'synthetic-key', model: 'mock-model', baseUrl: 'https://mock-maomao.test/v1' }));
      localStorage.setItem('sticker_libraries', '[]');
      localStorage.setItem('v21_chat_settings_A', JSON.stringify({ chatPortraits: { role: true, self: false }, chatAvatar: true }));
    });
    const page = await context.newPage();
    const errors = []; page.on('pageerror', e => errors.push(String(e.message).slice(0, 180)));
    await page.goto(server.origin + '/chat/v21/r21.html?chat=A&name=%E6%9E%97%E6%B7%B1&type=role', { waitUntil: 'domcontentloaded' });
    await page.locator('#p-chat.active').waitFor({ timeout: 10000 });
    await page.waitForFunction(() => { const h = JSON.parse(localStorage.getItem('chat_history_A') || '[]'); return h.find(m => m.mid === 'en1' && /早上好/.test(m.translation || '')); }, null, { timeout: 8000 });
    await page.locator('#chatStream .r13-trans-box').first().waitFor({ state: 'visible', timeout: 5000 });
    // P0-09：外语自动中文译文，原文在上译文在下；中文消息不产生译文
    assert.equal(requests.length, 1, '只应为外语消息发起一次自动翻译');
    assert.ok(requests[0].messages[0].content.includes('翻译引擎'));
    const enMsg = page.locator('#chatStream [data-archive-message]').filter({ hasText: 'Good morning, how are you?' }).first();
    const enText = await enMsg.innerText();
    assert.ok(enText.indexOf('Good morning, how are you?') < enText.indexOf('早上好，我很好。'), '原文必须位于译文上方');
    assert.equal(await page.locator('#chatStream .r13-trans-box').count(), 1, '中文消息不得出现多余译文');
    const zhMsg = page.locator('#chatStream [data-archive-message]').filter({ hasText: '今天天气不错。' }).first();
    assert.equal(await zhMsg.locator('.r13-trans-box').count(), 0);
    // 刷新不重复翻译
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#p-chat.active').waitFor({ timeout: 10000 });
    await page.waitForTimeout(700);
    assert.equal(requests.length, 1, '刷新后已有译文不得重复请求');
    // 折叠 / 展开并持久化
    await page.locator('#chatStream .message-translation').first().click();
    await page.waitForFunction(() => { const h = JSON.parse(localStorage.getItem('chat_history_A') || '[]'); return h.find(m => m.mid === 'en1' && m.translationHidden === true); }, null, { timeout: 5000 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#p-chat.active').waitFor({ timeout: 10000 });
    await page.locator('#chatStream .r13-trans-box').first().waitFor({ state: 'visible', timeout: 5000 });
    assert.equal((await page.locator('#chatStream .r13-trans-box').first().innerText()).trim(), '[ 译文 ]');
    await page.locator('#chatStream .r13-trans-box .message-translation').first().click();
    await page.waitForFunction(() => /早上好，我很好。/.test(document.querySelector('#chatStream .r13-trans-box')?.innerText || ''), null, { timeout: 5000 });

    // P0-08：心声默认隐藏，入口为角色消息左侧头像，50ms 逐字解密，重开重新隐藏
    assert.equal(await page.locator('#chatStream .inner-voice').count(), 0, '普通聊天不得默认展示心声');
    assert.equal(await page.locator('#chatStream .chat-heart-entry').count(), 0, '不得在消息底部常驻心声按钮');
    const heart = page.locator('#chatStream .msg.them .chat-avatar-mini');
    assert.equal(await heart.count(), 2);
    await heart.first().click();
    await page.locator('#overlay.active').waitFor({ timeout: 3000 });
    const voice = page.locator('#specialVoice');
    assert.equal(await voice.textContent(), '******');
    assert.equal(await voice.getAttribute('data-inner-state'), 'hidden');
    await page.evaluate(() => {
      window.__r5VoiceChunks = [];
      const el = document.getElementById('specialVoice');
      if (!el) return;
      window.__r5VoiceObserver = new MutationObserver(() => {
        const t = el.textContent || '';
        if (t && t !== '******' && !window.__r5VoiceChunks.includes(t)) window.__r5VoiceChunks.push(t);
      });
      window.__r5VoiceObserver.observe(el, { childList: true, characterData: true, subtree: true });
    });
    await voice.click();
    await page.waitForFunction(() => (window.__r5VoiceChunks || []).length > 0, null, { timeout: 3000 });
    const firstChunk = await page.evaluate(() => window.__r5VoiceChunks[0]);
    assert.ok(firstChunk.length >= 1 && firstChunk.length < '其实我今天有点累。'.length, '点击后应为逐字解密而非一次显示');
    await page.waitForFunction(() => document.getElementById('specialVoice')?.getAttribute('data-inner-state') === 'decrypted', null, { timeout: 4000 });
    assert.equal(await voice.textContent(), '其实我今天有点累。');
    await page.locator('#overlay .close').click();
    await heart.first().click();
    await page.locator('#overlay.active #specialVoice').waitFor({ timeout: 3000 });
    assert.equal(await page.locator('#specialVoice').textContent(), '******', '重新打开必须重新隐藏');
    await page.locator('#overlay .close').click();

    // P0-07：通讯录正式联系人、点击翻译、分组创建/编辑/删除与刷新恢复
    await page.evaluate(() => window.go('contacts'));
    await page.locator('#p-contacts [data-v21-contact]').first().waitFor({ state: 'visible', timeout: 5000 });
    const contactRows = page.locator('#p-contacts [data-v21-contact]');
    assert.equal(await contactRows.count(), 2);
    assert.match(await page.locator('#p-contacts').innerText(), /林深/);
    assert.match(await page.locator('#p-contacts').innerText(), /周遥/);
    const roleLabel = page.locator('#p-contacts .role-label').first();
    assert.equal((await roleLabel.textContent()).trim(), 'FRIEND');
    await roleLabel.click();
    await page.waitForFunction(() => /\[ 好友 \]/.test(document.querySelector('#p-contacts .role-label')?.textContent || ''), null, { timeout: 2000 });
    const folderHead = page.locator('#p-contacts .contact-directory .folder-head').first();
    const fb = await folderHead.boundingBox();
    await page.mouse.click(fb.x + fb.width - 12, fb.y + fb.height / 2);
    await page.locator('#p-contacts .setting-row').first().waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('#p-contacts .setting-row').last().click();
    await page.locator('#p-contactGroups.active').waitFor({ timeout: 5000 });
    await page.waitForTimeout(250);
    const groupsText = await page.locator('#contactGroupList').innerText();
    assert.equal(/观测站同事|默认分组|特殊档案/.test(groupsText), false, '通讯录分组不得残留演示好友分组');
    await page.locator('#p-contactGroups header button', { hasText: '[ + ]' }).click();
    await page.locator('#overlay.active').waitFor({ timeout: 3000 });
    assert.equal(await page.locator('#overlay [data-group-person]').count(), 2);
    await page.locator('#groupNameEdit').fill('同事');
    await page.locator('#overlay [data-group-person="A"]').click();
    await page.locator('#groupSaveBtn').click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('phone_contact_groups') || '[]').some(g => g.name === '同事' && g.memberIds.includes('A')), null, { timeout: 3000 });
    assert.match(await page.locator('#contactGroupList .folder').first().innerText(), /同事/);
    // 重新进入分组页：刷新逐字恢复分组
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#p-chat.active').waitFor({ timeout: 10000 });
    await page.evaluate(() => window.go('contactGroups'));
    await page.locator('#contactGroupList .folder').first().waitFor({ state: 'visible', timeout: 5000 });
    let folder = page.locator('#contactGroupList .folder').first();
    assert.match(await folder.innerText(), /同事/);
    await folder.locator('.folder-head').click({ position: { x: 300, y: 20 } }).catch(async () => { await folder.locator('.folder-head').click(); });
    await page.locator('#contactGroupList .folder [data-v21-edit-group]').first().waitFor({ state: 'visible', timeout: 5000 });
    await folder.locator('[data-v21-edit-group]').click();
    await page.locator('#groupNameEdit').fill('老同事');
    await page.locator('#overlay [data-group-person="B"]').click();
    await page.locator('#groupSaveBtn').click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('phone_contact_groups') || '[]').some(g => g.name === '老同事' && g.memberIds.length === 2), null, { timeout: 3000 });
    folder = page.locator('#contactGroupList .folder').first();
    assert.match(await folder.innerText(), /老同事/);
    await folder.locator('.folder-head').click({ position: { x: 300, y: 20 } }).catch(async () => {});
    await page.waitForTimeout(200);
    await folder.locator('[data-v21-edit-group]').click();
    await page.locator('#groupDeleteBtn').click();
    await page.waitForTimeout(150);
    await page.locator('#confirmAction').click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('phone_contact_groups') || '[]').length === 0, null, { timeout: 3000 });
    await page.evaluate(() => window.go('contacts'));
    await page.waitForTimeout(300);
    assert.equal(await page.locator('#p-contacts [data-v21-contact]').count(), 2, '删除分组不得删除联系人');

    // P0-02 / P0-03：线上聊天不是线下赴约。未见面先核验中性状态；
    // 再从同一角色的已确认到达进入，保留后面的全部 Header B / 侧栏断言。
    const dateUrl = server.origin + '/chat/date/date.html?id=A&from=chat';
    const beforeVisit = await page.evaluate(() => localStorage.getItem('chat_history_A'));
    await page.goto(dateUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.documentElement.dataset.dateVisitPhase === 'not-started');
    assert.equal((await page.locator('#byMeta').textContent()).trim(), 'NOT STARTED');
    assert.equal((await page.locator('#weatherDisplay').textContent()).trim(), 'NOT MET');
    assert.equal(await page.evaluate(() => localStorage.getItem('chat_history_A')), beforeVisit, '未赴约不得添加线下消息');
    const visitStart = await page.evaluate(() => {
      const startedAt = Date.now() - 2000;
      localStorage.setItem('chat_journey_state_A', JSON.stringify({status:'arrived', startedAt, scene:'札幌 / 咖啡馆'}));
      return startedAt;
    });
    await page.goto(dateUrl + '&scene=' + encodeURIComponent('札幌 / 咖啡馆') + '&arrived=1&journey=' + visitStart, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.documentElement.dataset.dateVisitPhase === 'story');
    assert.equal(await page.evaluate(start => JSON.parse(localStorage.getItem('chat_history_A') || '[]').filter(m => m.arrivalStart === true && String(m.arrivalJourneyId) === String(start)).length, visitStart), 1);
    await page.waitForTimeout(600);
    assert.equal((await page.locator('#byName').textContent()).trim(), '林深');
    assert.equal((await page.locator('#byMeta').textContent()).trim(), 'SAPPORO / CAFE');
    assert.equal((await page.locator('#writingBtn').textContent()).trim(), 'OFFLINE');
    await page.locator('#writingBtn').click();
    await page.waitForFunction(() => document.getElementById('writingBtn')?.textContent.trim() === '[ 离线 ]');
    await page.locator('#sceneMeta').click();
    await page.waitForFunction(() => document.getElementById('byMeta')?.textContent.includes('札幌'));
    assert.match(await page.locator('#weatherDisplay').textContent(), /雪/);
    await page.locator('#profileBtn').click();
    await page.locator('#dateProfileSheet').waitFor({ state: 'visible', timeout: 3000 });
    assert.match(await page.locator('#dateProfileSheet').innerText(), /林深/);
    await page.locator('#dateProfileClose').click();
    await page.keyboard.press('Alt+ArrowRight');
    await page.waitForFunction(() => document.getElementById('drawer')?.parentElement.classList.contains('drawer-open'));
    await page.locator('#drawer .drawer-body > details.major').filter({ hasText: '场景与背景' }).locator(':scope > summary').click();
    await page.waitForTimeout(200);
    assert.equal(await page.locator('#drawer #snowToggle').getAttribute('aria-pressed'), 'true');
    await page.locator('#drawer #snowToggle').click();
    await page.waitForTimeout(200);
    assert.equal(await page.locator('#drawer #snowToggle').getAttribute('aria-pressed'), 'false');
    // 赴约模式（长/短线下）与语音、翻译设置真实生效
    await page.locator('#drawer .drawer-body > details.major').filter({ hasText: '生成与叙事' }).locator(':scope > summary').click();
    await page.waitForTimeout(120);
    const modeMinor = page.locator('#drawer .drawer-body details.minor').filter({ hasText: '赴约模式' });
    await modeMinor.locator(':scope > summary').click();
    await page.waitForTimeout(150);
    await page.locator('#drawer [data-date-mode="short"]').click();
    await page.waitForTimeout(180);
    assert.equal(await page.locator('#drawer [data-date-mode="short"]').evaluate(el => el.classList.contains('active') || el.getAttribute('aria-pressed') === 'true'), true, '短线下模式应选中');
    const vtMinor = page.locator('#drawer .drawer-body details.minor').filter({ hasText: '语音与翻译' });
    await vtMinor.locator(':scope > summary').click();
    await page.waitForTimeout(150);
    await page.locator('#drawer #dateTranslateBtn').click();
    await page.waitForTimeout(150);
    const vtStatus = (await page.locator('#drawer #dateVoiceStatus').innerText()).trim();
    assert.ok(vtStatus.length > 0, '赴约翻译入口应有真实状态反馈');
    await page.locator('#drawer .drawer-body > details.major').filter({ hasText: '角色与头像' }).locator(':scope > summary').click();
    await page.waitForTimeout(150);
    await page.locator('#drawer .drawer-body details.minor').filter({ hasText: '顶部头像与名字' }).locator(':scope > summary').click();
    await page.waitForTimeout(200);
    await page.locator('#drawer [data-setting="avatarVisible"][data-option="no"]').click();
    await page.waitForTimeout(200);
    assert.equal(await page.locator('#profileBtn .avatar-frame').evaluate(el => getComputedStyle(el).display), 'none');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(700);
    assert.equal(await page.locator('#writingBtn').textContent().then(t => t.trim()), '[ 离线 ]');
    assert.match(await page.locator('#byMeta').textContent(), /札幌/);
    assert.equal(await page.locator('#drawer #snowToggle').getAttribute('aria-pressed'), 'false');
    assert.equal(await page.locator('#profileBtn .avatar-frame').evaluate(el => getComputedStyle(el).display), 'none');
    assert.deepEqual(errors, []);
    await context.close();
    console.log('PASS R5 chat translation/inner-voice/contacts/date');
  }

  /* ===================== 2. 单聊设置 01–07 运行时消费与状态 ===================== */
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const requests = []; let delay = 0;
    await context.route(MOCK + '/**', async route => {
      const req = route.request();
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' } });
      let body = {}; try { body = JSON.parse(req.postData() || '{}'); } catch (_) {}
      requests.push(body);
      const replyText = requests.length === 2 ? '还有件事想告诉你。' : '收到啦。';
      if (delay) await new Promise(r => setTimeout(r, delay));
      if (body.stream === false) return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' }, body: JSON.stringify({ choices: [{ message: { content: replyText } }] }) });
      return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/event-stream' }, body: sseFor(replyText) });
    });
    await context.route('**/api/accounts/me', route => route.fulfill({ json: { ok: true, account: { id: 'MAO-FOUNDER000001', role: 'super_admin', status: 'active' } } }));
    await context.addInitScript(() => {
      if (localStorage.getItem('__r5_settings_seeded')) return;
      localStorage.setItem('__r5_settings_seeded', '1');
      localStorage.setItem('myProfile', JSON.stringify({ nickname: '设置测试', avatar: '' }));
      localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'A', name: '林深', persona: '安静', createdAt: 1 }]));
      const hist = []; for (let i = 0; i < 24; i++) hist.push({ mid: 'h' + i, role: i % 2 ? 'assistant' : 'user', from: i % 2 ? 'them' : 'me', type: 'text', text: '历史消息 ' + i, time: Date.now() - 50000 + i });
      localStorage.setItem('chat_history_A', JSON.stringify(hist));
      localStorage.setItem('v21_chat_settings_A', JSON.stringify({ contextCount: '10 条', timeAwareness: '关闭', bubbleMode: '单条', autoChat: true, soundMode: '静音', requestStream: false }));
      localStorage.setItem('chat_stream_A', '0');
      localStorage.setItem('api_profiles_v1', JSON.stringify([{ id: 'p1', name: 'mock', provider: 'custom', baseUrl: 'https://mock-maomao.test/v1', apiKey: 'synthetic-key', model: 'mock-model', temperature: 0.5, maxTokens: 256 }]));
      localStorage.setItem('api_active_profile', 'p1');
      localStorage.setItem('api_settings', JSON.stringify({ apiKey: 'synthetic-key', model: 'mock-model', baseUrl: 'https://mock-maomao.test/v1' }));
    });
    const page = await context.newPage();
    const errors = []; page.on('pageerror', e => errors.push(String(e.message).slice(0, 180)));
    await page.goto(server.origin + '/chat/v21/r21.html?chat=A&name=%E6%9E%97%E6%B7%B1&type=role', { waitUntil: 'domcontentloaded' });
    await page.locator('#p-chat.active').waitFor({ timeout: 10000 });
    await page.waitForTimeout(500);
    delay = 600;
    await page.locator('#messageInput').fill('测试上下文限制');
    await page.locator('#p-chat .composer button.send').click();
    await page.waitForFunction(() => document.querySelectorAll('#chatStream .status-typing').length === 1, null, { timeout: 2500 });
    assert.equal(await page.locator('#chatStream .status-typing').count(), 1, '生成期间应显示原稿 .status-typing');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('chat_history_A') || '[]').some(m => m.role === 'assistant' && m.text === '收到啦。'), null, { timeout: 8000 });
    await page.waitForTimeout(200);
    assert.equal(await page.locator('#chatStream .status-typing').count(), 0, '生成完成后应清除正在输入');
    const first = requests[0];
    assert.equal(first.stream, false, 'per-role 关闭流式必须实际生效');
    assert.equal(first.messages.length, 11, '上下文 10 条 + 系统提示 = 11');
    assert.equal(first.messages[1].content, '历史消息 15');
    assert.equal(/\[时间感知\]/.test(first.messages[0].content), false, '时间感知关闭时不得注入时间');
    // 自动续聊应持久化新内容。原文重复拦截由 chat-composer-button-boundary.browser.mjs 单独覆盖。
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('chat_history_A') || '[]').some(m => m.role === 'assistant' && m.text === '还有件事想告诉你。'), null, { timeout: 15000 });
    const newReplies = await page.evaluate(() => JSON.parse(localStorage.getItem('chat_history_A') || '[]').filter(m => m.role === 'assistant' && ['收到啦。', '还有件事想告诉你。'].includes(m.text)).map(m => m.text));
    assert.deepEqual(newReplies, ['收到啦。', '还有件事想告诉你。']);
    await waitForNode(() => requests.length >= 2, 8000, 'auto-chat second request');
    assert.ok(requests.length >= 2);
    assert.equal(requests[1].stream, false);
    // 虚拟时间开启后的系统提示
    await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('v21_chat_settings_A') || '{}'); s.timeAwareness = '虚拟时间'; s.virtualDate = '2030-01-02'; s.virtualTime = '08:30'; s.virtualScene = '咖啡馆'; s.autoChat = false; localStorage.setItem('v21_chat_settings_A', JSON.stringify(s)); });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#p-chat.active').waitFor({ timeout: 10000 });
    await page.waitForTimeout(400);
    const before = requests.length;
    const repliesBefore = await page.evaluate(() => JSON.parse(localStorage.getItem('chat_history_A') || '[]').filter(m => m.role === 'assistant' && m.text === '收到啦。').length);
    await page.locator('#messageInput').fill('测试虚拟时间');
    await page.locator('#p-chat .composer button.send').click();
    await page.waitForFunction(n => JSON.parse(localStorage.getItem('chat_history_A') || '[]').filter(m => m.role === 'assistant' && m.text === '收到啦。').length > n, repliesBefore, { timeout: 10000 });
    await waitForNode(() => requests.slice(before).some(r => /\[时间感知\][\s\S]*2030-01-02 08:30 咖啡馆/.test(String(r.messages?.[0]?.content || ''))), 10000, 'virtual-time request');
    const latest = requests[requests.length - 1];
    assert.match(latest.messages[0].content, /\[时间感知\][\s\S]*2030-01-02 08:30 咖啡馆/);
    assert.equal(requests.some(r => /样机/.test(String(r.messages?.[0]?.content || ''))), false);
    assert.equal(await page.locator('#chatStream').innerText().then(t => /样机/.test(t)), false, '自动聊天必须由正式运行时生成，不得残留 R07 样机回复');
    // 基本设置 05 的 UI 开关必须写入正式键并按角色 ID 生效（不能写显示名）
    await page.evaluate(() => { window.__r5SettingEvents = []; window.addEventListener('mao:chat-setting-change', e => window.__r5SettingEvents.push(e.detail)); window.go('chatSettings'); });
    await page.locator('#p-chatSettings .folder-head').filter({ hasText: '基本设置' }).click();
    await page.waitForTimeout(400);
    await page.locator('#p-chatSettings .setting-row').filter({ hasText: '聊天头像' }).click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('v21_chat_settings_A') || '{}').chatAvatar === true, null, { timeout: 3000 });
    const afterAvatar = await page.evaluate(() => JSON.parse(localStorage.getItem('v21_chat_settings_A') || '{}'));
    assert.equal(afterAvatar.chatAvatar, true, '聊天头像开关必须写入 v21_chat_settings_A');
    assert.equal(afterAvatar.chatPortraits, undefined);
    const avatarEvents = await page.evaluate(() => window.__r5SettingEvents);
    assert.ok(avatarEvents.some(e => e && e.id === 'A' && e.key === 'chatAvatar' && e.value === true), '必须广播正确角色 ID 的 mao:chat-setting-change');
    await page.evaluate(() => window.go('chat'));
    await page.locator('#p-chat.active').waitFor({ timeout: 5000 });
    await page.waitForFunction(() => document.querySelectorAll('#chatStream .chat-avatar-mini').length > 0, null, { timeout: 3000 });
    assert.ok(await page.locator('#chatStream .chat-avatar-mini').count() > 0, '开启聊天头像后正式聊天流必须渲染头像');
    await page.evaluate(() => { window.__r5SnowEvents = []; window.addEventListener('mao:chat-setting-change', e => window.__r5SnowEvents.push(e.detail)); window.go('chatSettings'); });
    await page.locator('#p-chatSettings .folder-head').filter({ hasText: '基本设置' }).click();
    await page.waitForTimeout(400);
    await page.locator('#p-chatSettings .setting-row').filter({ hasText: '文字积雪' }).click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('v21_chat_settings_A') || '{}').textSnow === false, null, { timeout: 3000 });
    assert.equal((await page.evaluate(() => JSON.parse(localStorage.getItem('v21_chat_settings_A') || '{}'))).textSnow, false, '文字积雪关闭必须写入正式键');
    assert.ok((await page.evaluate(() => window.__r5SnowEvents)).some(e => e && e.id === 'A' && e.key === 'textSnow' && e.value === false));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#p-chat.active').waitFor({ timeout: 10000 });
    await page.waitForFunction(() => document.querySelectorAll('#chatStream .chat-avatar-mini').length > 0, null, { timeout: 3000 });
    assert.ok(await page.locator('#chatStream .chat-avatar-mini').count() > 0, '刷新后聊天头像设置仍生效');
    assert.equal(await page.locator('#p-chat .r7-snow').evaluate(el => el.hidden), true, '关闭文字积雪后刷新不应再下雪');
    await page.evaluate(() => window.go('chatSettings'));
    await page.locator('#p-chatSettings .folder-head').filter({ hasText: '基本设置' }).click();
    await page.waitForTimeout(400);
    await page.locator('#p-chatSettings .setting-row').filter({ hasText: '文字积雪' }).click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('v21_chat_settings_A') || '{}').textSnow === true, null, { timeout: 3000 });
    await page.evaluate(() => window.go('chat'));
    await page.locator('#p-chat.active').waitFor({ timeout: 5000 });
    await page.waitForFunction(() => document.getElementById('p-chat')?.querySelector('.r7-snow')?.hidden === false, null, { timeout: 3000 });
    assert.equal(await page.locator('#p-chat .r7-snow').evaluate(el => el.hidden), false, '重新开启文字积雪后聊天页应恢复下雪');
    assert.deepEqual(errors, []);
    await context.close();
    console.log('PASS R5 chat settings runtime consumption');
  }

  /* ===================== 3. R3 API 预设重命名与弹性动画稳定性 ===================== */
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' });
    await context.route('**/api/accounts/me', route => route.fulfill({ json: { ok: true, account: { id: 'MAO-FOUNDER000001', role: 'super_admin', status: 'active' } } }));
    const page = await context.newPage();
    const errors = []; page.on('pageerror', e => errors.push(String(e.message).slice(0, 180)));
    const url = server.origin + '/settings/settings.html';
    await page.goto(url);
    await page.evaluate(origin => {
      localStorage.ai_custom_characters = JSON.stringify([{ id: 'r3', name: '测试角色', persona: 'test' }]);
      const rows = ['p1', 'p2'].map((id, i) => ({ id, name: id === 'p1' ? '主方案' : '备用方案', baseUrl: origin + '/v1', apiKey: 'key-' + i, model: 'test-' + id, maxTokens: 1024 * (i + 1), memoryCount: 2 }));
      localStorage.api_profiles_v1 = JSON.stringify(rows); localStorage.api_active_profile = 'p1'; localStorage.api_settings = JSON.stringify(rows[0]);
    }, server.origin);
    await page.goto(url);
    await page.locator('.lp-item[data-idx="1"]').waitFor({ state: 'visible', timeout: 5000 });
    await page.waitForTimeout(300);
    await page.locator('.lp-item[data-idx="1"]').tap();
    const host = page.locator('[data-v9-page="02"]');
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-v9-page="02"]');
      const r = el && el.shadowRoot;
      return !!(r && r.getElementById('providerTrigger') && r.getElementById('holo'));
    }, null, { timeout: 5000 });
    await page.waitForTimeout(800);
    const trigger = host.locator('#providerTrigger');
    const snap = () => host.evaluate(el => { const r = el.shadowRoot; const q = id => { const e = r.getElementById(id); const b = e.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)]; }; const holo = r.getElementById('holo'); return { trig: q('providerTrigger'), holo: q('holo'), cls: holo.className, inline: holo.getAttribute('style'), aria: holo.getAttribute('aria-hidden'), inert: holo.inert }; });
    const base = await snap();
    assert.equal(base.aria, 'true');
    // 正常打开/关闭 20 次：位置不漂移、class/inline 无累积、手机容器滚动位不逃逸
    for (let i = 0; i < 20; i++) {
      await trigger.tap();
      await page.waitForTimeout(640);
      assert.equal(await host.locator('#holo').evaluate(el => el.classList.contains('open')), true, '第 ' + (i + 1) + ' 次未打开');
      await host.locator('#holoClose').tap();
      await page.waitForFunction(() => !document.querySelector('[data-v9-page="02"]').shadowRoot.getElementById('holo').classList.contains('open'), null, { timeout: 2000 });
      await page.waitForTimeout(80);
    }
    await page.waitForTimeout(800);
    let s = await snap();
    assert.deepEqual(s.trig, base.trig, '连续开关后触发区不得位移');
    assert.deepEqual(s.holo, base.holo, '关闭后浮层位置必须复原');
    assert.equal(s.cls.trim(), 'holo'); assert.equal(s.inline, null);
    const shellScroll = await page.evaluate(() => ({ top: document.getElementById('phone').scrollTop, left: document.getElementById('phone').scrollLeft }));
    assert.deepEqual(shellScroll, { top: 0, left: 0 }, '反复操作后手机容器滚动位置必须归零');
    // 动画未结束时再次操作（关闭按钮提前点击）与快速重复点击
    for (let i = 0; i < 6; i++) {
      await trigger.tap(); await page.waitForTimeout(70);
      await host.evaluate(el => el.shadowRoot.getElementById('holoClose').click());
      await page.waitForFunction(() => !document.querySelector('[data-v9-page="02"]').shadowRoot.getElementById('holo').classList.contains('open'), null, { timeout: 2000 });
      await page.waitForTimeout(70);
    }
    for (let i = 0; i < 15; i++) { await host.evaluate(el => el.shadowRoot.getElementById('providerTrigger').click()); await page.waitForTimeout(18); }
    await page.waitForTimeout(900);
    if (await host.locator('#holo').evaluate(el => el.classList.contains('open'))) await host.evaluate(el => el.shadowRoot.getElementById('holoClose').click());
    await page.waitForTimeout(800);
    s = await snap();
    assert.deepEqual(s.trig, base.trig, '动画中途/快速点击后触发区不得位移');
    assert.deepEqual(s.holo, base.holo, '动画中途/快速点击后浮层必须稳定关闭原位');
    assert.equal(s.cls.trim(), 'holo'); assert.equal(s.inline, null);
    // 单击打开 -> 长按方案名 -> 隐藏重命名入口
    await trigger.tap();
    await page.waitForTimeout(700);
    const opt = host.locator('.holo-option.active');
    const ob = await opt.boundingBox();
    await page.mouse.move(ob.x + ob.width / 2, ob.y + ob.height / 2); await page.mouse.down(); await page.waitForTimeout(800); await page.mouse.up();
    await host.locator('#profileRenameAction').waitFor({ state: 'visible', timeout: 2000 });
    assert.equal(await host.locator('#profileRenameAction').isVisible(), true, '长按方案后应显示 [ RENAME ]');
    await host.locator('#profileRenameAction').tap();
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-v9-page="02"]')?.shadowRoot?.getElementById('profileRenameGlass');
      return el && getComputedStyle(el).visibility === 'visible';
    }, null, { timeout: 3000 });
    assert.equal(await host.locator('#profileRenameGlass').evaluate(el => getComputedStyle(el).visibility), 'visible');
    await host.locator('#profileRenameInput').fill('晨间方案');
    await host.locator('#profileRenameForm button[type=submit]').tap();
    await waitForNode(async () => (await page.evaluate(() => JSON.parse(localStorage.api_profiles_v1 || '[]')[0]?.name)) === '晨间方案', 5000, 'renamed profile saved');
    const stored = await page.evaluate(() => ({ rows: JSON.parse(localStorage.api_profiles_v1), active: localStorage.api_active_profile, mirror: JSON.parse(localStorage.api_settings) }));
    assert.equal(stored.rows[0].name, '晨间方案'); assert.equal(stored.rows[0].id, 'p1'); assert.equal(stored.rows[0].apiKey, 'key-0'); assert.equal(stored.rows[0].baseUrl, server.origin + '/v1');
    assert.equal(stored.active, 'p1'); assert.equal(stored.mirror.name, '晨间方案'); assert.equal(stored.mirror.apiKey, 'key-0');
    // 空名称提示与取消不修改
    await trigger.tap(); await page.waitForTimeout(700);
    const opt2 = host.locator('.holo-option').nth(1); const ob2 = await opt2.boundingBox();
    await page.mouse.move(ob2.x + ob2.width / 2, ob2.y + ob2.height / 2); await page.mouse.down(); await page.waitForTimeout(800); await page.mouse.up();
    await host.locator('#profileRenameAction').waitFor({ state: 'visible', timeout: 2000 });
    await host.locator('#profileRenameAction').tap();
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-v9-page="02"]')?.shadowRoot?.getElementById('profileRenameGlass');
      return el && getComputedStyle(el).visibility === 'visible';
    }, null, { timeout: 3000 });
    await host.locator('#profileRenameInput').fill('');
    await host.locator('#profileRenameForm button[type=submit]').tap();
    await waitForNode(async () => /请输入方案名称/.test(await host.locator('#profileRenameGlass .form-error').textContent()), 3000, 'empty name validation');
    assert.match(await host.locator('#profileRenameGlass .form-error').textContent(), /请输入方案名称/);
    await host.locator('#profileRenameForm [data-cancel]').tap();
    await page.waitForTimeout(300);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.api_profiles_v1).map(x => x.name)), ['晨间方案', '备用方案']);
    // 刷新恢复新名称
    await page.reload();
    await page.locator('.lp-item[data-idx="1"]').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('.lp-item[data-idx="1"]').tap();
    await page.waitForFunction(() => {
      const r = document.querySelector('[data-v9-page="02"]')?.shadowRoot;
      return r && r.getElementById('providerName')?.textContent.trim() === '晨间方案';
    }, null, { timeout: 5000 });
    assert.equal((await host.locator('#providerName').textContent()).trim(), '晨间方案');
    assert.deepEqual((await host.locator('.holo-option strong').allTextContents()).map(x => x.trim()), ['晨间方案', '备用方案']);
    assert.deepEqual(errors, []);
    await context.close();
    console.log('PASS R5 R3 preset rename & holo stability');
  }
  console.log('PASS R5 formal round5 regression');
} finally {
  await browser?.close();
  await server.close();
}
