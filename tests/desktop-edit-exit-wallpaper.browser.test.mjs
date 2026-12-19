/**
 * 桌面专项回归：编辑模式点击空白退出后，不得被“空白处点击换壁纸”误触发全屏浮层。
 *
 * 背景：39a5de40 新增桌面空白点击换壁纸浮层（#r4DesktopBgOverlay，fixed inset:0 z-index:99999）。
 * 编辑模式退出用的 click 监听在捕获阶段移除 home-editing，同一次 click 冒泡到壁纸监听时
 * 已看不到 home-editing，于是退出编辑的同时弹出浮层并挡住所有挂件，导致后续长按拖拽全部失效
 * （QA gate49：clock-palette-longpress 检查 58/59 duo/photowall 长按无响应）。
 *
 * 覆盖：
 *  1. 鼠标：进入编辑 → 空白点击退出 → 不弹壁纸浮层；duo / 照片墙长按拖拽 → 移动 → 保存 → 刷新恢复。
 *  2. 触摸（CDP 真实触摸）：长按图标进编辑 → 轻点空白退出 → 不弹浮层；duo 长按拖拽并持久化。
 *  3. 非编辑态：空白点击仍能打开壁纸浮层，取消后关闭且不进入编辑。
 *
 * 仅使用本地静态源码与合成数据，不访问任何线上接口/账号数据。
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const root = process.cwd();
const LAYOUT_KEY = 'ds_layout_v14';
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf'
};

function startServer() {
  const server = createServer(async (req, res) => {
    try {
      const rel = decodeURIComponent((req.url || '/').split('?')[0]);
      const normalized = (rel === '/' ? '/index.html' : rel).replaceAll('%BASE_URL%', '');
      if (normalized === '/favicon.ico') { res.writeHead(204).end(); return; }
      const filePath = path.join(root, normalized);
      if (!filePath.startsWith(root)) { res.writeHead(403).end(); return; }
      const ext = path.extname(filePath).toLowerCase();
      let data = await readFile(filePath);
      if (ext === '.html') data = Buffer.from(data.toString('utf8').replaceAll('%BASE_URL%', '/'));
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      res.end(data);
    } catch { res.writeHead(404).end('not found'); }
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const checks = [];
function check(name, ok, detail) {
  checks.push({ name, ok });
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail === undefined ? '' : ' ' + JSON.stringify(detail)));
  if (!ok) process.exitCode = 1;
}

async function openPage(browser, origin, { touch = false } = {}) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 1,
    isMobile: touch, hasTouch: touch, serviceWorkers: 'block'
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + '/index.html', { waitUntil: 'load', timeout: 45000 });
  await page.waitForFunction(() => /^\d{2}:\d{2}$/.test(document.getElementById('clgTime')?.textContent || ''),
    null, { timeout: 15000 });
  await delay(600);
  return { context, page, errors };
}

const isEditing = page => page.evaluate(() => document.body.classList.contains('home-editing'));
const overlayVisible = page => page.evaluate(() => {
  const el = document.getElementById('r4DesktopBgOverlay');
  return !!el && getComputedStyle(el).display !== 'none';
});

async function findBlankPoint(page) {
  return page.evaluate(() => {
    const w = innerWidth, h = innerHeight;
    const isBlank = (x, y) => {
      const el = document.elementFromPoint(x, y);
      if (!el) return false;
      return !el.closest('[data-drag]') && !el.closest('.dot') && !el.closest('#dockBar') &&
        !el.closest('.edit-mode-indicator') && !el.closest('.clock-palette') &&
        !el.closest('#homeActionMenu') && !el.closest('#r4DesktopBgOverlay') && !!el.closest('#homeScreen');
    };
    for (let y = 60; y < h - 60; y += 8) for (const x of [4, w - 5]) if (isBlank(x, y)) return { x, y };
    return null;
  });
}

async function rectOf(page, dragId) {
  return page.evaluate(id => {
    const el = document.querySelector(`[data-drag="${id}"]`);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height, index: Array.from(el.parentNode.children).indexOf(el) };
  }, dragId);
}
const moved = (a, b) => !!a && !!b && (Math.abs(a.x - b.x) > 5 || Math.abs(a.y - b.y) > 5 || a.index !== b.index);

async function centerOf(page, dragId) {
  const r = await rectOf(page, dragId);
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

async function pickVisibleTile(page) {
  return page.evaluate(() => {
    const el = Array.from(document.querySelectorAll('[data-drag^="app_"]')).find(item => {
      const r = item.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight;
    });
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, id: el.getAttribute('data-drag') };
  });
}

// 选择与时钟门禁一致的同页可见落点：占位符下方的其它可见 [data-drag] 元素。
async function pickDropTarget(page) {
  return page.evaluate(() => {
    const slot = document.querySelector('.desktop-grid > .drag-placeholder');
    const screen = document.getElementById('homeScreen')?.getBoundingClientRect();
    if (!slot || !screen) return null;
    const bounds = slot.getBoundingClientRect();
    const items = [...slot.parentElement.children].filter(el =>
      el.matches('[data-drag]') && !el.classList.contains('is-dragging-source'));
    for (const item of items.reverse()) {
      const rect = item.getBoundingClientRect();
      const x = rect.left + rect.width * .75, y = rect.top + rect.height * .5;
      if (rect.width > 0 && rect.height > 0 && x > screen.left + 45 && x < screen.right - 45 &&
          y > screen.top && y < screen.bottom && y > bounds.bottom + 2) return { x, y };
    }
    return null;
  });
}

async function waitDragSettled(page) {
  await page.waitForFunction(() => !document.querySelector('.drag-avatar'), null, { timeout: 4000 });
  await delay(450);
}

async function mouseLongPress(page, x, y, holdMs) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await delay(holdMs);
}

async function mouseDragWidget(page, dragId) {
  const before = await rectOf(page, dragId);
  const c = await centerOf(page, dragId);
  await mouseLongPress(page, c.x, c.y, 340);
  await page.waitForSelector('.drag-avatar', { timeout: 3000 });
  const target = await pickDropTarget(page);
  assert.ok(target, 'no visible drop target for ' + dragId);
  await page.mouse.move(target.x, target.y, { steps: 8 });
  await page.waitForFunction(() => {
    const slot = document.querySelector('.desktop-grid > .drag-placeholder');
    return !!slot && slot.previousElementSibling !== null;
  }, null, { timeout: 3000 });
  await page.mouse.up();
  await waitDragSettled(page);
  const after = await rectOf(page, dragId);
  const layout = await page.evaluate(k => JSON.parse(localStorage.getItem(k) || 'null'), LAYOUT_KEY);
  return { before, after, layout, target };
}

async function runMouseFlow(browser, origin) {
  const { context, page, errors } = await openPage(browser, origin);
  // 1. 长按图标进入编辑
  const tile = await pickVisibleTile(page);
  await mouseLongPress(page, tile.x, tile.y, 340);
  await page.mouse.up();
  await delay(450);
  check('mouse: long-press tile enters edit', await isEditing(page));

  // 2. 空白点击退出编辑，不能弹出壁纸浮层
  const blank = await findBlankPoint(page);
  assert.ok(blank, 'no blank desktop point');
  await page.mouse.click(blank.x, blank.y);
  await delay(400);
  check('mouse: blank click exits edit', !(await isEditing(page)));
  check('mouse: exit-edit click does not open wallpaper overlay', !(await overlayVisible(page)));

  // 3. duo 长按拖拽 → 移动 → 保存
  const duo = await mouseDragWidget(page, 'duo');
  check('mouse: duo long-press drag enters drag & moves', moved(duo.before, duo.after),
    { before: duo.before, after: duo.after });
  check('mouse: duo position saved in layout', JSON.stringify(duo.layout?.pages || []).includes('"duo"'));
  await page.mouse.click(blank.x, blank.y);
  await delay(400);
  check('mouse: exit edit after duo drag, no overlay', !(await isEditing(page)) && !(await overlayVisible(page)));

  // 4. 刷新后 duo 位置保持
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => /^\d{2}:\d{2}$/.test(document.getElementById('clgTime')?.textContent || ''), null, { timeout: 15000 });
  await delay(500);
  const duoReload = await rectOf(page, 'duo');
  check('mouse: duo position persists after reload', moved(duo.before, duoReload),
    { before: duo.before, reload: duoReload });

  // 5. 照片墙长按拖拽 → 保存 → 刷新恢复
  const photo = await mouseDragWidget(page, 'photowall');
  check('mouse: photowall long-press drag moves', moved(photo.before, photo.after),
    { before: photo.before, after: photo.after });
  const blank2 = await findBlankPoint(page);
  await page.mouse.click(blank2.x, blank2.y);
  await delay(400);
  check('mouse: exit edit after photowall drag, no overlay', !(await isEditing(page)) && !(await overlayVisible(page)));
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => /^\d{2}:\d{2}$/.test(document.getElementById('clgTime')?.textContent || ''), null, { timeout: 15000 });
  await delay(500);
  const photoReload = await rectOf(page, 'photowall');
  check('mouse: photowall position persists after reload', moved(photo.before, photoReload),
    { before: photo.before, reload: photoReload });

  // 6. 非编辑态空白点击仍能打开壁纸浮层，取消关闭且不进入编辑
  const blank3 = await findBlankPoint(page);
  await page.mouse.click(blank3.x, blank3.y);
  await delay(300);
  check('mouse: blank click outside edit opens wallpaper overlay', await overlayVisible(page));
  await page.locator('#r4DesktopBgOverlay button', { hasText: '取消' }).click();
  await delay(300);
  check('mouse: wallpaper cancel closes overlay without editing',
    !(await overlayVisible(page)) && !(await isEditing(page)));
  check('mouse: no page errors', errors.length === 0, errors);
  await context.close();
}

async function touchTap(cdp, x, y, holdMs = 60) {
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart', touchPoints: [{ x, y, radiusX: 1, radiusY: 1, force: 1, id: 1 }]
  });
  await delay(holdMs);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await delay(450);
}

async function runTouchFlow(browser, origin) {
  const { context, page, errors } = await openPage(browser, origin, { touch: true });
  const cdp = await context.newCDPSession(page);

  // 1. 触摸长按图标进入编辑
  const tile = await pickVisibleTile(page);
  await touchTap(cdp, tile.x, tile.y, 380);
  check('touch: long-press tile enters edit', await isEditing(page));

  // 2. 轻点空白退出编辑，不弹浮层
  await page.waitForFunction(() => !document.querySelector('.drag-avatar'), null, { timeout: 3000 });
  const blank = await findBlankPoint(page);
  await touchTap(cdp, blank.x, blank.y, 40);
  check('touch: blank tap exits edit', !(await isEditing(page)));
  check('touch: exit-edit tap does not open wallpaper overlay', !(await overlayVisible(page)));

  // 3. duo 触摸长按 → 拖动 → 释放 → 持久化
  const before = await rectOf(page, 'duo');
  const c = await centerOf(page, 'duo');
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart', touchPoints: [{ x: c.x, y: c.y, radiusX: 1, radiusY: 1, force: 1, id: 1 }]
  });
  await delay(380);
  await page.waitForSelector('.drag-avatar', { timeout: 3000 });
  const target = await pickDropTarget(page);
  assert.ok(target, 'no touch drop target for duo');
  for (let i = 1; i <= 8; i++) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: c.x + (target.x - c.x) * i / 8, y: c.y + (target.y - c.y) * i / 8, radiusX: 1, radiusY: 1, force: 1, id: 1 }]
    });
    await delay(20);
  }
  await delay(120);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await waitDragSettled(page);
  const after = await rectOf(page, 'duo');
  check('touch: duo long-press drag moves', moved(before, after), { before, after });

  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => /^\d{2}:\d{2}$/.test(document.getElementById('clgTime')?.textContent || ''), null, { timeout: 15000 });
  await delay(500);
  const reload = await rectOf(page, 'duo');
  check('touch: duo position persists after reload', moved(before, reload), { before, reload });

  // 4. 非编辑态触摸轻点空白仍可打开壁纸浮层
  const blank2 = await findBlankPoint(page);
  await touchTap(cdp, blank2.x, blank2.y, 40);
  check('touch: blank tap outside edit opens wallpaper overlay', await overlayVisible(page));
  await page.locator('#r4DesktopBgOverlay button', { hasText: '取消' }).tap();
  await delay(300);
  check('touch: wallpaper cancel closes overlay', !(await overlayVisible(page)));
  check('touch: no page errors', errors.length === 0, errors);
  await context.close();
}

let server;
let browser;
try {
  server = await startServer();
  const origin = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
    args: ['--no-sandbox']
  });
  await runMouseFlow(browser, origin);
  await runTouchFlow(browser, origin);
  const failed = checks.filter(c => !c.ok);
  console.log(`DESKTOP_EDIT_EXIT_WALLPAPER_RESULT pass=${checks.length - failed.length} fail=${failed.length} total=${checks.length}`);
  assert.equal(failed.length, 0, failed.map(c => c.name).join('; '));
} finally {
  await browser?.close();
  await new Promise(resolve => server ? server.close(resolve) : resolve());
}