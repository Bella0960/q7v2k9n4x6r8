/* 桌面「聊天美化」独立应用 + V21 聊天气泡真实生效/持久化验收
 * 运行：npm run build && node tests/beauty-standalone-v21.browser.mjs
 * 可用 EDGE_TEST=1 改用本机 Edge。
 */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const server = await startPwaBuiltServer();
const browser = await chromium.launch(process.env.EDGE_TEST ? { channel: 'msedge' } : {});
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => route.request().url().startsWith(server.origin + '/') ? route.continue() : route.abort());

  await page.goto(server.origin + '/index.html');
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.ai_custom_characters = JSON.stringify([
      { id: 'beauty-role-a', name: 'Alpha', persona: 'alpha' },
      { id: 'beauty-role-b', name: 'Beta', persona: 'beta' }
    ]);
    for (const id of ['beauty-role-a', 'beauty-role-b']) {
      localStorage['chat_history_' + id] = JSON.stringify([
        { mid: id + '-in', role: 'assistant', type: 'text', text: 'received', time: Date.now() },
        { mid: id + '-out', role: 'user', type: 'text', text: 'sent', time: Date.now() + 1 }
      ]);
    }
  });
  await page.reload();

  async function openBeauty(){const tile=page.locator('[data-href="theme-studio/workbench.html"]');assert.equal(await tile.count(),1);assert.equal(await page.locator('[data-href="beauty/beauty.html"]').count(),0);await tile.click();await page.waitForURL('**/theme-studio/workbench.html');await page.locator('[data-area="chat"]').tap();await page.locator('[data-workbench-panel="bubble"]').tap();await page.waitForURL('**/theme-studio/theme-studio.html?**');await page.getByText('高级气泡参数',{exact:true}).tap();await page.waitForURL('**/beauty/beauty.html?**');}
  await openBeauty();
  await page.waitForFunction(() => document.querySelectorAll('#vbScope option').length > 0);
  assert.equal(await page.locator('#btnRight').textContent(), '保存配置');
  console.log('PASS desktop-beauty-is-standalone-app');

  await page.locator('#vbMyBg').evaluate(el => {
    el.value = '#1c1c1e';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.locator('#vbMyColor').evaluate(el => {
    el.value = '#ffffff';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.locator('#vbSideRadiusTL').evaluate(el => {
    el.value = '20';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.locator('#vbSideOpacity').evaluate(el=>{el.value='100';el.dispatchEvent(new Event('input',{bubbles:true}));});
  await page.locator('#btnRight').click();
  await page.waitForFunction(() => {
    try { return String(JSON.parse(localStorage.beauty_chat_global_v1 || '{}')?.vars?.myBubbleBg || '').toLowerCase() === '#1c1c1e'; }
    catch (_) { return false; }
  });
  const saved = await page.evaluate(() => JSON.parse(localStorage.beauty_chat_global_v1).vars);
  assert.equal(saved.myBubbleBg.toLowerCase(), '#1c1c1e');
  assert.equal(saved.myBubbleColor.toLowerCase(), '#ffffff');
  assert.equal(saved.myBubbleRadiusTL, 20);
  console.log('PASS standalone-save-writes-existing-chat-beauty-store');

  await page.goto(server.origin + '/chat/v21/r21.html?chat=beauty-role-a');
  await page.waitForFunction(() => window.MaoV21Chat?.current()?.id === 'beauty-role-a' &&
    window.MAOMAOV21Beauty && document.querySelectorAll('#chatStream .msg.me .msg-body').length);
  await page.waitForTimeout(350);
  const readStyle = () => page.evaluate(() => {
    const el = document.querySelector('#chatStream .msg.me .msg-body');
    const style = getComputedStyle(el);
    return { background: style.backgroundColor, color: style.color, radius: style.borderRadius };
  });
  const applied = await readStyle();
  assert.equal(applied.background, 'rgb(28, 28, 30)');
  assert.equal(applied.color, 'rgb(255, 255, 255)');
  assert.match(applied.radius, /^20px/);
  console.log('PASS v21-chat-consumes-standalone-beauty-config', JSON.stringify(applied));

  await page.reload();
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#chatStream .msg.me .msg-body')).color === 'rgb(255, 255, 255)');
  assert.deepEqual(await readStyle(), applied);
  console.log('PASS v21-chat-beauty-persists-after-refresh');

  await page.goto(server.origin + '/chat/v21/r21.html?chat=beauty-role-b');
  await page.waitForFunction(() => window.MaoV21Chat?.current()?.id === 'beauty-role-b' &&
    document.querySelectorAll('#chatStream .msg.me .msg-body').length);
  await page.waitForTimeout(350);
  assert.deepEqual(await readStyle(), applied);
  console.log('PASS v21-beauty-is-global-not-role-leaked');

  await page.goto(server.origin + '/index.html');
  await openBeauty();
  await page.waitForFunction(() => document.querySelector('#vbMyBg')?.value.toLowerCase() === '#1c1c1e');
  assert.equal(await page.locator('#vbMyColor').inputValue().then(v => v.toLowerCase()), '#ffffff');
  console.log('PASS beauty-page-reopens-with-saved-values');

  await page.locator('.back-btn').click();
  await page.waitForURL('**/theme-studio/workbench.html');await page.locator('.nav a').first().tap();await page.locator('#workbenchCover').waitFor();await page.locator('.nav a').first().tap();await page.waitForURL(/\/index\.html$/);
  console.log('PASS beauty-back-returns-to-real-desktop');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}