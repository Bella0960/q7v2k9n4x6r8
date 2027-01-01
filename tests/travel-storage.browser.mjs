import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium, webkit } from 'playwright';

const url = 'http://127.0.0.1:4176/travel/dream-travel.html';
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4176', '--strictPort'], { stdio: 'ignore' });
let browser;
try {
  for (let attempt = 0; attempt < 40; attempt++) {
    if (await fetch(url).then(response => response.ok).catch(() => false)) break;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  const engine=process.env.ENGINE==='webkit'?webkit:chromium;
  browser = await engine.launch(engine===chromium&&process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
  for (const width of [375, 390, 430]) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true });
    // This gate verifies local persistence, not the availability of the
    // third-party artwork renderer. A stalled image can hold navigation's
    // load event and abort the gate before any storage assertion runs.
    await page.route('https://trae-api-cn.mchost.guru/api/ide/v1/text_to_image?**', route => route.abort());
    await page.addInitScript(() => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === 'maomao_dream_travel_v1' && window.ignoreTravelWrites) return;
        return write.call(this, key, value);
      };
    });
    await page.goto(url);
    assert.ok(await page.locator('.feature-card .art-scene').isVisible(), 'original feature art remains');
    assert.equal(await page.locator('.art-grain').count(),0,'grain overlay is removed');
    assert.ok(await page.locator('.feature-card .art-frame').count(),'original framing remains');
    const search=page.locator('#placeSearch');
    await search.evaluate(el=>{window.__travelOriginalInput=el;el.focus()});
    await search.pressSequentially('time',{delay:20});
    assert.equal(await search.inputValue(),'time','all typed characters retained');
    assert.equal(await search.evaluate(el=>el===window.__travelOriginalInput&&document.activeElement===el),true,'search input and focus preserved');
    // Real IME event sequence: do not replace the composing input or filter
    // until the committed Chinese input arrives.
    await search.evaluate(el=>{
      el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
      el.value='月';el.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true,data:'月'}));
      el.value='月光海';el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'月光海'}));
    });
    assert.equal(await page.locator('#placeSearchResults .destination-card').count(),1);
    assert.equal(await page.locator('#placeSearchResults .place-name').innerText(),'月光海');
    await page.locator('.filter-chip[data-cat="漂浮交通"]').tap();
    assert.equal(await page.locator('#clearPlaceSearchEmpty').count(),1,'category remains actionable after typing');
    await page.locator('#clearPlaceSearchEmpty').tap();
    assert.equal(await search.inputValue(),'');
    assert.equal(await page.locator('#placeSearchResults .destination-card').count(),6);
    await search.fill('不存在的地方');
    await page.locator('#clearPlaceSearch').tap();
    assert.equal(await page.locator('#placeSearchResults .destination-card').count(),6);
    assert.equal(await search.inputValue(),'');

    await page.locator('button[data-detail]:visible').first().tap();
    assert.ok(await page.locator('.detail-overlay.show .art-scene').isVisible(),'details retain scene art');
    assert.equal(await page.locator('.art-grain').count(),0);
    const favorite = page.locator('#detailFavorite');
    assert.equal(await favorite.innerText(), '☆');
    await page.evaluate(() => { window.ignoreTravelWrites = true; });
    await favorite.tap();
    assert.equal(await favorite.innerText(), '☆');
    await page.evaluate(() => { window.ignoreTravelWrites = false; });
    await favorite.tap();
    assert.equal(await favorite.innerText(), '★');
    const savedFavorites = await page.evaluate(() => JSON.parse(localStorage.getItem('maomao_dream_travel_v1')).favorites);
    assert.equal(savedFavorites.length, 1, 'successful tap must write exactly one favorite');
    await page.reload();
    await page.locator('button[data-detail]:visible').first().tap();
    assert.equal(await favorite.innerText(), '★');
    await page.close();
  }
} finally {
  await browser?.close();
  server.kill();
}
