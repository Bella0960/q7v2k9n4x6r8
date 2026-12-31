// 第六轮 P0-02 / P0-04 / P0-05：单聊与赴约背景空白点击隔离；首页自定义封面切栏不闪烁
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const CUSTOM_COVER = 'data:image/png;base64,' + PNG_B64;
const server = await startPwaBuiltServer({ root: 'dist' });
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await context.route('**/api/accounts/me', route => route.fulfill({ json: { ok: true, account: { id: 'MAO-FOUNDER000001', role: 'super_admin', status: 'active' } } }));
  // Real account scope is required for the new same-document roots; the old
  // unguarded test only exercised the R21 compatibility fallback.
  await context.route(/\/chat\/v21\/(?:home|r21)\.html/, async route=>{
    const response=await route.fetch();
    const body=(await response.text()).replace(/<head[^>]*>/i,head=>head+'<meta name="mao-account-id" content="MAO-FOUNDER000001"><meta name="mao-account-role" content="super_admin"><script src="/shared/js/mao-account-scope.js"><\/script>');
    await route.fulfill({response,body});
  });
  await context.addInitScript((seed) => {
    if (!localStorage.getItem('__r6_bg_seed')) {
      localStorage.setItem('__r6_bg_seed', '1');
      localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'A', name: '角色A', persona: 'A' }, { id: 'B', name: '角色B', persona: 'B' }]));
      localStorage.setItem('myProfile', JSON.stringify({ nickname: '本人' }));
      localStorage.setItem('api_settings', JSON.stringify({ apiKey: 'local-test-only', model: 'mock' }));
    }
    localStorage.setItem('chat_list_cover_v1', seed);
    window.__r6CoverSeen = [];
    document.addEventListener('DOMContentLoaded', () => {
      const el = document.getElementById('homeCover');
      if (!el) return;
      const record = () => { window.__r6CoverSeen.push(el.style.backgroundImage || ''); };
      record();
      new MutationObserver(record).observe(el, { attributes: true, attributeFilter: ['style', 'class'] });
    });
  }, CUSTOM_COVER);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));

  const home = server.origin + '/chat/v21/home.html';
  async function openHomeAndCheck(label) {
    await page.locator('#homeCover').waitFor({ timeout: 15000 });
    await page.waitForTimeout(180);
    const seen = await page.evaluate(() => window.__r6CoverSeen || []);
    assert.ok(seen.length >= 1, label + ' 应记录到封面样式');
    for (const v of seen) assert.ok(v.includes('data:image/'), label + ' 期间出现默认/空封面: ' + v.slice(0, 60));
    const now = await page.locator('#homeCover').evaluate(el => el.style.backgroundImage);
    assert.ok(now.includes('data:image/'), label + ' 当前必须显示自定义封面');
  }

  // P0-05：连续 20 次 CHATS → CONTACTS → CHATS，无默认封面闪现/灰色占位
  await page.goto(home, { waitUntil: 'domcontentloaded' });
  await openHomeAndCheck('首次进入');
  await page.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready&&window.MaoV21Chat?.listContacts);
  const token=await page.evaluate(()=>window.__r6RootToken=crypto.randomUUID());
  for (let i = 0; i < 20; i++) {
    await page.locator('#p-home.active .tabs button').filter({hasText:/^CONTACTS$/}).click();
    await page.waitForURL(url=>url.pathname.endsWith('/chat/v21/home.html')&&url.searchParams.get('page')==='contacts');
    await page.locator('#p-contacts.active .contact-directory .folder-head').waitFor({timeout:10000});
    assert.equal(await page.evaluate(()=>window.__r6RootToken),token,'切通讯录不得重载文档');
    await page.locator('#p-contacts.active .tabs button').filter({hasText:/^CHATS$/}).click();
    await page.locator('#p-home.active #homeCover').waitFor({timeout:10000});
    assert.equal(await page.evaluate(()=>window.__r6RootToken),token,'返回聊天不得重载文档');
    await openHomeAndCheck('第' + (i + 1) + '次切回 CHATS');
  }
  // MOMENTS still owns its original R21 document; Me now remains in R34.
  for (const pageName of ['moments','me']) {
    for(let i=0;i<3;i++){
      if(pageName==='me'){
        await page.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready&&window.MaoV21Chat?.listContacts);
        const meToken=await page.evaluate(()=>window.__r6MeToken=crypto.randomUUID());
        await page.locator('#p-home.active .tabs button').filter({hasText:/^ME$/}).tap();
        await page.waitForURL(url=>url.pathname.endsWith('/chat/v21/home.html')&&url.searchParams.get('page')==='me');
        await page.locator('#p-me.active .archive-link').first().waitFor();
        assert.equal(await page.evaluate(()=>window.__r6MeToken),meToken);
        await page.locator('#p-me.active .tabs button').filter({hasText:/^CHATS$/}).tap();
        await page.locator('#p-home.active #homeCover').waitFor();
        assert.equal(await page.evaluate(()=>window.__r6MeToken),meToken);
      }else{
        await page.evaluate(()=>window.go('moments'));
        await page.waitForURL(/r21\.html\?page=moments/, {timeout:10000});
        await page.evaluate(()=>window.go('home'));
        await page.waitForURL(/\/chat\/v21\/home\.html/, {timeout:10000});
      }
      await openHomeAndCheck(pageName+' 第'+(i+1)+'次切回');
    }
  }

  // P0-02：单聊空白背景/容器 20 次点击不弹窗；设置 hero 点击不弹窗；原 #p-wallpaper 入口保留
  await page.goto(server.origin + '/chat/v21/r21.html?chat=A&name=%E8%A7%92%E8%89%B2A&type=role', { waitUntil: 'domcontentloaded' });
  await page.locator('#p-chat.active').waitFor({ timeout: 10000 });
  await page.waitForTimeout(400);
  const streamBox = await page.locator('#chatStream').boundingBox();
  for (let i = 0; i < 20; i++) {
    await page.mouse.click(streamBox.x + 4, streamBox.y + Math.min(streamBox.height - 20, 40 + (i % 5) * 30));
    assert.equal(await page.locator('#overlay.active').count(), 0, '单聊空白点击第 ' + (i + 1) + ' 次不得弹层');
  }
  await page.locator('#p-chat').click({ position: { x: 3, y: 3 } });
  assert.equal(await page.locator('#overlay.active').count(), 0, '单聊容器点击不得弹层');
  await page.evaluate(() => window.go('chatSettings'));
  await page.locator('#p-chatSettings.active').waitFor({ timeout: 5000 });
  await page.locator('#p-chatSettings .hero').click({ position: { x: 20, y: 20 } });
  assert.equal(await page.locator('#overlay.active').count(), 0, '单聊设置顶部点击不得弹背景选择器');
  assert.equal(await page.locator('#p-chatSettings button[onclick*="wallpaper"]').count() >= 1, true, '原设置背景入口必须保留');
  assert.deepEqual(errors, []);
  console.log('PASS R6 background scope + 20x cover switch no flash');
} finally {
  await browser?.close();
  await server.close();
}
