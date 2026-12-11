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
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

  await page.goto(BASE + '/chat/date/date.html?preview=1', { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);

  const probe = await page.evaluate(() => {
    const q = s => document.querySelector(s);
    const scroll = q('#story');
    const blocks = document.querySelectorAll('#story .scene-block');
    const kinds = {};
    document.querySelectorAll('#story .scene-block').forEach(el => {
      const k = el.classList.contains('scene-dialogue') ? 'dialogue'
        : el.classList.contains('scene-action') ? 'action' : 'narration';
      kinds[k] = (kinds[k] || 0) + 1;
    });
    const shell = window.MAOAppShell || null;
    return {
      shellReady: !!(shell && shell.ready),
      shellVh: getComputedStyle(document.documentElement).getPropertyValue('--sys-shell-vh').trim(),
      scrollOwners: shell ? shell.scrollOwners : null,
      navText: (q('#backLink') || {}).textContent,
      menuText: (q('#writingBtn') || {}).textContent,
      sendText: (q('#dateSend') || {}).textContent,
      genVisible: !!q('#replyOptionsBtn'),
      sceneBlocks: blocks.length,
      kinds,
      composerBorder: getComputedStyle(q('#dateInput')).borderBottomWidth,
      bodyOverflow: getComputedStyle(document.body).overflow,
      storyOverflow: getComputedStyle(scroll).overflowY,
      storyScrollable: scroll.scrollHeight > scroll.clientHeight,
      bylineBg: getComputedStyle(q('#byline')).backgroundColor,
      bylineRadius: getComputedStyle(q('#byline')).borderRadius
    };
  });

  await page.screenshot({ path: `${OUT}/offline-${vp.name}.png`, fullPage: false });

  // sheet: open via [ MENU ]
  await page.click('#writingBtn');
  await page.waitForTimeout(320);
  const sheet = await page.evaluate(() => {
    const pop = document.querySelector('#writingPop');
    const r = pop.getBoundingClientRect();
    const cs = getComputedStyle(pop);
    return {
      shown: pop.classList.contains('show'),
      left: Math.round(r.left), width: Math.round(r.width),
      centered: Math.abs((r.left + r.width / 2) - window.innerWidth / 2) < 3,
      position: cs.position, bg: cs.backgroundColor,
      layer: pop.getAttribute('data-sys-layer'),
      stack: (window.MAOAppShell || {}).layers ? window.MAOAppShell.layers.length : null
    };
  });
  await page.screenshot({ path: `${OUT}/offline-${vp.name}-sheet.png` });

  // Escape closes only the top layer
  await page.keyboard.press('Escape');
  await page.waitForTimeout(320);
  const afterEsc = await page.evaluate(() => ({
    shown: document.querySelector('#writingPop').classList.contains('show'),
    stack: (window.MAOAppShell || {}).layers ? window.MAOAppShell.layers.length : null,
    focus: document.activeElement && document.activeElement.id
  }));

  report.push({ viewport: vp.name, probe, sheet, afterEsc, errors });
  await ctx.close();
}

await browser.close();
console.log(JSON.stringify(report, null, 2));
