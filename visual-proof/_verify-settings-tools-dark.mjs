/* 工具页深色模式验证（第五阶段 02）
 *
 * 覆盖：light 原样 / dark 生效 / system 跟随操作系统 / 刷新保持 / 跨页实时同步
 * 判定依据：documentElement 的 dark 类 + body 与主容器的 computed background-color
 * 运行：先起 vite preview（127.0.0.1:4173），再 node visual-proof/_verify-settings-tools-dark.mjs
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173';
const OUT = path.resolve('visual-proof/_dark-proof');
fs.mkdirSync(OUT, { recursive: true });

const PAGES = [
  { file: 'settings/sound-settings.html', name: 'sound-settings', lightBody: 'rgb(229, 229, 229)', surface: '.phone-mockup' },
  { file: 'settings/font-settings.html', name: 'font-settings', lightBody: 'rgb(229, 229, 229)', surface: '.phone-mockup' },
  { file: 'settings/minimax-tts.html', name: 'minimax-tts', lightBody: 'rgb(229, 229, 229)', surface: '.phone-mockup' },
  { file: 'settings/mcp-connections.html', name: 'mcp-connections', lightBody: 'rgb(244, 244, 245)', surface: '.page' },
  { file: 'settings/image-generation.html', name: 'image-generation', lightBody: 'rgb(242, 242, 244)', surface: '.phone-shell' },
  { file: 'settings/icon-settings.html', name: 'icon-settings', lightBody: null, surface: '.phone-mockup' },
  { file: 'settings/appearance.html', name: 'appearance', lightBody: 'rgb(233, 233, 235)', surface: '.phone-mockup' },
  { file: 'settings/backup-center.html', name: 'backup-center', lightBody: null, surface: '.phone-mockup' },
  { file: 'settings/cloud-push.html', name: 'cloud-push', lightBody: null, surface: '.phone-mockup' },
];

function probe(page, surface) {
  return page.evaluate((sel) => {
    const el = sel ? document.querySelector(sel) : null;
    const rgb = (v) => {
      const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(v || '');
      return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
    };
    return {
      mode: document.documentElement.getAttribute('data-mao-color-mode'),
      darkClass: document.documentElement.classList.contains('dark'),
      colorScheme: getComputedStyle(document.documentElement).colorScheme,
      bodyBg: getComputedStyle(document.body).backgroundColor,
      bodyRgb: rgb(getComputedStyle(document.body).backgroundColor),
      surfaceBg: el ? getComputedStyle(el).backgroundColor : null,
      surfaceRgb: el ? rgb(getComputedStyle(el).backgroundColor) : null,
      runtime: !!window.MAOMAOAppearanceRuntime,
    };
  }, surface);
}

const isDarkRgb = (rgb) => !!rgb && (rgb[0] + rgb[1] + rgb[2]) / 3 < 60;

const results = [];
const fail = [];
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 440, height: 900 }, colorScheme: 'light' });

for (const p of PAGES) {
  const page = await ctx.newPage();
  const url = `${BASE}/${p.file}`;
  await page.goto(url, { waitUntil: 'load' });

  // 1) dark
  await page.evaluate(() => localStorage.setItem('maomao_color_mode', 'dark'));
  await page.reload({ waitUntil: 'load' });
  const dark = await probe(page, p.surface);
  await page.screenshot({ path: path.join(OUT, `${p.name}-dark.png`) });

  // 刷新后保持
  await page.reload({ waitUntil: 'load' });
  const darkAgain = await probe(page, p.surface);

  // 2) light（浅色必须回到原值）
  await page.evaluate(() => localStorage.setItem('maomao_color_mode', 'light'));
  await page.reload({ waitUntil: 'load' });
  const light = await probe(page, p.surface);
  await page.screenshot({ path: path.join(OUT, `${p.name}-light.png`) });

  // 3) system + 系统深色
  await page.evaluate(() => localStorage.setItem('maomao_color_mode', 'system'));
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload({ waitUntil: 'load' });
  const sysDark = await probe(page, p.surface);
  await page.screenshot({ path: path.join(OUT, `${p.name}-system-dark.png`) });

  // 4) system + 系统浅色
  await page.emulateMedia({ colorScheme: 'light' });
  await page.reload({ waitUntil: 'load' });
  const sysLight = await probe(page, p.surface);

  const row = {
    page: p.name,
    runtime: dark.runtime,
    dark: { darkClass: dark.darkClass, bodyBg: dark.bodyBg, surfaceBg: dark.surfaceBg },
    darkPersist: darkAgain.darkClass === true,
    light: { darkClass: light.darkClass, bodyBg: light.bodyBg, surfaceBg: light.surfaceBg },
    lightBaselineOk: p.lightBody ? light.bodyBg === p.lightBody : 'n/a',
    sysDarkOk: sysDark.darkClass === true,
    sysLightOk: sysLight.darkClass === false,
    darkSurfaceIsDark: isDarkRgb(dark.surfaceRgb),
  };
  results.push(row);

  if (!row.runtime) fail.push(`${p.name}: 运行时未加载`);
  if (!row.dark.darkClass) fail.push(`${p.name}: dark 模式未加 dark 类`);
  if (!row.darkSurfaceIsDark) fail.push(`${p.name}: dark 模式主容器仍为浅色 ${row.dark.surfaceBg}`);
  if (!row.darkPersist) fail.push(`${p.name}: 刷新后未保持深色`);
  if (row.light.darkClass) fail.push(`${p.name}: light 模式仍带 dark 类`);
  if (row.lightBaselineOk === false) fail.push(`${p.name}: light body 色偏离原值 ${row.light.bodyBg} != ${p.lightBody}`);
  if (!row.sysDarkOk) fail.push(`${p.name}: system + 系统深色未生效`);
  if (!row.sysLightOk) fail.push(`${p.name}: system + 系统浅色未回浅色`);

  await page.close();
}

// 5) 跨页实时同步（同一浏览器上下文，同源 storage 事件）
const a = await ctx.newPage();
const b = await ctx.newPage();
await a.goto(`${BASE}/settings/sound-settings.html`, { waitUntil: 'load' });
await b.goto(`${BASE}/settings/font-settings.html`, { waitUntil: 'load' });
await a.evaluate(() => localStorage.setItem('maomao_color_mode', 'light'));
await a.waitForTimeout(120);
await b.reload({ waitUntil: 'load' });
const bBefore = await probe(b, '.phone-mockup');
await a.evaluate(() => localStorage.setItem('maomao_color_mode', 'dark'));
await a.waitForTimeout(600);
const bAfter = await probe(b, '.phone-mockup');
const crossPage = { before: bBefore.darkClass, after: bAfter.darkClass, ok: bBefore.darkClass === false && bAfter.darkClass === true };
if (!crossPage.ok) fail.push(`跨页同步失败：before=${crossPage.before} after=${crossPage.after}`);
await a.close();
await b.close();

await browser.close();

const report = {
  base: BASE,
  checkedAt: new Date().toISOString(),
  pages: results,
  crossPage,
  fail,
  verdict: fail.length === 0 ? 'PASS' : 'FAIL',
};
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2), 'utf8');

console.log(JSON.stringify(report, null, 2));
if (fail.length) {
  console.error(`\nFAIL ${fail.length} 项`);
  process.exit(1);
}
console.log('\nPASS 全部工具页深色/浅色/跟随系统/刷新/跨页检查通过');