/**
 * B03-03 第二十六轮：读取失败时「不注入世界书」的真实聊天上下文端到端测试。
 * 真实加载 chat/chat/chat-detail.html；所有外部请求在本地拦截，
 * 断言：损坏挂载时本轮直接阻断、用户消息标记失败、零模型请求。
 * 运行：node tests/chat-worldbook-block.browser.mjs
 */
import { chromium } from 'playwright';

const BASE = process.env.WB_BASE || 'http://127.0.0.1:8899';
const results = [];
const check = (name, cond, detail) => {
  results.push({ name, ok: !!cond, detail });
  console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : '  << ' + detail));
};

const ROLE = { id: 'role_a', name: '阿甲', persona: '阿甲是普通人', tone: '', worldBookIds: [] };
const BOOKS = [
  { id: 'g_common', title: '公共设定', scope: 'global', content: '公共背景' },
  { id: 'la', title: '角色A私设', scope: 'local', content: 'A私密' }
];

function seed(extra = {}) {
  const data = Object.assign({
    ai_custom_characters: JSON.stringify([ROLE]),
    phone_worldbooks: JSON.stringify(BOOKS),
    chat_history_role_a: JSON.stringify([]),
    chat_rp_protocol_: '你是{{char}}，{{persona}}。世界书：{{worldbook}}',
    phone_current_contact: 'role_a',
    // 提供假配置，使前置 API 检查通过，从而真正走到世界书读取校验；
    // 所有外部请求已在 route 层拦截，不会产生真实付费调用。
    api_settings: JSON.stringify({
      apiKey: 'sk-local-test-only', baseUrl: 'https://invalid.local/v1', model: 'test-model'
    })
  }, extra);
  return `(() => { const d = ${JSON.stringify(data)};
    for (const [k,v] of Object.entries(d)) { if (v===null) localStorage.removeItem(k); else localStorage.setItem(k,v); } })();`;
}

async function runCase(browser, { name, extra, expectBlocked }) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const requests = [];
  // 拦截全部外部请求：任何非本地请求都记录并失败
  await page.route('**/*', route => {
    const url = route.request().url();
    if (url.startsWith(BASE) || url.startsWith('data:') || url.startsWith('blob:')) return route.continue();
    requests.push(url);
    return route.abort();
  });
  await page.addInitScript(seed(extra));
  await page.goto(`${BASE}/chat/chat/chat-detail.html?id=role_a`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#chat-input', { timeout: 15000 });
  await page.waitForTimeout(600);

  // 真实输入 + 真实提交
  await page.fill('#chat-input', '你好呀');
  await page.dispatchEvent('#chat-input', 'input');
  await page.waitForTimeout(150);
  const form = await page.$('form');
  if (form) await form.evaluate(f => f.requestSubmit ? f.requestSubmit() : f.submit());
  await page.waitForTimeout(1500);

  const externalCalls = requests.filter(u => !u.startsWith(BASE));
  const history = JSON.parse((await page.evaluate(() => localStorage.getItem('chat_history_role_a'))) || '[]');
  const failed = history.filter(m => m && m.sendFailed === true && m.sendFailedReason === 'worldbook-read');
  const userBubbles = history.filter(m => m && (m.role === 'user' || m.role === 'sent'));

  if (expectBlocked) {
    check(`${name}：损坏挂载时零模型请求`, externalCalls.length === 0, JSON.stringify(externalCalls));
    check(`${name}：用户消息被标记 worldbook-read 失败`, failed.length >= 1, JSON.stringify(history.map(h => h.sendFailedReason)));
    check(`${name}：未产生 AI 回复`, !history.some(m => m && (m.role === 'assistant' || m.role === 'received')), 'has assistant');
  } else {
    check(`${name}：正常路径有用户消息落库`, userBubbles.length >= 1, JSON.stringify(history));
  }
  await ctx.close();
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    // A. 损坏挂载 → 必须阻断且零请求
    await runCase(browser, {
      name: 'A 损坏挂载',
      extra: { chat_worldbooks_role_a: '{broken-json' },
      expectBlocked: true
    });
    // B. 损坏世界书库 → 必须阻断
    await runCase(browser, {
      name: 'B 损坏世界书库',
      extra: { phone_worldbooks: 'not-json{' },
      expectBlocked: true
    });
    // C. 正常空挂载 → 消息正常落库（不阻断）
    await runCase(browser, {
      name: 'C 正常空挂载',
      extra: {},
      expectBlocked: false
    });
  } finally {
    await browser.close();
  }
  const pass = results.filter(r => r.ok).length;
  console.log(`\n# tests ${results.length}\n# pass ${pass}\n# fail ${results.length - pass}`);
  process.exit(pass === results.length ? 0 : 1);
}

main().catch(e => { console.error('FATAL', e); process.exit(2); });
