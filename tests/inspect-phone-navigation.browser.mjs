/**
 * APP-INSPECT-004: 查手机真实浏览器验收
 * 覆盖：进入详情后返回列表的滚动位置恢复、按钮真实响应、误触不跳错板块、
 * 375/390/430 窄屏贴边与无横向溢出、刷新后剧情数据仍持久化。
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const port = Number(process.env.INSPECT_QA_PORT || 4182);
const origin = 'http://127.0.0.1:' + port;
const url = origin + '/inspect-phone/phone.html?id=role-1';
const vite = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url));
const server = spawn(process.execPath,
  [vite, 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
  { stdio: 'ignore' });
let browser;
const KEY = 'inspect_story_v1_role-1';

async function unlock(page) {
  await page.locator('#lock').click();
  await page.locator('#appLayer.open').waitFor();
  const grant = page.locator('[data-action="grant"]');
  if (await grant.count()) await grant.click();
  const start = page.locator('[data-action="start"]');
  if (await start.count()) await start.click();
}

try {
  let ready = false;
  for (let i = 0; i < 60; i++) {
    if (server.exitCode !== null) throw new Error('Vite preview exited');
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(500) });
      if (response.status === 200) { ready = true; break; }
    } catch {}
    await new Promise(r => setTimeout(r, 250));
  }
  if (!ready) throw new Error('Vite preview not ready on ' + port);

  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 375, height: 667 } });
  await context.addInitScript(() => {
    localStorage.setItem('ai_custom_characters', JSON.stringify([
      { id: 'role-1', name: '小叶', description: '大学生，花钱谨慎', affection: 60 }
    ]));
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', e => pageErrors.push(String(e)));

  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.locator('#lock').waitFor();
  await unlock(page);

  // 首次进入先生成剧情，再把联系人扩充到可滚动长度（仅测试数据，不改产品存储格式）。
  await page.evaluate(key => {
    const data = JSON.parse(localStorage.getItem(key));
    const seed = data.sections.chat.contacts;
    const many = [];
    for (let i = 0; i < 18; i++) {
      const base = seed[i % seed.length];
      many.push(Object.assign({}, base, {
        id: 'test-contact-' + i,
        name: base.name + ' ' + i,
        unread: 0
      }));
    }
    data.sections.chat.contacts = many;
    data.selected = ['chat'];
    localStorage.setItem(key, JSON.stringify(data));
  }, KEY);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#lock').waitFor();
  await unlock(page);

  // 进入聊天列表并滚到中部，记录真实点击前的滚动位置。
  await page.locator('[data-app="chat"]').click();
  await page.locator('[data-detail="chat"]').first().waitFor();
  const listTop = await page.evaluate(() => {
    const body = document.getElementById('appBody');
    body.scrollTop = 300;
    return body.scrollTop;
  });
  assert.ok(listTop > 0, '测试前列表必须处于滚动状态');
  await page.evaluate(() => document.querySelectorAll('[data-detail="chat"]')[8].click());
  await page.locator('.bubbles').waitFor();

  await page.locator('#appBack').click();
  await page.locator('[data-detail="chat"]').first().waitFor();
  const restored = await page.evaluate(() => document.getElementById('appBody').scrollTop);
  assert.ok(Math.abs(restored - listTop) <= 2,
    '从详情返回列表必须恢复原滚动位置：期望 ' + listTop + '，实际 ' + restored);

  // 按钮真实响应：未配置 API 时刷新应给出明确提示，而不是无反应。
  await page.locator('[data-action="refresh"]').click();
  await page.waitForFunction(() => {
    const alert = document.querySelector('.inspect-alert');
    return alert && alert.textContent.includes('还没有配置聊天 API');
  });

  // 误触：当前仅选择 chat，点击未选择的音乐图标必须进入板块选择，不得直接展示音乐内容。
  await page.locator('#appBack').click();
  await page.locator('[data-app="music"]').click();
  await page.locator('[data-choose="music"]').waitFor();
  assert.equal(await page.locator('.inspect-summary, [data-action="refresh"]').count() > 0, false,
    '未获分享许可的板块不得直接展示内容');

  // 窄屏贴边与数据持久化。
  const widths = [375, 390, 430];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 780 });
    const layout = await page.evaluate(() => {
      const device = document.querySelector('.device').getBoundingClientRect();
      return {
        overflow: document.documentElement.scrollWidth > innerWidth + 1,
        left: device.left,
        right: innerWidth - device.right
      };
    });
    assert.equal(layout.overflow, false, width + 'px 视口不得横向溢出');
    if (width <= 480) {
      assert.ok(layout.left <= 1 && layout.right <= 1,
        width + 'px 视口手机壳必须贴边，实际 left=' + layout.left + ' right=' + layout.right);
    }
  }
  const persisted = await page.evaluate(key => {
    const data = JSON.parse(localStorage.getItem(key));
    return { contacts: data.sections.chat.contacts.length, selected: data.selected };
  }, KEY);
  assert.equal(persisted.contacts, 18, '刷新后剧情联系人数量应保持');
  assert.deepEqual(persisted.selected, ['chat'], '刷新后已选板块应保持');
  assert.deepEqual(pageErrors, [], '页面不得有未捕获异常');

  console.log('INSPECT_PHONE_NAV_BROWSER_OK');
} finally {
  if (browser) await browser.close().catch(() => {});
  server.kill('SIGTERM');
}
