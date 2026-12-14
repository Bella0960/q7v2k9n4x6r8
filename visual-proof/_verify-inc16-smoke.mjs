/* 第五阶段 · 整机定向体验核验（04）
 *
 * 目标：不重复历史全量套件，只走真实使用路径，收集页面级崩溃与资源失败证据。
 * 覆盖：桌面启动 / 设置往返 / 聊天列表与详情 / 赴约 / 日记 / 记忆空间 / 深色 / 外观持久化
 * 运行：先起 vite preview，再 node visual-proof/_verify-inc16-smoke.mjs
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:4175';
const OUT = path.resolve('visual-proof/_inc16-proof');
fs.mkdirSync(OUT, { recursive: true });

const NOISE = [
  /favicon/i,
  /ERR_CONNECTION_REFUSED/i,
  /Failed to load resource.*404/i,
  /the server responded with a status of 404/i,
];

const PAGES = [
  { name: 'home', file: 'index.html', surface: '.phone-mockup, .phone, main', wait: 1400 },
  { name: 'settings-v9', file: 'settings/settings.html', surface: '.phone-mockup, .phone, #phone', wait: 1800 },
  { name: 'chat-list', file: 'chat/chat/chat.html', surface: '.phone-mockup, .phone, .page', wait: 1400 },
  { name: 'chat-detail', file: 'chat/chat/chat-detail.html', surface: '.phone-mockup, .phone, .page', wait: 1600 },
  { name: 'date', file: 'chat/date/date.html', surface: '.phone-mockup, .phone, .page', wait: 1400 },
  { name: 'encounter', file: 'encounter/encounter.html', surface: '.phone-mockup, .phone, main', wait: 1400 },
  { name: 'diary', file: 'diary/diary.html', surface: '.phone-mockup, .phone, .page', wait: 1400 },
  { name: 'memory', file: 'worldbook/memory/memory.html', surface: '.phone-mockup, .phone, #phoneTheme', wait: 1400 },
  { name: 'theme-appearance', file: 'settings/appearance.html', surface: '.phone-mockup, .phone, .page', wait: 1200 },
];

const results = [];
const hardFail = [];
const browser = await chromium.launch();
// 屏蔽 Service Worker：本地预览下 sw 的版本守护会 fail-closed 返回 409（sw.js:460），
// 属既有 PWA 保护机制，不是页面自身缺陷。屏蔽后才能看到真实 DOM 与脚本行为。
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  colorScheme: 'light',
  serviceWorkers: 'block',
});

async function visit(page, item, mode) {
  const errors = [];
  const pageErrors = [];
  const failed = [];
  const onConsole = (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (NOISE.some((re) => re.test(text))) { failed.push(text.slice(0, 180)); return; }
    errors.push(text.slice(0, 240));
  };
  const onPageError = (err) => pageErrors.push(String(err && err.message || err).slice(0, 240));
  const onResponse = (res) => {
    if (res.status() >= 400) failed.push(`${res.status()} ${res.url().replace(BASE, '')}`.slice(0, 200));
  };
  page.on('console', onConsole);
  page.on('pageerror', onPageError);
  page.on('response', onResponse);

  await page.goto(`${BASE}/${item.file}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(item.wait);

  const probe = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    const body = document.body;
    return {
      title: document.title,
      surface: !!el,
      bodyChildren: body ? body.children.length : 0,
      dark: document.documentElement.classList.contains('dark'),
      mode: document.documentElement.getAttribute('data-mao-color-mode'),
      textLen: (body && body.innerText ? body.innerText.length : 0),
      hasShadowHost: !!document.querySelector('[data-integrated-page], v9-shadow-host, #v9-shadow-host') ||
        [...document.querySelectorAll('*')].some((n) => n.shadowRoot),
    };
  }, item.surface);

  const shot = path.join(OUT, `${item.name}-${mode}.png`);
  await page.screenshot({ path: shot });

  page.off('console', onConsole);
  page.off('pageerror', onPageError);
  page.off('response', onResponse);

  return { ...item, mode, ...probe, errors, pageErrors, failed: [...new Set(failed)].slice(0, 8), shot };
}

for (const item of PAGES) {
  const page = await ctx.newPage();
  const r = await visit(page, item, 'light');
  results.push(r);
  if (r.pageErrors.length) hardFail.push(`${item.name}: 未捕获异常 ${r.pageErrors[0]}`);
  if (!r.surface) hardFail.push(`${item.name}: 主容器 ${item.surface} 缺失`);
  if (!r.textLen) hardFail.push(`${item.name}: 页面无可见文本`);
  await page.close();
}

// 设置往返：工具页返回按钮是否指向设置主页
const roundTrip = await (async () => {
  const page = await ctx.newPage();
  await page.goto(`${BASE}/settings/sound-settings.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(600);
  const href = await page.evaluate(() => {
    const a = document.querySelector('.back-btn') || document.querySelector('a[href]');
    return a ? (a.getAttribute('href') || '') : '';
  });
  let navigated = false;
  if (href) {
    await page.click('.back-btn').catch(() => {});
    await page.waitForTimeout(900);
    navigated = /settings\.html/.test(page.url());
    if (!navigated) await page.goto(`${BASE}/${href.replace(/^\.\.\//, '')}`, { waitUntil: 'domcontentloaded' }).catch(() => {});
  }
  await page.close();
  return { href, navigated };
})();
if (!roundTrip.href) hardFail.push('设置往返：返回按钮无 href');

// 深色下关键页复验
const darkPages = ['home', 'settings-v9', 'chat-detail', 'memory'];
for (const name of darkPages) {
  const item = PAGES.find((p) => p.name === name);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/${item.file}`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => localStorage.setItem('maomao_color_mode', 'dark'));
  const r = await visit(page, item, 'dark');
  results.push(r);
  if (r.pageErrors.length) hardFail.push(`${name}(dark): 未捕获异常 ${r.pageErrors[0]}`);
  if (!r.surface) hardFail.push(`${name}(dark): 主容器缺失`);
  await page.close();
}

// 外观持久化：写字体预设 → 刷新 → 属性是否保持
const persistence = await (async () => {
  const page = await ctx.newPage();
  await page.goto(`${BASE}/settings/appearance.html`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    localStorage.setItem('maomao_color_mode', 'light');
    localStorage.setItem('custom_font_weight', '500');
    localStorage.removeItem('active_font_preset_id');
    localStorage.removeItem('custom_font_url');
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  const first = await page.evaluate(() => document.documentElement.getAttribute('data-mao-font-weight'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  const second = await page.evaluate(() => document.documentElement.getAttribute('data-mao-font-weight'));
  await page.evaluate(() => localStorage.removeItem('custom_font_weight'));
  await page.close();
  const ok = first === '500' && second === '500';
  if (!ok) hardFail.push(`外观持久化失败：第一次 ${first}，刷新后 ${second}`);
  return { first, second, ok };
})();

await browser.close();

const report = {
  base: BASE,
  checkedAt: new Date().toISOString(),
  pages: results.map((r) => ({
    name: r.name, mode: r.mode, title: r.title, surface: r.surface,
    dark: r.dark, modeAttr: r.mode, textLen: r.textLen,
    consoleErrors: r.errors, pageErrors: r.pageErrors, failedRequests: r.failed,
  })),
  roundTrip,
  persistence,
  hardFail,
  verdict: hardFail.length === 0 ? 'PASS' : 'FAIL',
};
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2), 'utf8');

console.log(JSON.stringify(report, null, 2));
if (hardFail.length) {
  console.error(`\nFAIL ${hardFail.length} 项`);
  process.exit(1);
}
console.log('\nPASS 整机定向核验通过');