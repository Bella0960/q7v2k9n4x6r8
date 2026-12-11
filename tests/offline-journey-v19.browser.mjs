import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.env.BASE || 'http://127.0.0.1:8791';
const OUT = process.env.OUT || '/tmp/mao-v19-offline-shots';
mkdirSync(OUT, { recursive: true });

const viewports = [
  { name: '375x812', width: 375, height: 812 },
  { name: '390x844', width: 390, height: 844 },
  { name: '430x932', width: 430, height: 932 }
];

const browser = await chromium.launch();
const report = [];

for (const vp of viewports) {
  const ctx = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: 2, isMobile: true, hasTouch: true
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

  await page.goto(BASE + '/chat/date/journey.html', { waitUntil: 'networkidle' });
  await page.waitForTimeout(300);

  const setup = await page.evaluate(() => {
    const back = document.querySelector('#backChat');
    const chip = document.querySelector('.scene-chip');
    const btn = document.querySelector('.begin-btn');
    const input = document.querySelector('#sceneInput');
    const cs = el => getComputedStyle(el);
    return {
      shellReady: !!(window.MAOAppShell && window.MAOAppShell.ready),
      backText: (back.textContent || '').trim(),
      backHasSvg: !!back.querySelector('svg'),
      chipRadius: cs(chip).borderTopLeftRadius,
      chipBg: cs(chip).backgroundColor,
      chipActiveBg: cs(document.querySelector('.scene-chip.active')).backgroundColor,
      beginBorder: cs(btn).borderTopWidth,
      beginBg: cs(btn).backgroundColor,
      inputBorder: cs(input).borderBottomWidth,
      bodyBg: cs(document.body).backgroundColor,
      heroFont: cs(document.querySelector('.hero-title')).fontFamily
    };
  });

  await page.screenshot({ path: `${OUT}/journey-${vp.name}-setup.png` });

  // 无角色上下文时产品会禁用「开始赴约」（群聊/直连限制），这里只做视觉探针：
  // 直接切到 travelView，避免伪造角色数据。行为链路由真实角色会话单独验证。
  const beginDisabled = await page.evaluate(() => document.querySelector('#beginJourney').disabled);
  await page.evaluate(() => {
    document.querySelector('#setupView').hidden = true;
    const tv = document.querySelector('#travelView');
    tv.hidden = false;
    document.querySelector('#progressValue').style.width = '46%';
    document.querySelector('#tl0').classList.add('done');
    document.querySelector('#tl1').classList.replace('current', 'done');
    document.querySelector('#tl2').classList.add('current');
  });
  await page.waitForTimeout(400);
  const travel = await page.evaluate(() => {
    const v = document.querySelector('#travelView');
    const dot = document.querySelector('.timeline-dot');
    return {
      setupHidden: document.querySelector('#setupView').hidden,
      travelShown: !v.hidden,
      progress: (document.querySelector('#progressValue').style.width || '0%'),
      dotRadius: getComputedStyle(dot).borderTopLeftRadius,
      title: (document.querySelector('#routeTitle').textContent || '').trim(),
      eta: (document.querySelector('#etaValue').textContent || '').trim()
    };
  });
  await page.screenshot({ path: `${OUT}/journey-${vp.name}-travel.png` });

  report.push({ viewport: vp.name, beginDisabled, setup, travel, errors });
  await ctx.close();
}

await browser.close();
console.log(JSON.stringify(report, null, 2));
