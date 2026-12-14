// 设置 V9 R3 第四阶段：真实聊天行为链路核验（流式 / 来电门控 / 长按默认 / 朗读 / 外观消费）
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const repo = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const account = { id: 'MAO-FOUNDER000001', role: 'super_admin', status: 'active' };
const ROLE = 'c_v9r4';
let lastChatRequest = null;
let lastTtsRequest = null;
let ringPlays = 0;
let replyText = '这是第四阶段链路核验回复。';
let sseMode = true;

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/v1/chat/completions') {
    let raw = '';
    req.on('data', chunk => { raw += chunk; });
    req.on('end', () => {
      try { lastChatRequest = JSON.parse(raw); } catch (e) { lastChatRequest = null; }
      const text = replyText;
      if (sseMode) {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: text.slice(0, 8) } }] }) + '\n\n');
        res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: text.slice(8) } }] }) + '\n\n');
        res.end('data: [DONE]\n\n');
      } else {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { content: text }, finish_reason: 'stop' }] }));
      }
    });
    return;
  }
  if (url.pathname === '/v1/t2a_v2') {
    let raw = '';
    req.on('data', chunk => { raw += chunk; });
    req.on('end', () => {
      try { lastTtsRequest = JSON.parse(raw); } catch (e) { lastTtsRequest = null; }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        data: { audio: Buffer.from('v9r4-fake-mp3-bytes').toString('hex') },
        base_resp: { status_code: 0 }
      }));
    });
    return;
  }
  const file = path.resolve(repo, '.' + url.pathname);
  if (file.startsWith(repo + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) {
    res.writeHead(200, { 'content-type': file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html' });
    if (/\/chat\/chat\/(chat-detail|chat)\.html$/.test(url.pathname)) {
      const tags = `<meta name="mao-account-id" content="${account.id}">` +
        `<meta name="mao-account-role" content="${account.role}">` +
        '<script src="/shared/js/mao-account-scope.js"></script>';
      res.end(fs.readFileSync(file, 'utf8').replace(/<head[^>]*>/i, head => head + tags));
      return;
    }
    res.end(fs.readFileSync(file));
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end('<!doctype html><html><head></head><body>v9r4 harness</body></html>');
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const ROOT = 'http://127.0.0.1:' + server.address().port;

const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--no-proxy-server'] });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
  serviceWorkers: 'block', colorScheme: 'dark'
});
let pass = 0, fail = 0;
const check = (name, ok, extra = '') => {
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ' :: ' + extra : ''));
  if (ok) pass++; else fail++;
};
const page = await context.newPage();
await page.route('**/v1/t2a_v2**', route => {
  try { lastTtsRequest = route.request().postDataJSON(); } catch (error) { lastTtsRequest = null; }
  return route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ data: { audio: Buffer.from('v9r4-fake-mp3').toString('hex') }, base_resp: { status_code: 0 } })
  });
});
const errors = [];
async function send(target, text) {
  await target.fill('#chat-input', text);
  await target.waitForTimeout(300);
  await target.locator('#chat-form button[type="submit"]').click();
}
page.on('pageerror', error => errors.push(error.message.slice(0, 140)));

async function seedChat(extra) {
  await page.goto(ROOT + '/chat/chat/chat-detail.html?id=' + ROLE, { waitUntil: 'domcontentloaded' });
  await page.evaluate(({ role, extra, base }) => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('ai_custom_characters', JSON.stringify([
      { id: role, name: '陆见白', type: 'single', persona: '安静克制的角色。' }
    ]));
    localStorage.setItem('chat_history_' + role, JSON.stringify([
      { mid: 'm1', role: 'sent', type: 'text', text: '你好', time: Date.now() - 60000 },
      { mid: 'm2', role: 'received', type: 'text', text: '我在。', time: Date.now() - 30000 }
    ]));
    localStorage.setItem('api_settings', JSON.stringify({
      baseUrl: base + '/v1', apiKey: 'v9r4-synthetic-key', model: 'mock-model',
      temperature: 0.7, memoryCount: 20
    }));
    for (const [key, value] of Object.entries(extra || {})) {
      if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value);
    }
  }, { role: ROLE, extra, base: ROOT });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
}

async function dumpState(label) {
  const info = await page.evaluate(role => ({
    streamKey: localStorage.getItem('chat_stream_enabled'),
    toast: document.getElementById('detailToast')?.textContent || '',
    history: (JSON.parse(localStorage.getItem('chat_history_' + role) || '[]') || []).map(m => ({
      role: m.role, type: m.type, text: String(m.text || '').slice(0, 200)
    }))
  }), ROLE);
  console.log('[DBG ' + label + ']', JSON.stringify(info));
}

/* ---------- 1. 流式输出开关：真实请求体与回复渲染 ---------- */
sseMode = false;
await seedChat({ 'chat_stream_enabled': '0' });
await send(page, '开关关闭时发送');
await page.waitForTimeout(2600);
check('流式=关：请求体 stream=false（真实非流式分支）', lastChatRequest && lastChatRequest.stream === false,
  JSON.stringify(lastChatRequest ? { stream: lastChatRequest.stream } : null));
await dumpState('stream-off');
const offHistory = await page.evaluate(role => JSON.parse(localStorage.getItem('chat_history_' + role) || '[]'), ROLE);
check('流式=关：回复已渲染并落库', offHistory.some(m => String(m.text || '').includes('第四阶段链路核验回复')),
  'len=' + offHistory.length);

sseMode = true;
await seedChat({ 'chat_stream_enabled': null });
await send(page, '默认流式发送');
await page.waitForTimeout(2600);
check('流式=默认开：请求体 stream=true（SSE 分支）', lastChatRequest && lastChatRequest.stream === true,
  JSON.stringify(lastChatRequest ? { stream: lastChatRequest.stream } : null));
await dumpState('stream-on');
const onHistory = await page.evaluate(role => JSON.parse(localStorage.getItem('chat_history_' + role) || '[]'), ROLE);
check('流式=默认开：回复已渲染并落库', onHistory.some(m => String(m.text || '').includes('第四阶段链路核验回复')),
  'len=' + onHistory.length);

/* ---------- 2. 角色独立偏好：消费优先级 ---------- */
await seedChat({
  'chat_reply_language': 'ja',
  ['chat_reply_language_' + ROLE]: 'en',
  ['chat_haptics_' + ROLE]: '0',
  ['chat_longpress_' + ROLE]: 'copy'
});
const profileNow = await page.evaluate(() => window.__MAOMAO_CHAT_PREFS__ && window.__MAOMAO_CHAT_PREFS__());
check('聊天页消费角色偏好：语言=角色覆盖 en', profileNow && profileNow.language === 'en' && profileNow.sources.language === 'role',
  JSON.stringify(profileNow && { language: profileNow.language, sources: profileNow.sources }));
check('聊天页消费角色偏好：震动=角色关闭', profileNow && profileNow.haptics === false);

/* ---------- 3. 长按默认行为：copy 直接执行，不弹菜单 ---------- */
const rows = await page.locator('.msg-row[data-mid], .msg-row[data-bubble-id]').count();
check('长按目标消息存在', rows > 0, 'rows=' + rows);
await page.evaluate(() => {
  const row = document.querySelector('.msg-row[data-mid="m2"], .msg-row[data-bubble-id="m2"]') ||
    document.querySelector('.msg-row');
  row.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
});
await page.waitForTimeout(700);
await page.evaluate(() => document.body.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })));
await page.waitForTimeout(300);
const longPressState = await page.evaluate(() => ({
  sheetOpen: document.getElementById('msgSheetOverlay')?.classList.contains('active'),
  toast: document.getElementById('detailToast')?.textContent || ''
}));
check('长按默认=复制：直接复制且不弹菜单', !longPressState.sheetOpen && /已复制/.test(longPressState.toast),
  JSON.stringify(longPressState));

/* ---------- 4. 朗读：真实 TTS 请求（角色音色） ---------- */
await seedChat({
  'minimax_tts_config': JSON.stringify({ enabled: true, apiKey: 'v9r4-tts', groupId: 'g-9', model: 'speech-01' }),
  ['chat_tts_' + ROLE]: '1',
  ['chat_voice_id_' + ROLE]: 'female-shaonv'
});
await page.evaluate(() => {
  const row = document.querySelector('.msg-row[data-mid="m2"], .msg-row[data-bubble-id="m2"]') ||
    document.querySelector('.msg-row');
  row.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
});
await page.waitForTimeout(700);
await page.evaluate(() => document.body.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })));
await page.waitForTimeout(400);
const sheetCheck = await page.evaluate(() => ({
  open: document.getElementById('msgSheetOverlay')?.classList.contains('active'),
  hasSpeak: Boolean(document.querySelector('#msgSheetList [data-act="speak"]'))
}));
check('TTS 已配置：菜单出现「朗读这条」', sheetCheck.open && sheetCheck.hasSpeak, JSON.stringify(sheetCheck));
if (sheetCheck.hasSpeak) {
  await page.locator('#msgSheetList [data-act="speak"]').click();
  await page.waitForTimeout(900);
  check('朗读发出真实 MiniMax 请求且使用角色音色',
    lastTtsRequest && lastTtsRequest.voice_setting && lastTtsRequest.voice_setting.voice_id === 'female-shaonv',
    JSON.stringify(lastTtsRequest ? { voice: lastTtsRequest.voice_setting.voice_id, model: lastTtsRequest.model } : null));
}

/* ---------- 5. AI 来电：call_ai_initiate / call_dnd / 默认类型 / 铃声 ---------- */
replyText = '好的，我马上打给你。[发起语音通话]';
sseMode = true;

await seedChat({});
await send(page, '给我打电话');
await page.waitForTimeout(2600);
const aiOffHistory = await page.evaluate(role => JSON.parse(localStorage.getItem('chat_history_' + role) || '[]'), ROLE);
check('call_ai_initiate 默认关：不插来电卡（标记已剥离不泄漏）',
  !aiOffHistory.some(m => m.type === 'call') && !aiOffHistory.some(m => String(m.text || '').includes('[发起语音通话]')),
  'call=' + aiOffHistory.some(m => m.type === 'call'));

await seedChat({ 'call_ai_initiate': 'true', ['chat_auto_call_' + ROLE]: 'true' });
await page.evaluate(() => {
  window.__ringPlays = 0;
  if (window.SoundSystem && typeof SoundSystem.play === 'function') {
    const original = SoundSystem.play.bind(SoundSystem);
    SoundSystem.play = function (event) { if (event === 'call') window.__ringPlays++; return original(event); };
  }
});
await send(page, '给我打电话');
await page.waitForTimeout(3600);
await dumpState('ai-on');
const aiOnState = await page.evaluate(role => ({
  callCard: (JSON.parse(localStorage.getItem('chat_history_' + role) || '[]') || []).some(m => m.type === 'call'),
  invite: Boolean(document.querySelector('.maomao-call-invite')),
  caption: (document.querySelector('.maomao-call-invite-caption') || {}).textContent || ''
}), ROLE);
check('call_ai_initiate 开：来电邀请弹出（默认语音）',
  aiOnState.invite && /语音通话/.test(aiOnState.caption), JSON.stringify(aiOnState));
const ringOn = await page.evaluate(() => window.__ringPlays || 0);
check('来电铃声默认开启（SoundSystem 播放 call）', ringOn > 0, 'plays=' + ringOn);

await seedChat({ 'call_ai_initiate': 'true', ['chat_auto_call_' + ROLE]: 'true', 'call_dnd': 'true', 'call_default_type': 'video', 'call_ringtone': 'false' });
ringPlays = 0;
await send(page, '给我打电话');
await page.waitForTimeout(3600);
await dumpState('dnd');
const dndState = await page.evaluate(() => ({
  invite: Boolean(document.querySelector('.maomao-call-invite')),
  history: JSON.parse(localStorage.getItem('chat_history_' + 'c_v9r4') || '[]').some(m => m.type === 'call')
}));
check('call_dnd 开：来电不弹层（记录卡仍保留）', !dndState.invite && dndState.history, JSON.stringify(dndState));
const ringOff = await page.evaluate(() => window.__ringPlays || 0);
check('call_ringtone 关：不播铃声', ringOff === 0, 'plays=' + ringOff);

// 默认类型：直接 invite（等价 AI 来电接听入口）→ 标题与接听类型跟随 call_default_type
await page.evaluate(() => {
  window.__inviteProbe = null;
  const roles = JSON.parse(localStorage.getItem('ai_custom_characters') || '[]');
  const character = roles.find(role => role.id === 'c_v9r4');
  const invited = window.MAOMAOCallExperience.invite(character);
  const caption = (document.querySelector('.maomao-call-invite-caption') || {}).textContent || '';
  document.querySelector('[data-invite-action="decline"]')?.click();
  window.__inviteProbe = { invited, caption };
});
await page.waitForTimeout(400);
const inviteProbe = await page.evaluate(() => window.__inviteProbe);
check('call_default_type=video：AI 来电按视频类型呈现', inviteProbe && inviteProbe.invited && /视频通话/.test(inviteProbe.caption),
  JSON.stringify(inviteProbe));

/* ---------- 6. 外观：颜色模式 / 字体 / 底图 / 桌面密度 ---------- */
await page.goto(ROOT + '/settings/settings.html', { waitUntil: 'domcontentloaded' });
await page.evaluate(() => {
  localStorage.clear();
  localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'c_v9r4', name: '陆见白', type: 'single' }]));
  localStorage.setItem('maomao_theme', 'liquid-glass');
  localStorage.setItem('maomao_color_mode', 'dark');
  localStorage.setItem('home_desktop_opacity', '55');
  localStorage.setItem('home_icon_density', 'spacious');
  localStorage.setItem('custom_font_family', 'heiti');
  localStorage.setItem('custom_font_latin', 'serif');
  localStorage.setItem('custom_font_weight', '400');
});
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(600);

await page.goto(ROOT + '/index.html', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1400);
const desktopDark = await page.evaluate(() => {
  const body = document.body;
  return {
    mode: document.documentElement.getAttribute('data-mao-color-mode'),
    density: document.documentElement.getAttribute('data-mao-icon-density'),
    bg: getComputedStyle(body).backgroundColor,
    theme: localStorage.getItem('maomao_theme')
  };
});
check('桌面深色真实生效（data-mao-color-mode=dark + 深色底）',
  desktopDark.mode === 'dark' && desktopDark.density === 'spacious' && /#0f1113|rgb\(15, 17, 19\)/i.test(desktopDark.bg),
  JSON.stringify(desktopDark));
check('主题模式与配色独立：maomao_theme 保持 liquid-glass', desktopDark.theme === 'liquid-glass', String(desktopDark.theme));

await page.goto(ROOT + '/chat/chat/chat.html', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1400);
const chatDark = await page.evaluate(() => {
  const card = document.querySelector('.chat-slim-card');
  return {
    mode: document.documentElement.getAttribute('data-mao-color-mode'),
    cardBg: card ? getComputedStyle(card).backgroundColor : 'NO_CARD',
    family: getComputedStyle(document.body).fontFamily,
    fontAttr: document.documentElement.getAttribute('data-mao-font-family')
  };
});
check('聊天列表深色真实生效（OS=dark + 模式=dark）', /rgb\(24, 24, 24\)/.test(chatDark.cardBg),
  chatDark.cardBg);
check('字体家族全局消费（黑体 + 衬线西文）', chatDark.fontAttr === 'preset' && /PingFang/i.test(chatDark.family),
  chatDark.family);

// 浅色模式：OS 仍是 dark，但显式浅色必须压过系统
await page.evaluate(() => localStorage.setItem('maomao_color_mode', 'light'));
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1200);
const chatLight = await page.evaluate(() => {
  const card = document.querySelector('.chat-slim-card');
  return {
    mode: document.documentElement.getAttribute('data-mao-color-mode'),
    cardBg: card ? getComputedStyle(card).backgroundColor : 'NO_CARD'
  };
});
check('浅色模式压过 OS 深色（媒体查询被门控）',
  chatLight.mode === 'light' && !/rgb\(24, 24, 24\)/.test(chatLight.cardBg), JSON.stringify(chatLight));

/* ---------- 7. 设置 05 页：真实键回填（刷新恢复） ---------- */
await page.goto(ROOT + '/settings/settings.html', { waitUntil: 'domcontentloaded' });
await page.evaluate(() => {
  localStorage.setItem('maomao_color_mode', 'dark');
  localStorage.setItem('custom_font_family', 'heiti');
  localStorage.setItem('custom_font_latin', 'serif');
  localStorage.setItem('custom_font_weight', '400');
  localStorage.setItem('home_desktop_opacity', '55');
  localStorage.setItem('home_icon_density', 'spacious');
  localStorage.setItem('font_size_global', '17');
  localStorage.setItem('appearance_settings', JSON.stringify({ theme: 'light', fontSize: '15' }));
});
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(500);
await page.evaluate(idx => {
  const item = document.querySelector('.lp-item[data-idx="4"]');
  if (typeof enterPage === 'function' && item) enterPage(4, item);
}, 4);
await page.waitForTimeout(1300);
const backfill = await page.evaluate(k => {
  const host = document.querySelector('.v9-shadow-host[data-v9-page="' + k + '"]');
  const root = host.shadowRoot;
  const theme = root.querySelector('[data-theme].selected');
  const cn = root.querySelector('#fontsPage [data-font].selected');
  const density = root.querySelector('#desktopPage [data-density].selected');
  return {
    theme: theme ? theme.dataset.theme : '',
    cn: cn ? cn.dataset.font : '',
    latin: (root.querySelector('#fontsPage [data-font="serif"].selected') ? 'serif' : ''),
    weight: root.getElementById('fontWeight')?.value,
    opacity: root.getElementById('opacityRange')?.value,
    density: density ? density.dataset.density : '',
    size: root.getElementById('fontSize')?.value
  };
}, '05');
check('05 刷新恢复：主题选项回填真实颜色模式', backfill.theme === 'dark', JSON.stringify(backfill.theme));
check('05 刷新恢复：字体家族回填（黑体/衬线/字重）',
  backfill.cn === 'heiti' && backfill.latin === 'serif' && backfill.weight === '400',
  JSON.stringify({ cn: backfill.cn, latin: backfill.latin, weight: backfill.weight }));
check('05 刷新恢复：桌面透明度与密度回填', backfill.opacity === '55' && backfill.density === 'spacious',
  JSON.stringify({ opacity: backfill.opacity, density: backfill.density }));
check('05 刷新恢复：字号回填真实键', backfill.size === '17', String(backfill.size));

check('全链路零 JS 错误', errors.length === 0, errors.join(' | '));

console.log('=== 第四阶段链路核验：' + pass + ' pass / ' + fail + ' fail ===');
await browser.close();
server.close();
process.exit(fail ? 1 : 0);
