// 第五轮：390×844 / 411×818 / 600×960、键盘视口缩放、横竖屏与浮层不裁切回归
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const server = await startPwaBuiltServer({ root: 'dist' });
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
  for (const [width, height] of [[390, 844], [411, 818], [600, 960]]) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: width < 480, serviceWorkers: 'block' });
    await context.route('**/api/accounts/me', route => route.fulfill({ json: { ok: true, account: { id: 'MAO-FOUNDER000001', role: 'super_admin', status: 'active' } } }));
    await context.addInitScript(() => {
      localStorage.setItem('myProfile', JSON.stringify({ nickname: '移动测试', avatar: '' }));
      localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'A', name: '角色甲', persona: 'p', createdAt: 1 }]));
      localStorage.setItem('phone_current_contact', 'A');
      localStorage.setItem('chat_history_A', JSON.stringify([{ mid: 'm1', role: 'user', from: 'me', type: 'text', text: '你好', time: Date.now() - 2000 }, { mid: 'm2', role: 'assistant', type: 'text', text: '在的。', time: Date.now() - 1000 }]));
      localStorage.setItem('api_profiles_v1', JSON.stringify([{ id: 'p1', name: '主方案', baseUrl: 'https://mock.test/v1', apiKey: 'k', model: 'm' }]));
      localStorage.setItem('api_active_profile', 'p1');
      localStorage.setItem('api_settings', JSON.stringify({ id: 'p1', name: '主方案', baseUrl: 'https://mock.test/v1', apiKey: 'k', model: 'm' }));
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));

    const geometry = () => page.evaluate(() => ({
      vw: innerWidth, vh: innerHeight, docW: document.documentElement.scrollWidth,
      fy: scrollY, input: (() => { const r = document.getElementById('messageInput')?.getBoundingClientRect(); return r && { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; })()
    }));

    // 聊天页：输入聚焦 + 模拟软键盘（视口高度缩小）+ 收起 + 横屏切换
    await page.goto(server.origin + '/chat/v21/r21.html?id=A&type=role', { waitUntil: 'domcontentloaded' });
    await page.locator('#p-home.active, #p-chat.active').first().waitFor({ timeout: 15000 });
    if (!(await page.locator('#p-chat.active').count())) {
      await page.evaluate(() => { try { window.openChat('A'); } catch (_) {} });
      await page.locator('#p-chat.active').waitFor({ timeout: 8000 });
    }
    await page.waitForTimeout(350);
    await page.locator('#messageInput').focus();
    let m = await geometry();
    assert.equal(m.docW, m.vw, `${width} 聊天输入聚焦横向溢出`);
    assert.ok(m.input && m.input.left >= 0 && m.input.right <= m.vw + 1 && m.input.bottom <= m.vh + 1, `${width} 输入框聚焦越界`);
    const keyboardHeight = Math.max(240, Math.round(height * 0.38));
    await page.setViewportSize({ width, height: height - keyboardHeight });
    await page.waitForTimeout(450);
    m = await geometry();
    assert.equal(m.docW, m.vw, `${width} 键盘弹出横向溢出`);
    assert.ok(m.input && m.input.top >= 0 && m.input.bottom <= m.vh + 1, `${width} 键盘弹出时输入框被遮挡`);
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(450);
    m = await geometry();
    assert.equal(m.docW, m.vw, `${width} 键盘收起横向溢出`);
    assert.ok(m.input && m.input.bottom <= m.vh + 1 && m.fy === 0, `${width} 键盘收起后布局未恢复`);
    // 横屏切换
    await page.setViewportSize({ width: height, height: width });
    await page.waitForTimeout(450);
    m = await geometry();
    assert.equal(m.docW, m.vw, `${width} 横屏横向溢出`);
    assert.ok(m.input && m.input.left >= 0 && m.input.right <= m.vw + 1 && m.input.bottom <= m.vh + 1, `${width} 横屏输入框越界`);
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(350);

    // 创建群聊浮层（含底部按钮）不越界
    await page.goto(server.origin + '/chat/v21/home.html', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(500);
    await page.evaluate(() => window.newGroup && window.newGroup());
    await page.locator('#v21GroupCreator').waitFor({ timeout: 5000 });
    const groupBox = await page.evaluate(() => {
      const b = document.querySelector('#v21GroupCreator').getBoundingClientRect();
      const btn = document.querySelector('#v21GroupCreate').getBoundingClientRect();
      return { docW: document.documentElement.scrollWidth, vw: innerWidth, vh: innerHeight, b: { top: b.top, bottom: b.bottom, left: b.left, right: b.right }, btn: { top: btn.top, bottom: btn.bottom } };
    });
    assert.equal(groupBox.docW, groupBox.vw, `${width} 建群浮层横向溢出`);
    assert.ok(groupBox.b.left >= 0 && groupBox.b.right <= groupBox.vw + 1 && groupBox.b.top >= 0 && groupBox.b.bottom <= groupBox.vh + 1, `${width} 建群浮层被裁切`);
    assert.ok(groupBox.btn.top >= 0 && groupBox.btn.bottom <= groupBox.vh + 1, `${width} 建群按钮被裁切`);

    // 赴约：角色档案浮层在视口内，背景与输入区仍完整
    await page.goto(server.origin + '/chat/date/date.html?id=A&from=chat', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(500);
    await page.locator('#sceneInfoBtn, #profileBtn').first().tap().catch(() => {});
    if (!(await page.locator('#dateProfileSheet').count())) {
      await page.evaluate(() => { try { window.openDateProfile && window.openDateProfile(); } catch (_) {} });
    }
    await page.waitForTimeout(350);
    const date = await page.evaluate(() => {
      const sheet = document.getElementById('dateProfileSheet'); const r = sheet ? sheet.getBoundingClientRect() : null;
      const form = document.getElementById('dateForm')?.getBoundingClientRect();
      return { docW: document.documentElement.scrollWidth, vw: innerWidth, vh: innerHeight, sheet: r && { top: r.top, bottom: r.bottom, left: r.left, right: r.right }, form: form && { top: form.top, bottom: form.bottom } };
    });
    assert.equal(date.docW, date.vw, `${width} 赴约横向溢出`);
    assert.ok(date.form && date.form.top >= 0 && date.form.bottom <= date.vh + 1, `${width} 赴约输入区越界`);
    if (date.sheet) assert.ok(date.sheet.left >= -1 && date.sheet.right <= date.vw + 1 && date.sheet.top >= -1 && date.sheet.bottom <= date.vh + 1, `${width} 赴约档案浮层被裁切`);

    // R3 设置：居中重命名半透明浮层在视口内（390/411/600）
    await page.goto(server.origin + '/settings/settings.html', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(600);
    await page.locator('.lp-item[data-idx="1"]').tap();
    await page.waitForTimeout(900);
    const host = page.locator('[data-v9-page="02"]');
    await host.locator('#providerTrigger').tap();
    await page.waitForTimeout(650);
    const opt = host.locator('.holo-option.active'); const ob = await opt.boundingBox();
    await page.mouse.move(ob.x + ob.width / 2, ob.y + ob.height / 2); await page.mouse.down(); await page.waitForTimeout(650); await page.mouse.up();
    await page.waitForTimeout(220);
    await host.locator('#profileRenameAction').tap();
    await page.waitForTimeout(300);
    const glass = await host.evaluate(el => {
      const g = el.shadowRoot.getElementById('profileRenameGlass');
      const panel = g.querySelector('.glass-panel').getBoundingClientRect();
      return { docW: document.documentElement.scrollWidth, vw: innerWidth, vh: innerHeight, vis: getComputedStyle(g).visibility, panel: { top: panel.top, bottom: panel.bottom, left: panel.left, right: panel.right } };
    });
    assert.equal(glass.vis, 'visible', `${width} R3 重命名浮层未显示`);
    assert.equal(glass.docW, glass.vw, `${width} R3 浮层横向溢出`);
    assert.ok(glass.panel.left >= 0 && glass.panel.right <= glass.vw + 1 && glass.panel.top >= 0 && glass.panel.bottom <= glass.vh + 1, `${width} R3 浮层被裁切`);
    assert.deepEqual(errors, []);
    console.log('PASS R5 mobile interactions', width + 'x' + height);
    await context.close();
  }
  // PWA manifest 为独立窗口模式（真机安装验收仍由用户完成）
  const res = await fetch(server.origin + '/manifest.json');
  assert.equal(res.ok, true);
  const manifest = await res.json();
  assert.equal(manifest.display, 'standalone');
} finally {
  await browser?.close();
  await server.close();
}
