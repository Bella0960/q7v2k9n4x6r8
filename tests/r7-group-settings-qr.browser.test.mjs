// 第七轮 P0-01 / P0-02：群聊设置顶部无重叠，群二维码按群标识动态生成并与原稿视觉一致。
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const server = await startPwaBuiltServer({ root: 'dist' });
let browser;
try {
  browser = process.env.ENGINE==='webkit' ? await webkit.launch() : await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await context.route('**/api/accounts/me', route => route.fulfill({ json: { ok: true, account: { id: 'MAO-FOUNDER000001', role: 'super_admin', status: 'active' } } }));
  await context.addInitScript(() => {
    if (localStorage.getItem('__r7_group_qr_seeded')) return;
    localStorage.setItem('__r7_group_qr_seeded', '1');
    localStorage.setItem('myProfile', JSON.stringify({ nickname: '布局测试', avatar: '' }));
    localStorage.setItem('ai_custom_characters', JSON.stringify([
      { id: 'A', name: '林深', persona: '安静', createdAt: 1 },
      { id: 'B', name: '周遥', persona: '开朗', createdAt: 1 }
    ]));
    localStorage.setItem('phone_groups', JSON.stringify([
      { id: 'G7K2', name: '测试群聊', groupName: '测试群聊', handle: 'test_group', type: 'group', owner: 'me', avatar: '', members: [{ id: 'A', name: '林深' }, { id: 'B', name: '周遥' }], preferences: {}, settings: {} },
      { id: 'G9X8', name: '另一个群聊', groupName: '另一个群聊', handle: 'other_group', type: 'group', owner: 'me', avatar: '', members: [{ id: 'A', name: '林深' }], preferences: {}, settings: {} }
    ]));
    localStorage.setItem('api_profiles_v1', JSON.stringify([{ id: 'p1', name: 'mock', provider: 'custom', baseUrl: 'https://mock-maomao.test/v1', apiKey: 'synthetic-key-r7', model: 'mock-model' }]));
    localStorage.setItem('api_active_profile', 'p1');
    localStorage.setItem('api_settings', JSON.stringify({ apiKey: 'synthetic-key-r7', model: 'mock-model', baseUrl: 'https://mock-maomao.test/v1' }));
    localStorage.setItem('sticker_libraries', '[]');
  });
  let qrRequests = 0;
  await context.route('**/qrcode-generator.js*', async route => {
    qrRequests++;
    // Exercise asynchronous loading, not just cached synchronous generation.
    await new Promise(resolve => setTimeout(resolve, 150));
    await route.continue();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message).slice(0, 180)));
  const openGroupSettings = async (id = 'G7K2', name = '测试群聊') => {
    await page.goto(server.origin + '/chat/v21/r21.html?chat=' + id + '&name=' + encodeURIComponent(name) + '&type=group', { waitUntil: 'domcontentloaded' });
    await page.locator('#p-chat.active').waitFor({ timeout: 10000 });
    await page.locator('#p-chat header button', { hasText: 'MENU' }).click();
    await page.locator('#p-groupSettings.active').waitFor({ timeout: 8000 });
    await page.waitForTimeout(120);
  };
  const rectsOverlap = (a, b) => !(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y);
  const assertHeaderLayout = async (label) => {
    const layout = await page.evaluate(() => {
      const page = document.getElementById('p-groupSettings');
      const profile = page.querySelector('.group-profile');
      const avatar = profile.querySelector('button .photo');
      const index = profile.querySelector('.index');
      const name = profile.querySelector('.group-name');
      const meta = profile.querySelector('.group-meta');
      const rect = el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; };
      return {
        profiles: page.querySelectorAll('.group-profile').length,
        names: page.querySelectorAll('.group-profile .group-name').length,
        metas: page.querySelectorAll('.group-profile .group-meta').length,
        avatarDisplay: getComputedStyle(avatar).display,
        avatar: rect(avatar), index: rect(index), name: rect(name), meta: rect(meta),
        nameText: name.textContent, metaText: meta.textContent, indexText: index.textContent
      };
    });
    assert.equal(layout.profiles, 1, label + '：只能有一个群资料头');
    assert.equal(layout.names, 1);
    assert.equal(layout.metas, 1);
    assert.equal(layout.avatarDisplay, 'block', label + '：群头像必须恢复为块级原稿元素');
    assert.ok(layout.avatar.width >= 63 && layout.avatar.height >= 63, label + '：群头像尺寸应为 64×64，实际 ' + JSON.stringify(layout.avatar));
    assert.equal(rectsOverlap(layout.index, layout.meta), false, label + '：G 编号不得与成员信息重叠');
    assert.equal(rectsOverlap(layout.index, layout.name), false, label + '：G 编号不得与群名称重叠');
    assert.equal(rectsOverlap(layout.avatar, layout.meta), false, label + '：头像不得压住成员信息');
    assert.match(layout.metaText, /3 MEMBERS/);
  };

  await openGroupSettings();
  assert.equal(await page.locator('#p-groupSettings .group-profile .photo').evaluate(el => el.tagName), 'DIV', '根因修复应恢复原稿 div 头像');
  await assertHeaderLayout('390px');
  // 重复进入不追加重复节点
  for (let i = 0; i < 3; i++) {
    await page.locator('#p-groupSettings header button', { hasText: 'BACK' }).click();
    await page.locator('#p-chat.active').waitFor({ timeout: 5000 });
    await page.locator('#p-chat header button', { hasText: 'MENU' }).click();
    await page.locator('#p-groupSettings.active').waitFor({ timeout: 5000 });
  }
  await assertHeaderLayout('重复进入');

  // 多尺寸无重叠
  for (const width of [360, 412, 430, 768]) {
    await page.setViewportSize({ width, height: width === 768 ? 1024 : 844 });
    await page.waitForTimeout(100);
    await page.evaluate(() => window.v21RenderGroupSettings());
    await assertHeaderLayout(width + 'px');
  }
  await page.setViewportSize({ width: 390, height: 844 });

  // 群二维码入口（使用现有群资料 04 入口，不新增按钮）
  const qrRow = page.locator('#p-groupSettings .setting-row').filter({ hasText: '群二维码' });
  assert.equal(qrRequests, 0, 'R21 and group settings must not load QR until the existing QR entry is clicked');
  await qrRow.focus();
  await qrRow.click();
  const dialog = page.locator('#mao-group-qr-preview dialog');
  await page.waitForFunction(() => document.querySelector('#mao-group-qr-preview dialog')?.open === true, null, { timeout: 3000 });
  assert.equal(qrRequests, 1, 'first QR click loads the existing generator once');
  assert.equal(await dialog.locator('.sysheader').innerText(), 'GROUP QR\nPREVIEW');
  assert.equal(await dialog.locator('.qr-group-name').textContent(), '测试群聊');
  const firstSvg = await dialog.locator('.group-qr-symbol').evaluate(el => ({ viewBox: el.getAttribute('viewBox'), d: el.querySelector('path')?.getAttribute('d') || '', fill: el.querySelector('path')?.getAttribute('fill') || '', rect: el.querySelector('rect')?.getAttribute('fill') || '', width: el.getBoundingClientRect().width }));
  assert.ok(firstSvg.d.length > 300, '二维码矩阵必须真实生成');
  assert.equal(firstSvg.fill, '#886060');
  assert.equal(firstSvg.rect, '#f7f7f7');
  assert.ok(Math.abs(firstSvg.width - 174) < 1, '桌面/手机 390 下二维码宽度应为 174px，实际 ' + firstSvg.width);
  const dlgBox = await dialog.boundingBox();
  const viewport = page.viewportSize();
  assert.ok(Math.abs(dlgBox.width - Math.min(viewport.width * 0.85, 350)) < 1.5, 'dialog 宽度应遵循原稿 min(85vw,350px)');
  assert.equal(await page.evaluate(() => window.v21GroupQrPayload('G7K2')), 'mao://group?id=G7K2');
  const payload = await page.evaluate(() => window.v21GroupQrPayload('G7K2'));
  assert.equal(/apiKey|synthetic-key|token|测试群聊|chat_history|persona/i.test(payload), false, '二维码载荷不得包含敏感信息');
  // 关闭恢复焦点到原入口
  await dialog.locator('.close').click();
  await page.waitForFunction(() => !document.querySelector('#mao-group-qr-preview dialog').open);
  assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.textContent.includes('群二维码')), true, '关闭后焦点应回到原入口');

  // 不同群聊生成不同二维码；改名/改成员后信息同步
  await openGroupSettings('G9X8', '另一个群聊');
  await page.locator('#p-groupSettings .setting-row').filter({ hasText: '群二维码' }).click();
  await page.waitForFunction(() => document.querySelector('#mao-group-qr-preview dialog')?.open === true);
  const second = await page.locator('#mao-group-qr-preview dialog .group-qr-symbol path').getAttribute('d');
  assert.equal(await page.locator('#mao-group-qr-preview dialog .qr-group-name').textContent(), '另一个群聊');
  assert.notEqual(second, firstSvg.d, '不同群聊不得共用固定二维码');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('#mao-group-qr-preview dialog').open);

  // 修改群名与成员后重新渲染应使用正式数据
  await page.evaluate(() => {
    const groups = JSON.parse(localStorage.getItem('phone_groups') || '[]');
    const g = groups.find(x => x.id === 'G9X8');
    g.name = '改名后的群'; g.groupName = '改名后的群'; g.members.push({ id: 'B', name: '周遥' });
    localStorage.setItem('phone_groups', JSON.stringify(groups));
  });
  await openGroupSettings('G9X8', '改名后的群');
  assert.equal(await page.locator('#p-groupSettings .group-name').textContent(), '改名后的群');
  assert.match(await page.locator('#p-groupSettings .group-meta').innerText(), /3 MEMBERS/);
  await page.locator('#p-groupSettings .setting-row').filter({ hasText: '群二维码' }).click();
  await page.waitForFunction(() => document.querySelector('#mao-group-qr-preview dialog')?.open === true);
  assert.equal(await page.locator('#mao-group-qr-preview dialog .qr-group-name').textContent(), '改名后的群');

  assert.deepEqual(errors, []);
  console.log('PASS R7 group settings layout + dynamic group QR');
} finally {
  await browser?.close();
  await server.close();
}
