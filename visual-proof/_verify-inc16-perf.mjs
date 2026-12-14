/* 第五阶段 · 性能保护检查（05）
 *
 * 验证三件事：
 *   1. 没有新增轮询（setInterval）
 *   2. 外观运行时只注册 1 个 matchMedia 监听（用"屏蔽运行时"的基线差值证明）
 *   3. localStorage 读取次数在合理范围
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:4181';
const OUT = path.resolve('visual-proof/_inc16-proof');
fs.mkdirSync(OUT, { recursive: true });

const TOOL_PAGES = [
  'settings/appearance.html',
  'settings/sound-settings.html',
  'settings/font-settings.html',
  'settings/minimax-tts.html',
  'settings/mcp-connections.html',
  'settings/image-generation.html',
  'settings/icon-settings.html',
  'settings/backup-center.html',
  'settings/cloud-push.html',
];

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });

const INIT = () => {
  window.__perf = { get: 0, set: 0, mm: 0, interval: 0, timeout: 0 };
  const og = Storage.prototype.getItem;
  Storage.prototype.getItem = function () { window.__perf.get += 1; return og.apply(this, arguments); };
  const os = Storage.prototype.setItem;
  Storage.prototype.setItem = function () { window.__perf.set += 1; return os.apply(this, arguments); };
  const omm = window.matchMedia;
  if (omm) {
    window.matchMedia = function (q) {
      const m = omm.call(window, q);
      if (m && typeof m.addEventListener === 'function') {
        const oa = m.addEventListener;
        m.addEventListener = function (type) {
          if (type === 'change') window.__perf.mm += 1;
          return oa.apply(m, arguments);
        };
      }
      return m;
    };
  }
  const oi = window.setInterval;
  window.setInterval = function () { window.__perf.interval += 1; return oi.apply(window, arguments); };
  const ot = window.setTimeout;
  window.setTimeout = function () { window.__perf.timeout += 1; return ot.apply(window, arguments); };
};

async function measure(file, { blockRuntime = false } = {}) {
  const page = await ctx.newPage();
  if (blockRuntime) await page.route('**/appearance-runtime.js*', (r) => r.abort());
  await page.addInitScript(INIT);
  await page.goto(`${BASE}/${file}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  const perf = await page.evaluate(() => ({
    ...window.__perf,
    nodes: document.getElementsByTagName('*').length,
    runtime: !!window.MAOMAOAppearanceRuntime,
    dark: document.documentElement.classList.contains('dark'),
  }));
  await page.close();
  return perf;
}

const rows = [];
const fail = [];

for (const file of TOOL_PAGES) {
  const perf = await measure(file);
  rows.push({ file, group: 'tool', ...perf });
  if (!perf.runtime) fail.push(`${file}: 外观运行时未加载`);
  if (perf.mm > 2) fail.push(`${file}: matchMedia 监听 ${perf.mm}（>2，疑似重复注册）`);
  if (perf.interval > 0) fail.push(`${file}: 存在 ${perf.interval} 个 setInterval（工具页预期 0）`);
  if (perf.get > 800) fail.push(`${file}: localStorage 读取 ${perf.get} 次（>800）`);
}

// index.html：用"屏蔽运行时"的基线证明只新增 1 个监听
const indexWith = await measure('index.html');
const indexWithout = await measure('index.html', { blockRuntime: true });
const diff = indexWith.mm - indexWithout.mm;
rows.push({ file: 'index.html', group: 'home', ...indexWith });
rows.push({ file: 'index.html(blocked runtime)', group: 'home-baseline', ...indexWithout });
if (!indexWith.runtime) fail.push('index.html: 外观运行时未加载');
if (diff !== 1) fail.push(`index.html: 运行时新增 matchMedia 监听 ${diff} 个（预期 1）`);
if (indexWith.interval !== indexWithout.interval) fail.push('index.html: 运行时引入了 setInterval');

await browser.close();

const report = {
  checkedAt: new Date().toISOString(),
  rows,
  matchMediaDiffOnHome: diff,
  fail,
  verdict: fail.length === 0 ? 'PASS' : 'FAIL',
};
fs.writeFileSync(path.join(OUT, 'perf-report.json'), JSON.stringify(report, null, 2), 'utf8');
console.log(JSON.stringify(report, null, 2));
if (fail.length) process.exit(1);