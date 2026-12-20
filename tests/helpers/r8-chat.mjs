import { chromium } from 'playwright';
import { startPwaBuiltServer } from './pwa-built-server.mjs';

const MOCK = 'https://mock-maomao.test/v1';
const sseFor = text => String(text).match(/[\s\S]{1,8}/g).map(p => 'data: ' + JSON.stringify({ choices: [{ delta: { content: p } }] }) + '\n\n').join('') + 'data: [DONE]\n\n';
export async function withChat(responses, run) {
const server = await startPwaBuiltServer({ root: 'dist' });
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
  const context = await browser.newContext({ viewport: { width: 411, height: 818 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const requests = [];
  await context.route(MOCK + '/**', async route => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' } });
    const raw = req.postData() || '{}';
    let body = {}; try { body = JSON.parse(raw); } catch (_) {}
    requests.push({ body, raw, url: req.url() });
    const content = responses.shift();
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
  await page.goto(server.origin + '/chat/v21/r21.html?chat=A&name=' + encodeURIComponent('林深') + '&type=role', { waitUntil: 'domcontentloaded' });
  await page.locator('#p-chat.active').waitFor({ timeout: 10000 });
  page.setDefaultTimeout(6000);
  async function send(text) {
    await page.locator('#messageInput').fill(text);
    await page.locator('#p-chat .composer button.send').click();
  }
  await run({page,requests,send});
} finally {
  await browser?.close();
  await server.close();
}
}
