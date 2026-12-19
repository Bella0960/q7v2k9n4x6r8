// 第七轮 P0-05：赴约正式请求读取当前激活面具与本人设定；切换/清空后同步；在途响应不串身份。
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const MOCK = 'https://mock-maomao.test/v1';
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
    requests.push({ body, raw });
    if (raw.includes('DATE_INFLIGHT_ALPHA')) {
      stallSeenResolve();
      await new Promise(r => { gateResolve = r; });
    }
    return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' }, body: JSON.stringify({ choices: [{ message: { content: '她放下画笔，抬头看了你一眼。' } }] }) });
  });
  await context.route('**/api/accounts/me', route => route.fulfill({ json: { ok: true, account: { id: 'MAO-FOUNDER000001', role: 'super_admin', status: 'active' } } }));
  const A = { id: 'mask_a', name: '设定甲', nickname: '甲赴约名', avatar: '', persona: 'DATE_USER_PERSONA_ALPHA', sign: '甲赴约签名', gender: '女', birthday: '2001-01-02', cover: '', age: '21', hobbies: '甲看展', likes: '甲咖啡', dislikes: '甲喧闹', wechatId: 'wx_alpha' };
  const B = { id: 'mask_b', name: '设定乙', nickname: '乙赴约名', avatar: '', persona: 'DATE_USER_PERSONA_BETA', sign: '乙赴约签名', gender: '男', birthday: '1998-03-04', cover: '', age: '33', hobbies: '乙爬山', likes: '乙茶', dislikes: '乙迟到', wechatId: 'wx_beta' };
  await context.addInitScript(({ A, B }) => {
    if (localStorage.getItem('__r7_date_seeded')) return;
    localStorage.setItem('__r7_date_seeded', '1');
    localStorage.setItem('myProfile', JSON.stringify({ ...A, about: A.persona }));
    localStorage.setItem('user_masks', JSON.stringify([A, B]));
    localStorage.setItem('active_mask_id', 'mask_a');
    localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'role_x', name: '林晚', worldBookIds: ['wx'], persona: '林晚是一名自由插画师，主画水彩和分镜。', tone: '温柔但嘴硬' }]));
    localStorage.setItem('phone_worldbooks', JSON.stringify([{ id: 'wx', title: '私设', scope: 'local', content: '林晚的私设：画具按颜色排列。' }]));
    localStorage.setItem('chat_worldbooks_role_x', JSON.stringify(['wx']));
    localStorage.setItem('chat_history_role_x', JSON.stringify([{ role: 'assistant', text: '旧赴约历史', time: Date.now() - 50000 }]));
    localStorage.setItem('chat_memories_role_x', JSON.stringify([]));
    localStorage.setItem('chat_rp_protocol_', '你是{{char}}。世界书：{{worldbook}}');
    localStorage.setItem('api_profiles_v1', JSON.stringify([{ id: 'p1', name: 'mock', provider: 'custom', baseUrl: 'https://mock-maomao.test/v1', apiKey: 'synthetic-date-key', model: 'mock-date-model', temperature: 0.6, maxTokens: 256 }]));
    localStorage.setItem('api_active_profile', 'p1');
    localStorage.setItem('api_settings', JSON.stringify({ apiKey: 'synthetic-date-key', model: 'mock-date-model', baseUrl: 'https://mock-maomao.test/v1' }));
    localStorage.setItem('sticker_libraries', '[]');
  }, { A, B });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message).slice(0, 180)));
  await page.goto(server.origin + '/chat/date/date.html?id=role_x' + encodeURIComponent('') , { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#dateInput', { timeout: 15000 });
  await page.waitForTimeout(800);
  const allReq = i => JSON.stringify(requests[i]?.body || {});
  const sysReq = i => String(requests[i]?.body?.messages?.[0]?.content || '') + '\n' + JSON.stringify(requests[i]?.body || {});
  const sendDate = async (text, expectCount) => {
    await page.fill('#dateInput', text);
    await page.click('#dateSend');
    const deadline = Date.now() + 10000;
    while (requests.length < expectCount && Date.now() < deadline) await page.waitForTimeout(50);
    assert.ok(requests.length >= expectCount, '等待赴约请求超时: ' + text);
  };

  // 1. 甲身份进入赴约请求
  await sendDate('DATE_ALPHA_MSG', 1);
  await page.waitForTimeout(300);
  const req1 = sysReq(0);
  assert.match(req1, /DATE_USER_PERSONA_ALPHA/, '甲本人设定必须进入赴约请求');
  assert.match(req1, /甲赴约名/, '甲昵称必须进入赴约请求');
  assert.match(req1, /甲看展/, '甲爱好应进入赴约请求');
  assert.match(req1, /画具按颜色排列/, '原有世界书必须保留');
  assert.match(req1, /林晚是一名自由插画师/, '原角色人设必须保留');
  assert.equal(/DATE_USER_PERSONA_BETA|乙赴约名|乙爬山|乙赴约签名/.test(req1), false, '赴约甲请求不得包含乙资料');

  // 2. 切换乙后新一轮请求只读取乙
  await page.evaluate(() => MaskSystem.applyMask('mask_b'));
  await sendDate('DATE_BETA_MSG', 2);
  await page.waitForTimeout(300);
  const req2 = sysReq(1);
  assert.match(req2, /DATE_USER_PERSONA_BETA/);
  assert.match(req2, /乙赴约名/);
  assert.match(req2, /乙爬山/);
  assert.equal(/DATE_USER_PERSONA_ALPHA|甲赴约名|甲看展|甲赴约签名/.test(req2), false, '赴约乙请求不得残留甲资料');

  // 3. 清空乙本人设定后不再注入
  await page.evaluate(() => {
    const eff = MaskSystem.getActiveIdentity().profile; eff.about = ''; eff.persona = ''; MaskSystem.syncActiveFromProfile(eff);
    const p = JSON.parse(localStorage.getItem('myProfile') || '{}'); p.about = ''; p.persona = ''; localStorage.setItem('myProfile', JSON.stringify(p));
  });
  await sendDate('DATE_CLEAR_MSG', 3);
  await page.waitForTimeout(300);
  const req3 = sysReq(2);
  assert.equal(/DATE_USER_PERSONA_BETA|DATE_USER_PERSONA_ALPHA/.test(req3), false, '清空后不得继续注入旧本人设定');
  assert.match(req3, /乙赴约名/);

  // 4. 在途切换：甲发起请求，等待时切到乙；响应仍归赴约历史，不串当前身份
  await page.evaluate((persona) => {
    const masks = MaskSystem.getMasks(); const b = masks.find(m => m.id === 'mask_b'); b.persona = persona; b.about = persona; MaskSystem.saveMasks(masks);
    MaskSystem.applyMask('mask_a');
  }, 'DATE_USER_PERSONA_BETA');
  await page.fill('#dateInput', 'DATE_INFLIGHT_ALPHA');
  await page.click('#dateSend');
  await Promise.race([stallSeen, new Promise((_, rej) => setTimeout(() => rej(new Error('date stall not reached')), 8000))]);
  assert.match(sysReq(3), /DATE_USER_PERSONA_ALPHA/, '赴约在途请求应固定甲设定');
  await page.evaluate(() => MaskSystem.applyMask('mask_b'));
  gateResolve();
  await page.waitForTimeout(1200);
  const after = await page.evaluate(() => ({ active: MaskSystem.getActiveId(), eff: MaskSystem.getEffectiveProfile(), history: localStorage.getItem('chat_history_role_x'), date: localStorage.getItem('date_history_role_x') || '' }));
  assert.equal(after.active, 'mask_b');
  assert.equal(after.eff.nickname, '乙赴约名');
  assert.equal(after.eff.persona, 'DATE_USER_PERSONA_BETA');
  // 至少确认迟到响应没有把当前身份改回甲，且请求数量不因切换而重发
  assert.equal(requests.length, 4, '切换面具不得重发已发出的赴约请求');
  assert.equal(/synthetic-date-key/.test(sysReq(0)), false, '系统提示不得包含 API Key');

  assert.deepEqual(errors, []);
  console.log('PASS R7 date AI current-mask identity/persona and in-flight switch');
} finally {
  await browser?.close();
  await server.close();
}
