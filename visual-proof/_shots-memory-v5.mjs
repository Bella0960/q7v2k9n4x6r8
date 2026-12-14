import { chromium } from 'playwright';
import fs from 'node:fs';
const ORIGIN = 'http://127.0.0.1:5173';
const OUT = 'visual-proof/shots-memory-v5';
fs.mkdirSync(OUT, { recursive: true });
const br = await chromium.launch({ headless: true, args: ['--no-sandbox', '--no-proxy-server'] });

const now = Date.now();
const seed = async (ctx) => ctx.addInitScript(([now]) => {
  localStorage.setItem('ai_custom_characters', JSON.stringify([
    { id: 'TEST_M_A', name: 'Aki' }, { id: 'TEST_M_B', name: 'Amber' }
  ]));
  localStorage.setItem('chat_memories_TEST_M_A', JSON.stringify([
    { id: 'mA1', content: '今天他跟我去了街角的咖啡馆。外面的雪下得很大，我们坐在靠窗的位置，点了一杯热拿铁。好开心。只要看着他认真的样子，就觉得时间过得很慢。', category: 'plot', importance: 4, status: 'fixed', createdAt: now - 3600000, place: 'SAPPORO COFFEE' },
    { id: 'mA2', content: '设备重启的第五次。我们在屏幕两端沉默了很久。那种不用说话也能感受到的安静，比任何语言都让我觉得踏实。', category: 'detail', importance: 3, status: 'pending', createdAt: now - 86400000 * 2 }
  ]));
  localStorage.setItem('chat_history_TEST_M_A', JSON.stringify([
    { role: 'user', text: '今天下雪了，我们去咖啡馆吧', time: now - 90000000 }
  ]));
}, [now]);

const targets = [
  { name: 'mobile-375', width: 375, height: 812, isMobile: true },
  { name: 'mobile-390', width: 390, height: 844, isMobile: true },
  { name: 'mobile-430', width: 430, height: 932, isMobile: true },
  { name: 'desktop-1280', width: 1280, height: 900, isMobile: false }
];

for (const t of targets) {
  const ctx = await br.newContext({ viewport: { width: t.width, height: t.height }, isMobile: t.isMobile, serviceWorkers: 'block', deviceScaleFactor: 2 });
  await seed(ctx);
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message.slice(0, 120)));
  await p.goto(ORIGIN + '/worldbook/memory/memory.html', { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(1600);
  await p.screenshot({ path: `${OUT}/new-${t.name}.png` });

  if (t.name === 'mobile-390') {
    await p.click('#maoIndexTrigger'); await p.waitForTimeout(500);
    await p.screenshot({ path: `${OUT}/new-390-index.png` });
    await p.click('#maoIndexTrigger'); await p.waitForTimeout(300);
    await p.click('#phoneTheme .top-nav .nav-text:last-child'); await p.waitForTimeout(600);
    await p.screenshot({ path: `${OUT}/new-390-studio.png` });
  }
  console.log(t.name, 'errors', errs.length ? errs : 'none');
  await ctx.close();
}

// 原件基准截图（样机数据，供布局对照）
for (const t of [{ name: 'orig-375', width: 375, height: 812 }, { name: 'orig-390', width: 390, height: 844 }, { name: 'orig-430', width: 430, height: 932 }, { name: 'orig-1280', width: 1280, height: 900 }]) {
  const ctx = await br.newContext({ viewport: { width: t.width, height: t.height }, isMobile: t.width < 500, serviceWorkers: 'block', deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  await p.goto(ORIGIN + '/.verify-assets/memory-v5-original.html', { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(700);
  await p.screenshot({ path: `${OUT}/${t.name}.png` });
  await ctx.close();
}
await br.close();
console.log('done');
