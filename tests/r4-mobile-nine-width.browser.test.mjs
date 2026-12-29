// 第四轮九档移动端/平板几何回归：
// 360×780, 375×812, 390×844, 393×852, 411×818, 412×915, 430×932, 600×960, 768×1024。
// 覆盖聊天页输入聚焦、情侣空间满屏、日记满屏、赴约输入区与侧栏、创建群聊浮层与桌面容器边界。
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

// The geometry checks below still run on all nine viewports. Sample only
// once the page's own initialization, fonts and two frame layouts agree.
// Do not wait for the expected dimensions: an incorrect layout must fail.
async function waitForLayout(page, selector, budget) {
  const sample = await page.evaluateHandle(() => ({}));
  try {
    await page.waitForFunction(({selector, sample}) => {
      const root = document.querySelector(selector);
      if (!root || document.fonts.status !== 'loaded' ||
          document.readyState !== 'complete') return false;
      if (location.pathname === '/index.html' && !window.__maoSafeAreaReady) return false;
      if (location.pathname === '/couple/couple.html' && !window.__maoCoupleAdapterReady) return false;
      if (location.pathname === '/chat/v21/home.html' && typeof window.v21OpenGroupCreator !== 'function') return false;
      const rect = root.getBoundingClientRect();
      const doc = document.documentElement;
      const current = [rect.x, rect.y, rect.width, rect.height,
        doc.scrollWidth, doc.scrollHeight, innerWidth, innerHeight];
      const last = sample.layout;
      sample.layout = current;
      return !!last && current.every((v, i) => v === last[i]);
    }, {selector, sample}, {timeout: budget});
  } finally {
    await sample.dispose();
  }
}

const WIDTHS = [[360, 780], [375, 812], [390, 844], [393, 852], [411, 818], [412, 915], [430, 932], [600, 960], [768, 1024]];
const server = await startPwaBuiltServer({ root: 'dist' });
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
  for (const [width, height] of WIDTHS) {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: width < 480, hasTouch: true, serviceWorkers: 'block' });
    await context.route('**/api/accounts/me', route => route.fulfill({ json: { ok: true, account: { id: 'MAO-FOUNDER000001', role: 'super_admin', status: 'active' } } }));
    await context.addInitScript(() => {
      localStorage.setItem('myProfile', JSON.stringify({ nickname: '九档测试', avatar: '' }));
      localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'A', name: '角色甲', persona: 'p', createdAt: 1 }, { id: 'B', name: '角色乙', persona: 'p', createdAt: 1 }]));
      localStorage.setItem('phone_current_contact', 'A');
      localStorage.setItem('phone_groups', JSON.stringify([{ id: 'G', name: '测试群', groupName: '测试群', type: 'group', owner: 'me', members: [{ id: 'A', name: '角色甲' }, { id: 'B', name: '角色乙' }], settings: {} }]));
      localStorage.setItem('chat_history_A', JSON.stringify([{ mid: 'w1', role: 'user', from: 'me', type: 'text', text: '早上好', time: Date.now() - 2000 }, { mid: 'w2', role: 'assistant', type: 'text', text: '今天也慢慢来。', time: Date.now() - 1000 }]));
    });
    const page = await context.newPage();
    const waitForEntry = () => page.waitForFunction(() => !document.documentElement.classList.contains('nf-enter'), null, { timeout: 5000 });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e.message).slice(0, 160)));

    // 1. 桌面：容器满屏、无横向溢出
    await page.goto(server.origin + '/index.html', { waitUntil: 'domcontentloaded' });
    await waitForEntry();
    await waitForLayout(page, '.phone', 400);
    let m = await page.evaluate(() => {
      const ph = document.querySelector('.phone');
      const r = ph ? ph.getBoundingClientRect() : null;
      return { vw: innerWidth, vh: innerHeight, docW: document.documentElement.scrollWidth, phone: r && { x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom } };
    });
    assert.equal(m.docW, m.vw, `${width} 桌面横向溢出`);
    assert.ok(m.phone && Math.abs(m.phone.x) < 1 && Math.abs(m.phone.w - m.vw) < 1, `${width} 桌面左右掉边`);
    assert.ok(m.phone.y <= 1 && m.phone.bottom >= m.vh - 1, `${width} 桌面上下掉边`);

    // 2. 情侣空间：左右与上下均满屏（含 768 平板）
    await page.goto(server.origin + '/couple/couple.html', { waitUntil: 'domcontentloaded' });
    await waitForEntry();
    await waitForLayout(page, '.phone', 500);
    m = await page.evaluate(() => {
      const ph = document.querySelector('.phone'); const r = ph.getBoundingClientRect();
      return { vw: innerWidth, vh: innerHeight, docW: document.documentElement.scrollWidth, x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom };
    });
    assert.equal(m.docW, m.vw, `${width} 情侣空间横向溢出`);
    assert.ok(Math.abs(m.x) < 1 && Math.abs(m.w - m.vw) < 1, `${width} 情侣空间左右掉边`);
    assert.ok(m.y <= 1 && m.bottom >= m.vh - 1, `${width} 情侣空间上下掉边`);

    // 2.5 日记：整页无上下多余滚动区域，主体满宽
    await page.goto(server.origin + '/diary/diary.html', { waitUntil: 'domcontentloaded' });
    await waitForEntry();
    await waitForLayout(page, 'main', 500);
    m = await page.evaluate(() => {
      const main = document.querySelector('main'); const r = main ? main.getBoundingClientRect() : null;
      return { vw: innerWidth, vh: innerHeight, docW: document.documentElement.scrollWidth, docH: document.documentElement.scrollHeight, main: r && { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width } };
    });
    assert.equal(m.docW, m.vw, `${width} 日记横向溢出`);
    assert.ok(m.docH <= m.vh + 1, `${width} 日记上下多余区域`);
    assert.ok(m.main && Math.abs(m.main.left) < 1 && Math.abs(m.main.width - m.vw) < 1 && m.main.top >= 0 && m.main.bottom <= m.vh + 1, `${width} 日记主体越界`);

    // 3. R21 单聊：输入聚焦后不横向偏移，页面宽度满屏
    await page.goto(server.origin + '/chat/v21/r21.html?chat=A&name=%E8%A7%92%E8%89%B2%E7%94%B2&type=role', { waitUntil: 'domcontentloaded' });
    await page.locator('#p-chat.active').waitFor({ timeout: 10000 });
    await waitForEntry();
    await page.locator('#messageInput').click();
    await page.locator('#messageInput').fill('聚焦检查');
    m = await page.evaluate(() => {
      const ph = document.querySelector('.phone'); const pc = document.getElementById('p-chat'); const r = pc.getBoundingClientRect();
      return { vw: innerWidth, vh: innerHeight, docW: document.documentElement.scrollWidth, sl: ph.scrollLeft, left: r.left, right: r.right, width: r.width };
    });
    assert.equal(m.docW, m.vw, `${width} 聊天横向溢出`);
    assert.equal(m.sl, 0, `${width} 输入聚焦导致 .phone 横向偏移`);
    assert.ok(Math.abs(m.left) < 1 && Math.abs(m.right - m.vw) < 1, `${width} 聊天页左右偏移`);

    // 4. 赴约：输入区完整可见，头像与输入区不越界
    await page.goto(server.origin + '/chat/date/date.html?id=A&from=chat', { waitUntil: 'domcontentloaded' });
    await waitForEntry();
    await page.waitForTimeout(500);
    m = await page.evaluate(() => {
      const f = document.getElementById('dateForm')?.getBoundingClientRect();
      const i = document.getElementById('dateInput')?.getBoundingClientRect();
      const s = document.getElementById('dateSend')?.getBoundingClientRect();
      const p = document.getElementById('characterPortrait')?.getBoundingClientRect();
      return { vw: innerWidth, vh: innerHeight, docW: document.documentElement.scrollWidth, f: f && { top: f.top, bottom: f.bottom }, i: i && { top: i.top, bottom: i.bottom, left: i.left, right: i.right }, s: s && { top: s.top, bottom: s.bottom, left: s.left, right: s.right }, p: p && { top: p.top, bottom: p.bottom, left: p.left, right: p.right } };
    });
    assert.equal(m.docW, m.vw, `${width} 赴约横向溢出`);
    assert.ok(m.f && m.f.top >= 0 && m.f.bottom <= m.vh + 1, `${width} 赴约输入区越界`);
    assert.ok(m.i && m.s && m.i.bottom <= m.vh && m.s.bottom <= m.vh && m.s.right <= m.vw, `${width} 赴约输入控件被裁切`);
    assert.ok(m.p && m.p.left >= 0 && m.p.top >= 0 && m.p.bottom < (m.f ? m.f.top : m.vh), `${width} 赴约头像与输入区重叠`);
    // Header B 原稿：点击场景信息切换英文/中文翻译，不再直接打开抽屉；
    // 侧栏通过左缘右滑或 Alt+ArrowRight 打开（保留第四轮全部几何断言）。
    const metaBefore = await page.locator('#byMeta').textContent();
    await page.locator('#sceneMeta').click();
    await page.waitForFunction(prev => document.getElementById('byMeta')?.textContent !== prev, metaBefore, { timeout: 3000 });
    await page.keyboard.press('Alt+ArrowRight');
    await page.waitForFunction(() => {
      const d = document.getElementById('drawer');
      return d && d.parentElement.classList.contains('drawer-open') && getComputedStyle(d).transform === 'matrix(1, 0, 0, 1, 0, 0)';
    }, null, { timeout: 3000 });
    m = await page.evaluate(() => {
      const d = document.getElementById('drawer'); const r = d.getBoundingClientRect();
      return { vw: innerWidth, vh: innerHeight, open: d.parentElement.classList.contains('drawer-open'), left: r.left, right: r.right, top: r.top, bottom: r.bottom, vis: getComputedStyle(d).visibility };
    });
    assert.equal(m.open, true, `${width} 赴约侧栏未打开`);
    assert.equal(m.vis, 'visible');
    assert.ok(m.left >= 0 && m.right <= m.vw + 1 && m.top >= 0 && m.bottom <= m.vh + 1, `${width} 赴约侧栏越界`);
    await page.locator('#closeDrawer').click();
    await page.waitForTimeout(400);
    assert.equal(await page.locator('#drawer').evaluate(el => el.parentElement.classList.contains('drawer-open') || el.getAttribute('aria-hidden') !== 'true'), false, `${width} 赴约侧栏未关闭`);

    // 5. 创建群聊浮层：顶部与底部按钮不被裁切
    await page.goto(server.origin + '/chat/v21/home.html', { waitUntil: 'domcontentloaded' });
    await waitForEntry();
    await waitForLayout(page, '#phone .rootnav', 500);
    await page.evaluate(() => window.newGroup && window.newGroup());
    await page.waitForSelector('#v21GroupCreator', { timeout: 5000 });
    m = await page.evaluate(() => {
      const b = document.querySelector('#v21GroupCreator').getBoundingClientRect();
      const btn = document.querySelector('#v21GroupCreate').getBoundingClientRect();
      return { vw: innerWidth, vh: innerHeight, docW: document.documentElement.scrollWidth, b: { top: b.top, bottom: b.bottom, left: b.left, right: b.right }, btn: { top: btn.top, bottom: btn.bottom } };
    });
    assert.equal(m.docW, m.vw, `${width} 建群浮层横向溢出`);
    assert.ok(m.b.left >= 0 && m.b.right <= m.vw + 1, `${width} 建群浮层左右裁切`);
    assert.ok(m.b.top >= -1 && m.b.bottom <= m.vh + 1, `${width} 建群浮层上下裁切`);
    assert.ok(m.btn.bottom <= m.vh + 1 && m.btn.top >= 0, `${width} 建群按钮不可达`);
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log('PASS R4 mobile nine-width geometry @ ' + WIDTHS.map(w => w[0]).join('/'));
} finally {
  await browser?.close();
  await server.close();
}