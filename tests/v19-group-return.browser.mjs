import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const output = process.env.MAO_CHAT_PROOF;
if (output) await mkdir(output, { recursive: true });
const server = await startPwaBuiltServer();
const browser = await chromium.launch();
try {
  for (const width of [360, 375, 390, 393, 412, 430]) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    page.setDefaultTimeout(4000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 140)); });
    await page.route('**/*', route => route.request().url().startsWith(server.origin + '/') ? route.continue() : route.abort());
    const groups = JSON.stringify([
      { id: 'g-1', groupName: '晚间读书会', members: [] },
      { id: 'g-2', name: '已有群', members: [] },
      { id: 'g-3', title: '旧群 <A>', members: [] },
      { id: 'g-4', groupName: '隐藏群', members: [] },
    ]);
    await page.addInitScript(value => {
      if (localStorage.phone_groups) return;
      localStorage.phone_groups = value;
      localStorage['chat_history_g-1'] = JSON.stringify([{ mid: 'm1', role: 'assistant', time: 1700000000000, text: '今晚读哪一章？' }]);
      localStorage.hidden_chat_group_ids = '["g-4"]';
      localStorage.ai_custom_characters = '[{"id":"a","name":"Alpha"}]';
    }, groups);
    const home = server.origin + '/chat/v21/home.html';
    const row = page.locator('[data-conversation="g-1"] .conversation');
    const proof = {};
    async function capture(stage, selectors) {
      await page.waitForTimeout(450);
      proof[stage] = await page.evaluate(selectors => selectors.map(selector => {
        const el = document.querySelector(selector);
        const style = getComputedStyle(el);
        const { x, y, width, height } = el.getBoundingClientRect();
        return { selector, x, y, width, height, font: style.fontFamily, size: style.fontSize, spacing: style.letterSpacing, background: style.backgroundColor, image: style.backgroundImage };
      }), selectors);
      if (output) await page.screenshot({ path: output + '/' + stage + '-' + width + '.png' });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      for (const box of proof[stage]) assert.ok(box.width && box.x >= -1 && box.x + box.width <= width + 1, JSON.stringify(box));
    }
    await page.goto(home);
    await page.locator('[data-conversation="a"]').waitFor();
    assert.equal(await row.count(), 1, 'groupName-only group must appear');
    assert.equal(await row.locator('.name').textContent(), '晚间读书会');
    assert.equal(await page.locator('[data-conversation="g-2"] .name').textContent(), '已有群');
    assert.equal(await page.locator('[data-conversation="g-3"] .name').textContent(), '旧群 <A>');
    assert.equal(await page.locator('[data-conversation="g-4"]').count(), 0);
    await capture('home', ['.conversation .name', '.conversation .portrait .photo']);
    assert.equal(proof.home[1].background, 'rgb(222, 222, 222)');
    assert.equal(proof.home[1].image, 'none');
    await row.tap();
    await page.waitForURL('**/r21.html?**');
    assert.equal(new URL(page.url()).searchParams.get('type'), 'group');
    await page.waitForFunction(() => window.MaoV21Chat?.current()?.id === 'g-1');
    assert.ok((await page.locator('#chatName').textContent()).includes('晚间读书会'));
    await capture('chat', ['.chat-head', '#chatName', '#messageInput']);
    const message = page.locator('#chatStream [data-archive-message]').last();
    await message.waitFor();
    const box = await message.boundingBox();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
    await page.locator('#overlay.active #r12Menu').waitFor();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await capture('menu', ['#r12Menu']);
    assert.ok(await page.locator('#overlay.active #r12Menu').isVisible(), 'menu must stay open on touch release');
    await page.locator('#overlay').getByText('CLOSE', {exact:false}).last().tap();
    await page.locator('#overlay.active').waitFor({state:'detached'});
    assert.ok(page.url().includes('/r21.html?'));
    await page.locator('.chat-head').getByText('MENU', {exact:false}).tap();
    await page.waitForFunction(() => window.__MAO_V21_R21_STATE__.page === 'groupSettings');
    await page.locator('#p-groupSettings button[onclick="backPage()"]').first().tap();
    await page.waitForFunction(() => window.__MAO_V21_R21_STATE__.page === 'chat');
    await page.locator('.chat-head button[onclick="backPage()"]').tap();
    await page.waitForURL(home);
    await row.waitFor();
    assert.equal(await page.evaluate(() => localStorage.phone_groups), groups);
    if (output) await writeFile(output + '/' + width + '.json', JSON.stringify({proof,errors}, null, 2));
    assert.deepEqual(errors, []);
    console.log('PASS', width);
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
