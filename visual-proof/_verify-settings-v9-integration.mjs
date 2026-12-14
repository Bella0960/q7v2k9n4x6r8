/* 设置 V9 R3 真实业务集成核验：02 AI / 03 语音 / 09 对话体验 / 10 通话 / 01 账户 / 13 高级工具 */
import { chromium } from 'playwright';
const BASE = 'http://127.0.0.1:5173/settings/settings.html';
const ORIGIN = 'http://127.0.0.1:5173';
const br = await chromium.launch({ headless: true, args: ['--no-sandbox', '--no-proxy-server'] });
const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, serviceWorkers: 'block' });
let apiHit = 0;
await ctx.route('**/*', route => {
  const u = route.request().url();
  if (u.includes('/models')) { apiHit++; return route.fulfill({ status: 200, contentType: 'application/json', body: '{"data":[{"id":"gpt-test"}]}' }); }
  if (!u.startsWith(ORIGIN)) return route.abort();
  if (u.includes('/api/')) return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
  return route.continue();
});
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { console.log((ok ? 'PASS' : 'FAIL') + ' ' + n + (x ? ' :: ' + x : '')); ok ? pass++ : fail++; };
const errs = [];
const p = await ctx.newPage();
p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 120)); });
p.on('pageerror', e => errs.push(e.message.slice(0, 80) + ' || ' + String(e.stack || '').replace(/\n/g, ' | ').slice(0, 600)));

const seed = `(() => {
  if (localStorage.getItem('TEST_V9_INT') === '1') return;
  localStorage.setItem('TEST_V9_INT', '1');
  localStorage.setItem('api_settings', JSON.stringify({ baseUrl: 'https://api.example.test/v1', apiKey: 'TEST_KEY_AAAA', model: 'test-model-1', temperature: 0.4, maxTokens: 2048, memoryCount: 12 }));
  localStorage.setItem('api_profiles_v1', JSON.stringify([{ id: 'p1', name: 'OPENAI', provider: 'openai', baseUrl: 'https://api.example.test/v1', apiKey: 'TEST_KEY_AAAA', model: 'test-model-1' }]));
  localStorage.setItem('api_active_profile', 'p1');
  localStorage.setItem('minimax_tts_config', JSON.stringify({ enabled: true, version: 'global', model: 'speech-02', apiKey: 'MINI_KEY', groupId: 'GID-1' }));
  localStorage.setItem('chat_reply_language', 'ja');
  localStorage.setItem('sound_settings', JSON.stringify({ receive: 'ding', send: 'pop', push: 'dong', voice: 'ring', call: 'tri' }));
  localStorage.setItem('maomao_haptics_enabled_v1', '0');
  localStorage.setItem('call_default_type', 'video');
  localStorage.setItem('call_video_bg', 'blur');
  localStorage.setItem('call_ringtone', 'false');
  localStorage.setItem('call_dnd', 'true');
  localStorage.setItem('call_ai_initiate', 'true');
  localStorage.setItem('myProfile', JSON.stringify({ name: '测试名', avatar: 'data:image/svg+xml;charset=UTF-8,%3Csvg%20xmlns%3D%22http%3A//www.w3.org/2000/svg%22%20viewBox%3D%220%200%2010%2010%22%3E%3Crect%20width%3D%2210%22%20height%3D%2210%22%20fill%3D%22%23bbb%22/%3E%3C/svg%3E' }));
})();`;
await p.addInitScript(seed);
await p.goto(BASE, { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(700);

async function enter(index, key) {
  for (let attempt = 0; attempt < 3; attempt++) {
    await p.evaluate(() => { if (window.backToIndex) backToIndex(); });
    await p.waitForTimeout(650);
    await p.evaluate(i => { const items = document.querySelectorAll('.lp-item'); if (items[i]) items[i].click(); }, index);
    await p.waitForTimeout(1300);
    const ok = await p.evaluate(k => {
      const host = document.querySelector('.v9-shadow-host[data-v9-page="' + k + '"]');
      return !!(host && host.shadowRoot);
    }, key);
    if (ok) return true;
  }
  return false;
}
const inPage = (key, fn, arg) => p.evaluate(([k, src, a]) => {
  const root = document.querySelector('.v9-shadow-host[data-v9-page="' + k + '"]').shadowRoot;
  // eslint-disable-next-line no-new-func
  return new Function('root', 'arg', src)(root, a);
}, [key, 'return (' + fn.toString() + ')(root, arg)', arg]);
const store = key => p.evaluate(k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, key);

/* ---------- 02 AI 与连接 ---------- */
check('02 页挂载', await enter(1, '02'));
const hydrate02 = await inPage('02', root => ({
  baseUrl: root.getElementById('baseUrl').value,
  key: root.getElementById('apiSecret').value,
  model: root.getElementById('modelName').value,
  tokens: root.getElementById('tokenValue').textContent,
  temp: root.getElementById('temperatureTrack').getAttribute('aria-valuenow')
}));
check('02 回填真实 api_settings（地址/密钥/模型/输出/温度）',
  hydrate02.baseUrl === 'https://api.example.test/v1' && hydrate02.key === 'TEST_KEY_AAAA' &&
  hydrate02.model === 'test-model-1' && hydrate02.tokens.includes('2048') && hydrate02.temp === '0.4',
  JSON.stringify(hydrate02));

await inPage('02', root => { root.getElementById('modelName').value = 'test-model-2'; root.getElementById('saveConfig').click(); });
await p.waitForTimeout(500);
const saved02 = JSON.parse(await store('api_settings') || '{}');
const profiles02 = JSON.parse(await store('api_profiles_v1') || '[]');
check('02 保存写入 api_settings 且同步激活方案',
  saved02.model === 'test-model-2' && profiles02[0].model === 'test-model-2' &&
  saved02.baseUrl === 'https://api.example.test/v1' && saved02.apiKey === 'TEST_KEY_AAAA',
  JSON.stringify({ mirror: saved02.model, profile: profiles02[0] && profiles02[0].model }));

const hitBefore = apiHit;
await inPage('02', root => root.getElementById('pingButton').click());
await p.waitForTimeout(1200);
const ping = await inPage('02', root => ({
  text: root.getElementById('pingStatus').textContent,
  cls: root.getElementById('pingStatus').className
}));
check('02 PING 走真实接口（GET /models 200）',
  apiHit === hitBefore + 1 && ping.text.includes('CONNECTED') && ping.cls.includes('connected'),
  JSON.stringify({ apiHit, ping }));

/* 失败保护：存储不可用时保存必须提示且不写 */
const guard02 = await p.evaluate(async () => {
  const host = document.querySelector('.v9-shadow-host[data-v9-page="02"]').shadowRoot;
  const before = localStorage.getItem('api_settings');
  const orig = Storage.prototype.setItem;
  Storage.prototype.setItem = function () { throw new DOMException('QuotaExceededError'); };
  let toastText = '';
  try {
    host.getElementById('modelName').value = 'should-not-save';
    host.getElementById('saveConfig').click();
    await new Promise(r => setTimeout(r, 400));
    toastText = host.getElementById('toast').textContent;
  } finally {
    Storage.prototype.setItem = orig;
    host.getElementById('modelName').value = 'test-model-2';
  }
  return { toastText, same: localStorage.getItem('api_settings') === before };
});
check('02 存储失败时提示且配置不变', guard02.toastText.includes('SAVE FAILED') && guard02.same, JSON.stringify(guard02));
await p.evaluate(() => window.backToIndex && window.backToIndex());
await p.waitForTimeout(1100);

/* ---------- 03 语音合成 ---------- */
check('03 页挂载', await enter(2, '03'));
const hydrate03 = await inPage('03', root => ({
  powerOn: root.getElementById('powerToggle').classList.contains('on'),
  region: (root.querySelector('.region.active') || {}).dataset ? root.querySelector('.region.active').dataset.region : '',
  model: (root.querySelector('.model-pick.selected') || {}).dataset ? root.querySelector('.model-pick.selected').dataset.model : '',
  key: root.getElementById('apiKey').value,
  group: root.getElementById('groupId').value
}));
check('03 回填 minimax_tts_config（开关/区域/模型/凭据）',
  hydrate03.powerOn && hydrate03.region === 'global' && hydrate03.model === 'speech-02' &&
  hydrate03.key === 'MINI_KEY' && hydrate03.group === 'GID-1',
  JSON.stringify(hydrate03));

await inPage('03', root => {
  const cn = Array.from(root.querySelectorAll('.region')).find(b => b.dataset.region === 'cn');
  if (cn) cn.click();
  const m = Array.from(root.querySelectorAll('.model-pick')).find(b => b.dataset.model === 'speech-01');
  if (m) m.click();
  root.getElementById('saveAll').click();
});
await p.waitForTimeout(600);
const tts = JSON.parse(await store('minimax_tts_config') || '{}');
check('03 保存写入 minimax_tts_config 并保留凭据',
  tts.version === 'cn' && tts.model === 'speech-01' && tts.enabled === true &&
  tts.apiKey === 'MINI_KEY' && tts.groupId === 'GID-1',
  JSON.stringify(tts));
await p.evaluate(() => window.backToIndex && window.backToIndex());
await p.waitForTimeout(1100);

/* ---------- 09 对话体验 ---------- */
check('09 页挂载', await enter(8, '09'));
const hydrate09 = await inPage('09', root => ({
  lang: root.getElementById('languageValue').textContent,
  memory: root.getElementById('memoryNumber').textContent,
  haptic: root.getElementById('hapticState').textContent,
  sound: root.getElementById('soundSummary').textContent,
  tts: root.getElementById('ttsState').textContent
}));
check('09 回填真实语言/记忆条数/振动/音效/语音状态',
  hydrate09.lang.includes('日本語') && hydrate09.memory.includes('12') &&
  /OFF/.test(hydrate09.haptic) && hydrate09.sound.trim().length > 0 && /ON/.test(hydrate09.tts),
  JSON.stringify(hydrate09));

// 语言：打开玻璃 → 选 English
await inPage('09', root => root.getElementById('languageRow').click());
await p.waitForTimeout(350);
const switched = await inPage('09', root => {
  const options = Array.from(root.querySelectorAll('#languageOptions button, #languageOptions [data-lang]'));
  const target = options.find(b => /ENGLISH/i.test(b.textContent));
  if (!target) return { found: false, count: options.length };
  target.click();
  return { found: true };
});
await p.waitForTimeout(500);
const langStore = await store('chat_reply_language');
check('09 语言切换真实写入 chat_reply_language', switched.found && langStore === 'en', JSON.stringify({ switched, langStore }));

// 音效：打开音效页 → 选择一个与当前不同的音效
await inPage('09', root => root.getElementById('soundSummary').click());
await p.waitForTimeout(400);
const soundTouched = await inPage('09', root => {
  const nodes = Array.from(root.querySelectorAll('#soundFolds button, #soundPage button')).filter(b => /咚/.test(b.textContent));
  if (!nodes.length) return { count: 0 };
  nodes[0].click();
  return { count: nodes.length, label: nodes[0].textContent.trim().slice(0, 20) };
});
await p.waitForTimeout(600);
const soundStore = await store('sound_settings');
check('09 音效选择真实写入 sound_settings',
  soundTouched.count > 0 && !!soundStore && JSON.parse(soundStore).receive === 'dong',
  JSON.stringify({ soundTouched, soundStore }));

// 振动：经母版 data-open-sub 打开振动子页 → 再切换
await inPage('09', root => {
  const open = root.querySelector('[data-open-sub="hapticPage"]');
  if (open) open.click();
});
await p.waitForTimeout(400);
const hapticTouched = await inPage('09', root => {
  const btn = root.getElementById('hapticEnabled');
  if (!btn) return false;
  btn.click();
  const save = root.querySelector('[data-save="haptic"]');
  if (save) save.click();
  return true;
});
await p.waitForTimeout(600);
const hapticStore = await store('maomao_haptics_enabled_v1');
check('09 振动开关保存后真实写入 maomao_haptics_enabled_v1', hapticTouched && hapticStore === '1', JSON.stringify({ hapticTouched, hapticStore }));
await p.evaluate(() => window.backToIndex && window.backToIndex());
await p.waitForTimeout(1100);

/* ---------- 10 通话设置 ---------- */
check('10 页挂载', await enter(9, '10'));
const hydrate10 = await inPage('10', root => ({
  typeVideo: !!Array.from(root.querySelectorAll('[data-type]')).find(b => b.dataset.type === 'video' && b.classList.contains('active')),
  bg: root.getElementById('videoBgBtn').textContent,
  toggles: Array.from(root.querySelectorAll('[data-toggle]')).map(b => b.dataset.toggle + ':' + b.textContent.trim())
}));
check('10 回填真实通话配置（类型/背景/三个开关）',
  hydrate10.typeVideo && hydrate10.bg.includes('虚化') &&
  hydrate10.toggles.some(t => t.startsWith('call_ringtone') && t.includes('OFF')) &&
  hydrate10.toggles.some(t => t.startsWith('call_dnd') && t.includes('ON')) &&
  hydrate10.toggles.some(t => t.startsWith('call_ai_initiate') && t.includes('ON')),
  JSON.stringify(hydrate10));

await inPage('10', root => {
  const voice = Array.from(root.querySelectorAll('[data-type]')).find(b => b.dataset.type === 'voice');
  if (voice) voice.click();
});
await p.waitForTimeout(500);
const callType = await store('call_default_type');
check('10 通话类型真实写入 call_default_type', callType === 'voice', String(callType));
await p.evaluate(() => window.backToIndex && window.backToIndex());
await p.waitForTimeout(1100);

/* ---------- 01 账户安全 ---------- */
check('01 页挂载', await enter(0, '01'));
const hydrate01 = await inPage('01', root => ({
  name: (root.getElementById('nameTrigger').textContent || '').trim().split('\n')[0],
  avatar: root.getElementById('avatarButton').style.backgroundImage
}));
check('01 回填真实资料（myProfile 名称/头像）',
  hydrate01.name.includes('测试名') && hydrate01.avatar.includes('data:image'),
  JSON.stringify(hydrate01));

await inPage('01', root => {
  root.getElementById('nameTrigger').click();
  root.getElementById('nameInput').value = '新名称测试';
  root.getElementById('nameForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
});
await p.waitForTimeout(500);
const profile = JSON.parse(await store('myProfile') || '{}');
check('01 修改名称真实写入 myProfile', profile.name === '新名称测试', JSON.stringify({ name: profile.name }));
await p.evaluate(() => window.backToIndex && window.backToIndex());
await p.waitForTimeout(1100);

/* ---------- 13 高级工具 ---------- */
check('13 页挂载', await enter(12, '13'));
await p.waitForTimeout(1600);
const diag = await inPage('13', root => ({
  lsCount: root.getElementById('lsCount').textContent,
  lsBytes: root.getElementById('lsValue').textContent,
  usage: root.getElementById('usageValue').textContent,
  sw: root.getElementById('swValue').textContent,
  cache: root.getElementById('cacheValue').textContent,
  scan: root.getElementById('scanTime').textContent
}));
check('13 诊断读取真实浏览器存储/缓存状态',
  Number(String(diag.lsCount).replace(/[^\d]/g, '')) > 0 && diag.lsBytes !== '' &&
  diag.scan.length > 0 && diag.sw !== '' && diag.cache !== '',
  JSON.stringify(diag));


/* ---------- 06 正则 / 07 伴侣协议：真实键写入与刷新恢复 ---------- */
check('06 页挂载', await enter(5, '06'));
const regexBefore = await store('regex_rules');
const regexTouched = await inPage('06', root => {
  const add = root.getElementById('addRuleButton');
  if (!add) return false;
  add.click();
  const name = root.getElementById('ruleNameInput');
  const pattern = root.getElementById('rulePatternInput');
  const replace = root.getElementById('ruleReplacementInput');
  if (name) name.value = 'TEST_RULE_V9';
  if (pattern) pattern.value = 'TEST';
  if (replace) replace.value = 'CHECKED';
  const form = root.getElementById('ruleForm');
  if (form) form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  return true;
});
await p.waitForTimeout(800);
const regexAfter = await store('regex_rules');
check('06 规则编辑真实写入 regex_rules', regexTouched && !!regexAfter && regexAfter !== regexBefore, String(regexAfter).slice(0, 80));
await p.evaluate(() => window.backToIndex && window.backToIndex());
await p.waitForTimeout(1000);
check('07 页挂载', await enter(6, '07'));
const rpTouched = await inPage('07', root => {
  const area = root.querySelector('textarea');
  if (!area) return false;
  area.value = area.value + '\n[TEST] 伴侣协议核验行';
  const save = root.getElementById('saveButton') || root.getElementById('saveFromPreview');
  if (save) save.click();
  return true;
});
await p.waitForTimeout(700);
const rpStore = await store('chat_rp_protocol_');
check('07 协议保存真实写入 chat_rp_protocol_', rpTouched && !!rpStore && rpStore.includes('伴侣协议核验行'), String(rpStore).slice(0, 60));

/* 刷新恢复：重载后 06 的规则仍在（真实键持久化） */
await p.reload({ waitUntil: 'domcontentloaded' });
await p.waitForTimeout(800);
await enter(5, '06');
const regexRestored = await store('regex_rules');
check('刷新后 06 规则仍从真实键恢复', regexRestored === regexAfter, String(regexRestored).slice(0, 60));
await p.evaluate(() => window.backToIndex && window.backToIndex());
await p.waitForTimeout(900);

check('零 JS 错误', errs.length === 0, errs.join('|'));
console.log('RESULT pass=' + pass + ' fail=' + fail);
await br.close();
