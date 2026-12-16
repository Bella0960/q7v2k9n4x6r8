import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
const require = createRequire('D:/MAOMAO/worktrees/mao-cumulative-20261216/');
const { chromium } = require('playwright');

const DIST = 'D:/MAOMAO/worktrees/mao-cumulative-20261216/dist';
const OUT = 'D:/MAOMAO/cache/integration-20261216/extended-layout';
mkdirSync(OUT, { recursive: true });
const widths = [320, 390, 430];
const result = { generatedAt: new Date().toISOString(), widths, chatList: [], composer: [], overlays: [], settingsPages: [] };

const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== 'https://fixture.invalid') return route.abort();
    await route.fulfill({ path: resolve(DIST, '.' + url.pathname) }).catch(() => route.abort());
  });
  await context.addInitScript(() => {
    const chars = Array.from({ length: 120 }, (_, i) => ({ id: 'long-' + String(i).padStart(3, '0'), name: '长列表角色 ' + i }));
    localStorage.ai_custom_characters = JSON.stringify(chars);
    localStorage.phone_groups = JSON.stringify([]);
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);

  for (const width of widths) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('https://fixture.invalid/chat/chat/chat.html', { waitUntil: 'domcontentloaded' });
    await page.locator('[data-r91-id]').first().waitFor();
    const list = await page.evaluate(async () => {
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      const doc = document.documentElement;
      const scrollers = [...document.querySelectorAll('*')].filter(el => el.scrollHeight > el.clientHeight + 20 && el.clientHeight > 120);
      let scroller = scrollers.sort((a,b) => (b.scrollHeight-b.clientHeight)-(a.scrollHeight-a.clientHeight))[0] || doc;
      const before = { scrollTop: scroller.scrollTop, scrollHeight: scroller.scrollHeight, clientHeight: scroller.clientHeight };
      scroller.scrollTop = scroller.scrollHeight;
      await sleep(350);
      const after = { scrollTop: scroller.scrollTop, scrollHeight: scroller.scrollHeight, clientHeight: scroller.clientHeight };
      const rows = document.querySelectorAll('[data-r91-id]');
      const visible = [...rows].filter(el => { const r=el.getBoundingClientRect(); return r.bottom>0 && r.top<innerHeight; }).length;
      return { horizontalOverflow: doc.scrollWidth - innerWidth, rowCount: rows.length, visibleRows: visible, before, after,
        reachedBottom: after.scrollTop + after.clientHeight >= after.scrollHeight - 4 };
    });
    result.chatList.push({ width, ...list });
    await page.screenshot({ path: `${OUT}/${width}-chat-long-list.png` });

    await page.goto('https://fixture.invalid/chat/chat/chat-detail.html?id=long-119', { waitUntil: 'domcontentloaded' });
    await page.locator('#chat-input').waitFor();
    await page.locator('#chat-input').click();
    await page.waitForTimeout(250);
    const composer = await page.evaluate(() => {
      const input = document.querySelector('#chat-input');
      const r = input.getBoundingClientRect();
      return { focused: document.activeElement === input, left:r.left, right:r.right, top:r.top, bottom:r.bottom,
        inViewport:r.top>=0 && r.bottom<=innerHeight, horizontalOverflow:document.documentElement.scrollWidth-innerWidth };
    });
    result.composer.push({ width, ...composer });
    await page.screenshot({ path: `${OUT}/${width}-composer-focus.png` });

    await page.locator('#plus-action-btn').click();
    await page.waitForSelector('#plusPanelOverlay.active', { state: 'visible' });
    await page.waitForTimeout(450);
    const overlay = await page.evaluate(() => {
      const o = document.querySelector('#plusPanelOverlay');
      const s = document.querySelector('#plusPanelSheet');
      const or = o.getBoundingClientRect(), sr = s.getBoundingClientRect();
      const cx = sr.left + sr.width/2, cy = sr.top + sr.height/2;
      const hit = document.elementFromPoint(cx, cy);
      return { overlay:{x:or.x,y:or.y,width:or.width,height:or.height}, sheet:{x:sr.x,y:sr.y,width:sr.width,height:sr.height},
        withinViewport: sr.left>=0 && sr.right<=innerWidth && sr.top>=0 && sr.bottom<=innerHeight,
        centerHitInsideSheet: !!(hit && s.contains(hit)), horizontalOverflow:document.documentElement.scrollWidth-innerWidth };
    });
    result.overlays.push({ width, ...overlay });
    await page.screenshot({ path: `${OUT}/${width}-plus-overlay.png` });
    writeFileSync('D:/MAOMAO/cache/integration-20261216/extended-layout.json', JSON.stringify(result,null,2), 'utf8');
  }

  await page.setViewportSize({ width: 390, height: 844 });
  for (let idx=0; idx<13; idx++) {
    const key = String(idx+1).padStart(2,'0');
    try {
      await page.goto('https://fixture.invalid/settings/settings.html', { waitUntil: 'domcontentloaded' });
      await page.locator(`.lp-item[data-idx="${idx}"]`).tap();
      const host = page.locator(`[data-v9-page="${key}"]`);
      await host.waitFor();
      await page.waitForFunction(k => {
        const h = document.querySelector(`[data-v9-page="${k}"]`);
        const b = h?.shadowRoot?.querySelector('.page, main, .subpage-body') || h?.shadowRoot?.firstElementChild;
        return b && b.getBoundingClientRect().height > 100;
      }, key, { timeout: 8000 });
      await page.waitForTimeout(700);
      const metrics = await host.evaluate(el => {
        const root = el.shadowRoot;
        const body = root?.querySelector('.subpage-body, main, .page') || root?.firstElementChild;
        const r = (body || el).getBoundingClientRect();
        return { attached: !!root, width:r.width, height:r.height, horizontalOverflow: body ? body.scrollWidth-body.clientWidth : null,
          hostWidth: el.getBoundingClientRect().width };
      });
      result.settingsPages.push({ key, ok:true, ...metrics });
      await page.screenshot({ path: `${OUT}/390-settings-${key}.png` });
    } catch (error) {
      result.settingsPages.push({ key, ok:false, error: error.message.split('\n')[0] });
      await page.screenshot({ path: `${OUT}/390-settings-${key}-error.png` }).catch(()=>{});
    }
    writeFileSync('D:/MAOMAO/cache/integration-20261216/extended-layout.json', JSON.stringify(result,null,2), 'utf8');
  }
  console.log(JSON.stringify(result,null,2));
} finally {
  await browser.close();
}
