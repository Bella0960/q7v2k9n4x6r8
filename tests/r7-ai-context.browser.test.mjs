// 第七轮 P0-05：单聊/群聊正式请求读取当前面具与本人设定；清空后不注入旧内容；在途切换不串身份/会话。
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const MOCK = 'https://mock-maomao.test/v1';
const sseFor = text => String(text).match(/[\s\S]{1,8}/g).map(p => 'data: ' + JSON.stringify({ choices: [{ delta: { content: p } }] }) + '\n\n').join('') + 'data: [DONE]\n\n';
const server = await startPwaBuiltServer({ root: 'dist' });
let browser;
let gateResolve = null;
let stallSeenResolve = null;
const stallSeen = new Promise(r => { stallSeenResolve = r; });
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const requests = [];
  await context.route(MOCK + '/**', async route => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' } });
    const raw = req.postData() || '{}';
    let body = {}; try { body = JSON.parse(raw); } catch (_) {}
    requests.push({ body, raw, url: req.url() });
    if (raw.includes('INFLIGHT_ALPHA_MSG')) {
      stallSeenResolve();
      await new Promise(r => { gateResolve = r; });
    }
    const content = '收到，我在。';
    if (body.stream === false) return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' }, body: JSON.stringify({ choices: [{ message: { content } }] }) });
    return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/event-stream' }, body: sseFor(content) });
  });
  await context.route('**/api/accounts/me', route => route.fulfill({ json: { ok: true, account: { id: 'MAO-FOUNDER000001', role: 'super_admin', status: 'active' } } }));
  const A = { id: 'mask_a', name: '设定甲', nickname: '甲昵称', avatar: '', persona: 'USER_PERSONA_ALPHA_UNIQUE', sign: '甲签名', gender: '女', birthday: '2001-01-02', cover: '', age: '21', hobbies: '甲爱好', likes: '', dislikes: '', wechatId: 'wx_alpha' };
  const B = { id: 'mask_b', name: '设定乙', nickname: '乙昵称', avatar: '', persona: 'USER_PERSONA_BETA_UNIQUE', sign: '乙签名', gender: '男', birthday: '1998-03-04', cover: '', age: '33', hobbies: '乙爱好', likes: '', dislikes: '', wechatId: 'wx_beta' };
  await context.addInitScript(({ A, B }) => {
    if (localStorage.getItem('__r7_ai_seeded')) return;
    localStorage.setItem('__r7_ai_seeded', '1');
    localStorage.setItem('myProfile', JSON.stringify({ ...A, about: A.persona }));
    localStorage.setItem('user_masks', JSON.stringify([A, B]));
    localStorage.setItem('active_mask_id', 'mask_a');
    localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'A', name: '林深', persona: 'CHARACTER_PERSONA_ALPHA', signature: '角色签名', createdAt: 1 }]));
    localStorage.setItem('phone_groups', JSON.stringify([{ id: 'G', name: '测试群', groupName: '测试群', type: 'group', owner: 'me', members: [{ id: 'A', name: '林深' }], preferences: { myNickname: '群昵称甲' }, settings: { autoTalkEnabled: false } }]));
    localStorage.setItem('chat_history_A', JSON.stringify([]));
    localStorage.setItem('chat_history_G', JSON.stringify([]));
    localStorage.setItem('api_profiles_v1', JSON.stringify([{ id: 'p1', name: 'mock', provider: 'custom', baseUrl: 'https://mock-maomao.test/v1', apiKey: 'synthetic-key-r7-ai', model: 'mock-model', temperature: 0.5, maxTokens: 256 }]));
    localStorage.setItem('api_active_profile', 'p1');
    localStorage.setItem('api_settings', JSON.stringify({ apiKey: 'synthetic-key-r7-ai', model: 'mock-model', baseUrl: 'https://mock-maomao.test/v1' }));
    localStorage.setItem('sticker_libraries', '[]');
  }, { A, B });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message).slice(0, 180)));
  const sendAndWait = async (text, expectedRequestCount) => {
    const before = requests.length;
    await page.locator('#messageInput').fill(text);
    await page.locator('#p-chat .composer button.send').click();
    await page.waitForFunction(n => JSON.parse(localStorage.getItem('chat_history_A') || localStorage.getItem('chat_history_G') || '[]').some(m => m.role === 'assistant' && m.text === '收到，我在。') && true, before, { timeout: 10000 }).catch(() => {});
    const deadline = Date.now() + 10000;
    while (requests.length < expectedRequestCount && Date.now() < deadline) await page.waitForTimeout(40);
    await page.waitForFunction((text) => {
      const id = location.search.includes('chat=G') ? 'G' : 'A';
      const h = JSON.parse(localStorage.getItem('chat_history_' + id) || '[]');
      return h.some(m => m.role === 'assistant' && m.text === '收到，我在。') && h.some(m => m.role === 'user' && m.text === text);
    }, text, { timeout: 10000 });
  };
  const systemOf = idx => String(requests[idx]?.body?.messages?.[0]?.content || '');
  const allOf = idx => JSON.stringify(requests[idx]?.body || {});

  // 1. 单聊 - 激活甲：正式请求使用甲昵称 + 甲本人设定，并且明确不是 AI 角色人设
  await page.goto(server.origin + '/chat/v21/r21.html?chat=A&name=' + encodeURIComponent('林深') + '&type=role', { waitUntil: 'domcontentloaded' });
  await page.locator('#p-chat.active').waitFor({ timeout: 10000 });
  await sendAndWait('SINGLE_ALPHA_MSG', 1);
  assert.equal(requests.length, 1, '单聊甲应发起 1 次请求');
  const sys1 = systemOf(0);
  assert.match(sys1, /USER_PERSONA_ALPHA_UNIQUE/, '甲本人设定必须进入正式请求');
  assert.match(sys1, /\[当前用户身份 \/ 本人设定\]/);
  assert.match(sys1, /不是你的角色人设/);
  assert.match(sys1, /CHARACTER_PERSONA_ALPHA/, 'AI 角色人设必须保留');
  assert.match(sys1, /甲昵称/);
  assert.equal(/USER_PERSONA_BETA_UNIQUE|乙昵称|乙签名/.test(sys1), false, '请求不得包含未激活面具的私有资料');
  let histA = await page.evaluate(() => JSON.parse(localStorage.getItem('chat_history_A') || '[]'));
  const user1 = histA.find(m => m.role === 'user' && m.text === 'SINGLE_ALPHA_MSG');
  assert.equal(user1.userName, '甲昵称');
  assert.equal(user1.userMaskId, 'mask_a');

  // 2. 切换为乙：下一次请求只读取乙，旧消息发送者显示不被批量改写
  await page.evaluate(() => MaskSystem.applyMask('mask_b'));
  await sendAndWait('SINGLE_BETA_MSG', 2);
  assert.equal(requests.length, 2);
  const sys2 = systemOf(1);
  assert.match(sys2, /USER_PERSONA_BETA_UNIQUE/);
  assert.match(sys2, /乙昵称/);
  assert.equal(/USER_PERSONA_ALPHA_UNIQUE|甲昵称|甲签名|甲爱好/.test(sys2), false, '乙请求不得混入甲本人设定');
  assert.match(sys2, /CHARACTER_PERSONA_ALPHA/);
  histA = await page.evaluate(() => JSON.parse(localStorage.getItem('chat_history_A') || '[]'));
  const user2 = histA.find(m => m.role === 'user' && m.text === 'SINGLE_BETA_MSG');
  assert.equal(user2.userName, '乙昵称');
  assert.equal(user2.userMaskId, 'mask_b');
  assert.equal(histA.find(m => m.text === 'SINGLE_ALPHA_MSG').userName, '甲昵称', '切换面具不得批量改写历史消息发送者');
  assert.equal(histA.find(m => m.text === 'SINGLE_ALPHA_MSG').userMaskId, 'mask_a');
  assert.equal(await page.evaluate(() => MaskSystem.getEffectiveProfile().nickname), '乙昵称');

  // 3. 清空乙本人设定：后续请求不得继续注入旧内容
  await page.evaluate(() => {
    const eff = MaskSystem.getActiveIdentity().profile;
    eff.about = ''; eff.persona = '';
    MaskSystem.syncActiveFromProfile(eff);
    const p = JSON.parse(localStorage.getItem('myProfile') || '{}');
    p.about = ''; p.persona = '';
    localStorage.setItem('myProfile', JSON.stringify(p));
  });
  await sendAndWait('SINGLE_CLEAR_MSG', 3);
  const sys3 = systemOf(2);
  assert.equal(/USER_PERSONA_BETA_UNIQUE/.test(sys3), false, '清空本人设定后不得继续注入旧内容');
  assert.equal(/\[当前用户身份 \/ 本人设定\]/.test(sys3), false, '空本人设定不应生成空注入段');
  assert.match(sys3, /乙昵称/);
  assert.match(sys3, /CHARACTER_PERSONA_ALPHA/);
  histA = await page.evaluate(() => JSON.parse(localStorage.getItem('chat_history_A') || '[]'));
  assert.equal(histA.find(m => m.text === 'SINGLE_CLEAR_MSG').userMaskId, 'mask_b');

  // 4. 在途请求：甲发起，等待响应期间切换为乙；迟到响应仍写回原会话，身份归属保持甲，不串群聊
  await page.evaluate((persona) => {
    const masks = MaskSystem.getMasks(); const b = masks.find(m => m.id === 'mask_b');
    b.persona = persona; b.about = persona; MaskSystem.saveMasks(masks);
    MaskSystem.applyMask('mask_a');
  }, 'USER_PERSONA_BETA_UNIQUE');
  const beforeInflight = requests.length;
  await page.locator('#messageInput').fill('INFLIGHT_ALPHA_MSG');
  await page.locator('#p-chat .composer button.send').click();
  await Promise.race([stallSeen, new Promise((_, rej) => setTimeout(() => rej(new Error('stall request not reached')), 8000))]);
  assert.match(systemOf(beforeInflight), /USER_PERSONA_ALPHA_UNIQUE/, '在途请求发出时应已固定甲身份');
  const inflightUser = await page.evaluate(() => JSON.parse(localStorage.getItem('chat_history_A') || '[]').find(m => m.text === 'INFLIGHT_ALPHA_MSG'));
  assert.equal(inflightUser.userName, '甲昵称');
  assert.equal(inflightUser.userMaskId, 'mask_a');
  await page.evaluate(() => MaskSystem.applyMask('mask_b'));
  gateResolve();
  await page.waitForFunction(() => {
    const h = JSON.parse(localStorage.getItem('chat_history_A') || '[]');
    const i = h.findIndex(m => m.role === 'user' && m.text === 'INFLIGHT_ALPHA_MSG');
    return i >= 0 && h.slice(i + 1).some(m => m.role === 'assistant' && m.text === '收到，我在。');
  }, null, { timeout: 10000 });
  const afterInflight = await page.evaluate(() => ({
    histA: JSON.parse(localStorage.getItem('chat_history_A') || '[]'),
    histG: JSON.parse(localStorage.getItem('chat_history_G') || '[]'),
    active: MaskSystem.getActiveId(),
    eff: MaskSystem.getEffectiveProfile()
  }));
  assert.equal(afterInflight.active, 'mask_b', '在途响应不得把当前激活面具改回甲');
  assert.equal(afterInflight.eff.nickname, '乙昵称');
  assert.equal(afterInflight.eff.persona, 'USER_PERSONA_BETA_UNIQUE');
  const latestUser = afterInflight.histA.find(m => m.text === 'INFLIGHT_ALPHA_MSG');
  assert.equal(latestUser.userName, '甲昵称');
  assert.equal(latestUser.userMaskId, 'mask_a');
  assert.equal(afterInflight.histA.filter(m => m.role === 'assistant' && m.text === '收到，我在。').length, 4, '在途响应必须写回原单聊会话');
  assert.equal(afterInflight.histA.at(-1).role, 'assistant', '迟到响应应追加在原会话尾部');
  assert.equal(afterInflight.histG.length, 0, '单聊在途响应不得写入群聊');
  assert.equal(requests.length, beforeInflight + 1, '切换面具不得重发已发出的请求');

  // 5. 群聊：读取当前面具设定 + 本群昵称覆盖；更新本群昵称后旧消息保留旧称，新请求用新称
  await page.evaluate(() => MaskSystem.applyMask('mask_a'));
  await page.goto(server.origin + '/chat/v21/r21.html?chat=G&name=' + encodeURIComponent('测试群') + '&type=group', { waitUntil: 'domcontentloaded' });
  await page.locator('#p-chat.active').waitFor({ timeout: 10000 });
  await sendAndWait('GROUP_ALPHA_MSG', requests.length + 1);
  const gIdx1 = requests.length - 1;
  const gSys1 = systemOf(gIdx1);
  assert.match(gSys1, /USER_PERSONA_ALPHA_UNIQUE/, '群聊必须读取当前激活面具本人设定');
  assert.match(gSys1, /\[用户在本群的昵称\]\n群昵称甲/, '群聊必须注入本群昵称覆盖');
  assert.match(gSys1, /CHARACTER_PERSONA_ALPHA/);
  assert.equal(/USER_PERSONA_BETA_UNIQUE|乙昵称|乙签名/.test(gSys1), false, '群聊不得读取未激活面具资料');
  let histG = await page.evaluate(() => JSON.parse(localStorage.getItem('chat_history_G') || '[]'));
  const gUser1 = histG.find(m => m.role === 'user' && m.text === 'GROUP_ALPHA_MSG');
  assert.equal(gUser1.userName, '群昵称甲');
  assert.equal(gUser1.userMaskId, 'mask_a');
  // 更新本群昵称为群昵称乙
  await page.evaluate(() => {
    const gs = JSON.parse(localStorage.getItem('phone_groups') || '[]');
    gs.find(g => g.id === 'G').preferences.myNickname = '群昵称乙';
    localStorage.setItem('phone_groups', JSON.stringify(gs));
  });
  await sendAndWait('GROUP_ALPHA_MSG_2', requests.length + 1);
  const gSys2 = systemOf(requests.length - 1);
  assert.match(gSys2, /\[用户在本群的昵称\]\n群昵称乙/);
  assert.equal(/群昵称甲/.test(gSys2), false, '更新群昵称后新请求不得继续使用旧群昵称');
  histG = await page.evaluate(() => JSON.parse(localStorage.getItem('chat_history_G') || '[]'));
  assert.equal(histG.find(m => m.text === 'GROUP_ALPHA_MSG_2').userName, '群昵称乙');
  assert.equal(histG.find(m => m.text === 'GROUP_ALPHA_MSG').userName, '群昵称甲', '后续群昵称修改不得重写旧消息显示名');
  // 群聊中切换为乙后请求读取乙设定，且不串单聊历史
  await page.evaluate(() => MaskSystem.applyMask('mask_b'));
  await sendAndWait('GROUP_BETA_MSG', requests.length + 1);
  const gSys3 = systemOf(requests.length - 1);
  assert.match(gSys3, /USER_PERSONA_BETA_UNIQUE/);
  assert.equal(/USER_PERSONA_ALPHA_UNIQUE|甲签名/.test(gSys3), false, '群聊乙请求不得混入甲设定');
  histG = await page.evaluate(() => JSON.parse(localStorage.getItem('chat_history_G') || '[]'));
  assert.equal(histG.find(m => m.text === 'GROUP_BETA_MSG').userMaskId, 'mask_b');
  const finalHistA = await page.evaluate(() => JSON.parse(localStorage.getItem('chat_history_A') || '[]'));
  assert.equal(finalHistA.some(m => m.text.startsWith('GROUP_')), false, '群聊消息不得写入单聊历史');
  assert.equal(histG.some(m => m.text.startsWith('SINGLE_')), false, '单聊消息不得写入群聊历史');
  // 无未授权字段泄漏
  assert.equal(/synthetic-key-r7-ai/.test(systemOf(0)), false, '系统提示不得包含 API Key');

  assert.deepEqual(errors, []);
  console.log('PASS R7 single/group AI identity, persona clear, in-flight mask switch');
} finally {
  await browser?.close();
  await server.close();
}
