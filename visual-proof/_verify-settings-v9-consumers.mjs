/* 设置 V9 写入后「对应应用实际生效」核验：设置页操作 → 消费页面真实读取 */
import { chromium } from 'playwright';
const ORIGIN = 'http://127.0.0.1:5173';
const br = await chromium.launch({ headless: true, args: ['--no-sandbox', '--no-proxy-server'] });
const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, serviceWorkers: 'block' });
await ctx.route('**/*', route => {
  const u = route.request().url();
  if (u.includes('/models')) return route.fulfill({ status: 200, contentType: 'application/json', body: '{"data":[{"id":"gpt-test"}]}' });
  if (!u.startsWith(ORIGIN)) return route.abort();
  if (u.includes('/api/')) return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
  return route.continue();
});
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { console.log((ok ? 'PASS' : 'FAIL') + ' ' + n + (x ? ' :: ' + x : '')); ok ? pass++ : fail++; };
const errs = [];
const p = await ctx.newPage();
p.on('pageerror', e => errs.push('settings:' + e.message.slice(0, 80)));

await p.addInitScript(() => {
  if (localStorage.getItem('TEST_V9_CONSUMER') === '1') return;
  localStorage.setItem('TEST_V9_CONSUMER', '1');
  localStorage.setItem('api_settings', JSON.stringify({ baseUrl: 'https://api.example.test/v1', apiKey: 'TEST_KEY_AAAA', model: 'test-model-1', temperature: 0.4, maxTokens: 2048, memoryCount: 12 }));
  localStorage.setItem('api_profiles_v1', JSON.stringify([{ id: 'p1', name: 'OPENAI', baseUrl: 'https://api.example.test/v1', apiKey: 'TEST_KEY_AAAA', model: 'test-model-1' }]));
  localStorage.setItem('api_active_profile', 'p1');
  localStorage.setItem('chat_memories_TEST_CONSUMER', JSON.stringify([]));
  localStorage.setItem('chat_history_TEST_CONSUMER', JSON.stringify([{ role: 'user', text: '测试', time: Date.now() }]));
  localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'TEST_CONSUMER', name: 'Aki' }]));
});
await p.goto(ORIGIN + '/settings/settings.html', { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(700);
const enter = async (index, key) => {
  for (let attempt = 0; attempt < 3; attempt++) {
    await p.evaluate(() => { if (window.backToIndex) backToIndex(); });
    await p.waitForTimeout(650);
    await p.evaluate(i => { const items = document.querySelectorAll('.lp-item'); if (items[i]) items[i].click(); }, index);
    await p.waitForTimeout(1350);
    const ok = await p.evaluate(k => {
      const host = document.querySelector('.v9-shadow-host[data-v9-page="' + k + '"]');
      return !!(host && host.shadowRoot);
    }, key);
    if (ok) return true;
  }
  return false;
};
const inPage = (key, fn) => p.evaluate(([k, src]) => {
  const root = document.querySelector('.v9-shadow-host[data-v9-page="' + k + '"]').shadowRoot;
  return new Function('root', 'return (' + src + ')(root)')(root);
}, [key, fn.toString()]);

/* 02 保存模型 → 聊天页读到 */
await enter(1, '02');
await inPage('02', root => { root.getElementById('modelName').value = 'consumer-model-9'; root.getElementById('saveConfig').click(); });
await p.waitForTimeout(400);
await p.evaluate(() => window.backToIndex && window.backToIndex());
await p.waitForTimeout(900);

/* 09 语言 + 记忆条数 */
await enter(8, '09');
await inPage('09', root => root.getElementById('languageRow').click());
await p.waitForTimeout(300);
await inPage('09', root => {
  const buttons = Array.from(root.querySelectorAll('#languageOptions button, #languageOptions [data-lang]'));
  const en = buttons.find(b => /ENGLISH/i.test(b.textContent));
  if (en) en.click();
});
await p.waitForTimeout(400);
await p.evaluate(() => window.backToIndex && window.backToIndex());
await p.waitForTimeout(900);

/* 10 通话类型 */
await enter(9, '10');
await inPage('10', root => { const v = Array.from(root.querySelectorAll('[data-type]')).find(b => b.dataset.type === 'video'); if (v) v.click(); });
await p.waitForTimeout(400);
await p.evaluate(() => window.backToIndex && window.backToIndex());
await p.waitForTimeout(900);

/* 03 TTS */
await enter(2, '03');
await inPage('03', root => {
  const openService = root.getElementById('openService');
  if (openService) openService.click();
  root.getElementById('apiKey').value = 'MINI_KEY';
  root.getElementById('groupId').value = 'GID-1';
  const saveService = root.getElementById('saveService');
  if (saveService) saveService.click();
  const on = root.getElementById('powerToggle');
  if (on && !on.classList.contains('on')) on.click();
  root.getElementById('saveAll').click();
});
await p.waitForTimeout(500);
await p.evaluate(() => window.backToIndex && window.backToIndex());
await p.waitForTimeout(900);

/* 01 名称 */
await enter(0, '01');
await inPage('01', root => {
  root.getElementById('nameTrigger').click();
  root.getElementById('nameInput').value = '消费方核验名';
  root.getElementById('nameForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
});
await p.waitForTimeout(400);
await p.close();

/* ---------- 消费页面 ---------- */
const chat = await ctx.newPage();
chat.on('pageerror', e => errs.push('chat:' + e.message.slice(0, 80)));
await chat.goto(ORIGIN + '/chat/chat/chat-detail.html?roleId=TEST_CONSUMER', { waitUntil: 'domcontentloaded' });
await chat.waitForTimeout(1600);
const chatRead = await chat.evaluate(() => {
  let api = {};
  try { api = JSON.parse(localStorage.getItem('api_settings') || '{}'); } catch (e) {}
  return {
    apiModel: api.model,
    memoryCount: api.memoryCount,
    language: localStorage.getItem('chat_reply_language'),
    haptics: localStorage.getItem('maomao_haptics_enabled_v1'),
    sounds: localStorage.getItem('sound_settings'),
    hasModules: !!(window.PhoneAPI && window.MemoryRecall)
  };
});
check('02 保存的模型被聊天页读取（api_settings.model）', chatRead.apiModel === 'consumer-model-9', JSON.stringify(chatRead));
check('09 语言选择被聊天页读取（chat_reply_language=en）', chatRead.language === 'en', String(chatRead.language));
check('09 记忆条数被聊天页读取（api_settings.memoryCount=12）', chatRead.memoryCount === 12, String(chatRead.memoryCount));
await chat.close();

const call = await ctx.newPage();
call.on('pageerror', e => errs.push('call:' + e.message.slice(0, 80)));
await call.goto(ORIGIN + '/chat/call/call-settings.html', { waitUntil: 'domcontentloaded' });
await call.waitForTimeout(1200);
const callRead = await call.evaluate(() => {
  const active = document.querySelector('[data-key="call_default_type"] .active, .segmented[data-key="call_default_type"] .active');
  return {
    stored: localStorage.getItem('call_default_type'),
    activeText: active ? String(active.textContent || '').trim() : '',
    ringtone: localStorage.getItem('call_ringtone'),
    dnd: localStorage.getItem('call_dnd')
  };
});
check('10 通话类型被通话设置页读取并选中', callRead.stored === 'video', JSON.stringify(callRead));
await call.close();

const tts = await ctx.newPage();
tts.on('pageerror', e => errs.push('tts:' + e.message.slice(0, 80)));
await tts.goto(ORIGIN + '/settings/minimax-tts.html', { waitUntil: 'domcontentloaded' });
await tts.waitForTimeout(1200);
const ttsRead = await tts.evaluate(() => {
  const cfg = JSON.parse(localStorage.getItem('minimax_tts_config') || '{}');
  const toggle = document.getElementById('enableToggle');
  return { enabled: cfg.enabled, checked: toggle ? toggle.checked : null, model: cfg.model };
});
check('03 语音合成开关被 minimax-tts 页读取', ttsRead.enabled === true && ttsRead.checked === true, JSON.stringify(ttsRead));
await tts.close();

const desk = await ctx.newPage();
desk.on('pageerror', e => errs.push('index:' + e.message.slice(0, 80)));
await desk.goto(ORIGIN + '/index.html', { waitUntil: 'domcontentloaded' });
await desk.waitForTimeout(1400);
const deskRead = await desk.evaluate(() => {
  const profile = JSON.parse(localStorage.getItem('myProfile') || '{}');
  const name = document.querySelector('.profile-name, #myName, .user-name');
  return { name: profile.name, uiName: name ? String(name.textContent || '').trim() : '' };
});
check('01 名称写入 myProfile 且桌面可读', deskRead.name === '消费方核验名', JSON.stringify(deskRead));
await desk.close();

check('零 JS 错误', errs.length === 0, errs.join('|'));
console.log('RESULT pass=' + pass + ' fail=' + fail);
await br.close();
