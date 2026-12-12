import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.env.BASE || 'http://127.0.0.1:8791';
const OUT = process.env.OUT || '/tmp/mao-v19-offline-shots';
mkdirSync(OUT, { recursive: true });

const viewports = [
  { name: '1280x800', width: 1280, height: 800 },
  { name: '375x812', width: 375, height: 812 },
  { name: '390x844', width: 390, height: 844 },
  { name: '430x932', width: 430, height: 932 }
];

const browser = await chromium.launch();
const report = [];

for (const vp of viewports) {
  const ctx = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: 2, isMobile: vp.width < 500, hasTouch: vp.width < 500
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('requestfailed', r => errors.push(r.url() + ' ' + r.failure()?.errorText));
  page.on('response', r => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url()); });
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

  await page.clock.install();
  await ctx.addInitScript(() => localStorage.setItem('ai_custom_characters',
    JSON.stringify([{ id: 'v19-test', name: '测试角色' }])));
  await page.goto(BASE + '/chat/date/journey.html?id=v19-test', { waitUntil: 'networkidle' });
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

  assert.ok(setup.shellReady && !setup.backHasSvg && setup.backText.includes('BACK'));
  await page.locator('[data-scene="海边"]').click();
  assert.equal(await page.inputValue('#sceneInput'), '海边');
  const beginDisabled = await page.isDisabled('#beginJourney');
  assert.equal(beginDisabled, false);
  await page.click('#beginJourney');
  await page.waitForSelector('#travelView');
  await page.clock.fastForward(12000);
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

  assert.ok(travel.setupHidden && travel.travelShown && travel.title.includes('海边'));
  assert.ok(parseFloat(travel.progress) > 0);
  assert.equal(await page.locator('.sys-scroll:visible').count(), 1);
  assert.ok(await page.evaluate(() => MAOAppShell.scrollOwners <= 1));
  await page.clock.fastForward(20000);
  await page.clock.fastForward(1600);
  await page.waitForURL(/date[.]html.*arrived=1/);
  assert.equal(new URL(page.url()).searchParams.get('scene'), '海边');
  await page.waitForSelector('#story');
  report.push({ viewport: vp.name, beginDisabled, setup, travel, errors });
  assert.deepEqual(errors, []);
  await ctx.close();
}

await browser.close();
console.log(JSON.stringify(report, null, 2));
