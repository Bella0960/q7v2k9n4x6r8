import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { resolve } from 'node:path';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage({ isMobile:true, hasTouch:true, serviceWorkers:'block' });
  page.setDefaultTimeout(4000);
  // Replay only local production artifacts. No server, live account or API.
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== 'https://fixture.invalid') return route.abort();
    await route.fulfill({path:resolve('dist', '.' + url.pathname)}).catch(() => route.abort());
  });
  await page.addInitScript(() => {
    if (localStorage.ai_custom_characters) return;
    localStorage.ai_custom_characters = JSON.stringify([{id:'probe',name:'Probe'}]);
    localStorage.phone_groups = JSON.stringify([{id:'g-probe',name:'Group',members:[],preferences:{}}]);
  });
  for (const width of [360,375,390,393,412,430]) {
    await page.setViewportSize({width,height:844});
    for (const id of ['probe','g-probe']) {
      await page.goto('https://fixture.invalid/chat/chat/chat-detail.html?id='+id);
      const input = page.locator('#chat-input');
      await input.fill('候选词');
      // Observe the real composer bindings without invoking an AI provider.
      await page.evaluate(() => {
        window.calls = [];
        window.sendMsg = options => window.calls.push(options || 'send');
      });
      const accepted = await input.evaluate(el => [
        {isComposing:true}, {keyCode:229}, {shiftKey:true}
      ].map(init=>el.dispatchEvent(new KeyboardEvent('keydown',{
        bubbles:true,cancelable:true,key:'Enter',...init
      }))));
      assert.deepEqual(accepted,[true,true,true]);
      assert.deepEqual(await page.evaluate(()=>window.calls),[]);
      await input.press('Enter');
      await page.locator('.send-pair-send').tap();
      await page.locator('#chat-gen-btn').tap();
      assert.deepEqual(await page.evaluate(()=>window.calls),['send','send',{contextOnly:true,manualContinue:true}]);
      assert.equal(await input.inputValue(),'候选词');
      console.log('IME and SEND/GEN',width,id);
    }
  }
  await page.goto('https://fixture.invalid/chat/chat/chat-detail.html?id=probe');
  const input = page.locator('#chat-input');
  const text = '输入法确认后发送';
  await input.fill(text);
  await input.dispatchEvent('keydown',{key:'Enter',isComposing:true});
  await page.waitForTimeout(250);
  assert.equal(await input.inputValue(),text);
  await page.locator('.send-pair-send').tap();
  const sent = page.locator('#chat-messages .msg-row.sent').filter({hasText:text});
  await sent.waitFor();
  await page.reload();
  await sent.waitFor();
  assert.equal(await sent.count(),1);
  console.log('real local SEND survives reload once');
} finally {
  await browser.close();
}
