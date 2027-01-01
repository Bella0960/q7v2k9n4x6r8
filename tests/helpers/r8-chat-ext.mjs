import { chromium, webkit } from 'playwright';
import { startPwaBuiltServer } from './pwa-built-server.mjs';

const DEFAULT_MOCK = 'https://mock-maomao.test/v1';
const sseFor = (text, chunkSize = 8) => String(text).match(new RegExp('[\\s\\S]{1,' + chunkSize + '}', 'g')).map(p => 'data: ' + JSON.stringify({ choices: [{ delta: { content: p } }] }) + '\n\n').join('') + 'data: [DONE]\n\n';

export async function installChatAccountFixture(context, origin, authenticated = false) {
  await context.route('**/api/accounts/me', route => route.fulfill({ json: { ok: true, account: { id: 'MAO-FOUNDER000001', role: 'super_admin', status: 'active' } } }));
  if (authenticated) {
    await context.route(url => url.origin === origin && /^(?:\/chat\/v21\/(?:r21|home)|\/wallet\/family-cards)\.html$/.test(url.pathname), async route => {
      const response = await route.fetch();
      const html = (await response.text()).replace(/<head>/i, '$&<meta name="mao-account-id" content="MAO-FOUNDER000001"><meta name="mao-account-role" content="super_admin"><script src="/shared/js/mao-account-scope.js"><' + '/script>');
      await route.fulfill({ response, body: html });
    });
  }
}

export async function withChatExt(options, run) {
  const opts = options || {};
  const responses = Array.isArray(opts.responses) ? opts.responses.slice() : [];
  const requests = [];
  const server = await startPwaBuiltServer({ root: opts.distRoot || 'dist' });
  let browser;
  try {
    browser = opts.engine === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
    const context = await browser.newContext({ viewport: opts.viewport || { width: 411, height: 818 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    await context.route(DEFAULT_MOCK + '/**', async route => {
      const req = route.request();
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' } });
      const raw = req.postData() || '{}';
      let body = {}; try { body = JSON.parse(raw); } catch (_) {}
      requests.push({ body, raw, url: req.url(), headers: req.headers() });
      if (opts.onRequest) {
        const handled = await opts.onRequest({ req, route, body, raw, requests, responses });
        if (handled) return;
      }
      if (/\/images\/generations(?:\?|$)/.test(req.url())) {
        const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lP6cWQAAAABJRU5ErkJggg==';
        return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' }, body: JSON.stringify({ data: [{ b64_json: png }] }) });
      }
      let item = responses.shift();
      if (typeof item === 'function') item = await item({ body, raw, req, requests });
      let content = ''; let status = 200;
      if (item && typeof item === 'object') { content = item.content != null ? item.content : ''; status = item.status || 200; }
      else content = item == null ? '' : String(item);
      if (status !== 200) return route.fulfill({ status, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' }, body: JSON.stringify({ error: { message: content || 'mock error' } }) });
      if (body.stream === false) return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' }, body: JSON.stringify({ choices: [{ message: { content } }] }) });
      return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/event-stream' }, body: sseFor(content, opts.chunkSize || 8) });
    });
    await installChatAccountFixture(context, server.origin, opts.authenticatedFixture === true);
    const A = { id: 'mask_a', name: '设定甲', nickname: '甲昵称', avatar: '', persona: 'USER_PERSONA_ALPHA_UNIQUE', sign: '甲签名', gender: '女', birthday: '2001-01-02', cover: '', age: '21', hobbies: '甲爱好', likes: '', dislikes: '', wechatId: 'wx_alpha' };
    const B = { id: 'mask_b', name: '设定乙', nickname: '乙昵称', avatar: '', persona: 'USER_PERSONA_BETA_UNIQUE', sign: '乙签名', gender: '男', birthday: '1998-03-04', cover: '', age: '33', hobbies: '乙爱好', likes: '', dislikes: '', wechatId: 'wx_beta' };
    const characters = opts.characters || [{ id: 'A', name: '林深', persona: 'CHARACTER_PERSONA_ALPHA', signature: '角色签名', createdAt: 1 }];
    const groups = opts.groups || [{ id: 'G', name: '测试群', groupName: '测试群', type: 'group', owner: 'me', members: [{ id: 'A', name: '林深' }], preferences: { myNickname: '群昵称甲' }, settings: { autoTalkEnabled: false } }];
    const extraSeed = opts.extraSeed || {};
    const apiBaseUrl = opts.apiBaseUrl || DEFAULT_MOCK;
    await context.addInitScript(({ A, B, characters, groups, extraSeed, imageModel, defaultTextSnow, callInitiate, callDnd, apiBaseUrl }) => {
      if (localStorage.getItem('__r7_ai_seeded')) return;
      localStorage.setItem('__r7_ai_seeded', '1');
      localStorage.setItem('myProfile', JSON.stringify({ ...A, about: A.persona }));
      localStorage.setItem('user_masks', JSON.stringify([A, B]));
      localStorage.setItem('active_mask_id', 'mask_a');
      localStorage.setItem('ai_custom_characters', JSON.stringify(characters));
      localStorage.setItem('phone_groups', JSON.stringify(groups));
      localStorage.setItem('chat_history_A', JSON.stringify([]));
      localStorage.setItem('chat_history_G', JSON.stringify([]));
      if (characters.some(c => c.id === 'B')) localStorage.setItem('chat_history_B', JSON.stringify([]));
      if (characters.some(c => c.id === 'C')) localStorage.setItem('chat_history_C', JSON.stringify([]));
      const apiProfile = { id: 'p1', name: 'mock', provider: 'custom', baseUrl: apiBaseUrl, apiKey: 'synthetic-key-r7-ai', model: 'mock-model', temperature: 0.5, maxTokens: 512 };
      const apiSettings = { apiKey: 'synthetic-key-r7-ai', model: 'mock-model', baseUrl: apiBaseUrl };
      if (imageModel) { apiProfile.imageModel = imageModel; apiSettings.imageModel = imageModel; }
      localStorage.setItem('api_profiles_v1', JSON.stringify([apiProfile]));
      localStorage.setItem('api_active_profile', 'p1');
      localStorage.setItem('api_settings', JSON.stringify(apiSettings));
      localStorage.setItem('sticker_libraries', '[]');
      if (callInitiate === true) localStorage.setItem('call_ai_initiate', 'true');
      else if (callInitiate === false) localStorage.setItem('call_ai_initiate', 'false');
      if (callDnd === true) localStorage.setItem('call_dnd', 'true');
      else if (callDnd === false) localStorage.setItem('call_dnd', 'false');
      if (defaultTextSnow === false) {
        for (const c of characters) localStorage.setItem('v19_archive_text_snow:' + c.id, 'off');
      }
      for (const [k, v] of Object.entries(extraSeed || {})) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    }, { A, B, characters, groups, extraSeed, imageModel: opts.imageModel || '', defaultTextSnow: opts.defaultTextSnow, callInitiate: opts.callInitiate, callDnd: opts.callDnd, apiBaseUrl });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(String(error && error.message || error)));
    const chatId = opts.chatId || 'A';
    const chatName = opts.chatName || (characters.find(c => String(c.id) === String(chatId))?.name) || '林深';
    const chatType = opts.chatType || 'role';
    const target = opts.chatPage || ('/chat/v21/r21.html?chat=' + encodeURIComponent(chatId) + '&name=' + encodeURIComponent(chatName) + '&type=' + chatType);
    await page.goto(server.origin + target, { waitUntil: 'domcontentloaded' });
    await page.locator('#p-chat.active').waitFor({ timeout: 10000 });
    page.setDefaultTimeout(opts.timeout || 8000);
    async function send(text) {
      // 上一次回复写入 localStorage 后仍可能尚未释放会话生成锁；等运行时就绪再发送，避免点击被 BUSY 门禁忽略。
      await page.waitForFunction(id => {
        const runtime = window.MaoV21Chat;
        return !runtime || typeof runtime.isBusy !== 'function' || !runtime.isBusy(id);
      }, chatId);
      await page.locator('#messageInput').fill(text);
      await page.locator('#p-chat .composer button.send').click();
    }
    await run({ page, requests, send, responses, server, context });
    if (pageErrors.length) throw new Error('Unexpected page errors: ' + pageErrors.slice(0, 5).join(' | '));
  } finally {
    await browser?.close();
    await server.close();
  }
}
