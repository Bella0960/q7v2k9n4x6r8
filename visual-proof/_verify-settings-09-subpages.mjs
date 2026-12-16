import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage({viewport:{width:360,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  page.setDefaultTimeout(6000);
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== 'https://fixture.invalid') return route.abort();
    return route.fulfill({path:resolve('dist', '.' + url.pathname)}).catch(() => route.abort());
  });
  await page.goto('https://fixture.invalid/settings/settings.html');
  await page.locator('.lp-item[data-idx="8"]').tap();
  const host = page.locator('[data-v9-page="09"]');
  for (const width of [360,375,390,393,412,430]) {
    await page.setViewportSize({width,height:844});
    for (const id of ['soundPage','hapticPage','longPressPage']) {
      await host.locator('[data-open-sub="'+id+'"]').tap();
      const sub = host.locator('#'+id);
      await host.locator('#'+id+'.active').waitFor();
      await sub.evaluate(el => Promise.all(el.getAnimations().map(a=>a.finished)));
      const box = await sub.boundingBox();
      const frame = await host.boundingBox();
      for (const key of ['x','y','width','height']) {
        assert.ok(Math.abs(box[key]-frame[key])<1, JSON.stringify({width,id,frame,box}));
      }
      assert.ok(await sub.locator('.subpage-body').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await sub.locator('[data-back]').tap();
      await page.locator('#deckUi #backBtn').waitFor();
      await sub.evaluate(el => Promise.all(el.getAnimations().map(a=>a.finished)));
      console.log('PASS',width,id);
    }
  }
  await page.locator('#deckUi #backBtn').tap();
  await page.locator('#launchpad:not(.hide)').waitFor();
} finally {
  await browser.close();
}
