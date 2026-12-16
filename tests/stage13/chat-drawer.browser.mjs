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
  const home = 'https://fixture.invalid/chat/chat/chat.html';
  const row = page.locator('[data-r91-id="probe"]');
  async function drag(target, dx) {
    const box = await target.boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x+dx,y,{steps:4});
    await page.mouse.up();
  }
  for (const width of [360,375,390,393,412,430,1024]) {
    await page.setViewportSize({width,height:844});
    await page.goto(home);
    await row.waitFor();
    await drag(row, 30);
    await page.waitForTimeout(100);
    assert.equal(page.url(),home,'right drag must not open chat');
    await drag(row,-30);
    await page.waitForTimeout(350);
    assert.ok(await row.evaluate(el=>el.classList.contains('revealed')), 'short swipe must stay open');
    for (const button of await row.locator('button[data-r91-action]').all()) {
      assert.ok(await button.evaluate(el=>{
        const r=el.getBoundingClientRect();
        return r.left>=0 && r.right<=innerWidth && el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      }));
    }
    await row.locator('[data-r91-action=pin]').click();
    assert.equal(await page.evaluate(()=>localStorage.chat_pin_probe),'true');
    await page.reload();
    await row.locator('.archive-pinned').waitFor();
    await drag(row,-100);
    await row.locator('[data-r91-action=pin]').click();
    console.log('drawer',width);
  }
  await page.setViewportSize({width:390,height:844});
  await page.goto(home);
  const group = page.locator('[data-r91-id="g-probe"]');
  await group.waitFor();
  for (const [target, action, failKey] of [
    [row,'pin','chat_pin_probe'],
    [row,'mute','chat_mute_probe'],
    [group,'mute','chat_mute_g-probe'],
    [group,'unread','chat_group_read_g-probe']
  ]) {
    await drag(target,-100);
    const before = await page.evaluate(key => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function(k,v) {
        if (k === key) throw new DOMException('test','QuotaExceededError');
        return original.call(this,k,v);
      };
      return [localStorage.phone_groups,localStorage.getItem('r91_unread_g-probe'),
        localStorage.getItem('chat_lastread_g-probe'),localStorage.getItem(key)];
    }, failKey);
    await target.locator('[data-r91-action='+action+']').click();
    assert.match(await page.locator('.r91-toast').innerText(),/保存失败/);
    assert.deepEqual(await page.evaluate(key => [localStorage.phone_groups,localStorage.getItem('r91_unread_g-probe'),
      localStorage.getItem('chat_lastread_g-probe'),localStorage.getItem(key)],failKey),before);
    await page.reload();
  }
  await drag(group,-100);
  await group.locator('[data-r91-action=mute]').click();
  await page.reload();
  await group.locator('.r91-muted-badge').waitFor();
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.phone_groups)[0].preferences.muted),true);
  await row.locator('.chat-slim-card').tap();
  await page.waitForURL('**/chat-detail.html?**');
  assert.equal(new URL(page.url()).searchParams.get('id'),'probe');
  console.log('storage failures, group mute reload and deliberate tap passed');
} finally {
  await browser.close();
}
