import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const runtime = fs.readFileSync(path.join(root, 'shared/js/r91-chat-ui.js'), 'utf8');
const tinyPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64');

function createServer() {
  return http.createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
    const candidate = path.resolve(root, '.' + pathname);
    if (!candidate.startsWith(root)) {
      response.writeHead(403).end();
      return;
    }
    if (pathname.endsWith('.html')) {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end('<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><base href="/shared/js/"></head><body></body></html>');
      return;
    }
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      const ext = path.extname(candidate).toLowerCase();
      const type = ext === '.css' ? 'text/css' : ext === '.svg' ? 'image/svg+xml' : ext === '.js' ? 'text/javascript' : 'application/octet-stream';
      response.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
      fs.createReadStream(candidate).pipe(response);
      return;
    }
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end('<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base href="/shared/js/"></head><body></body></html>');
  });
}

async function openPage(browser, url, html) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await page.goto(url);
  await page.setContent('<!doctype html><html lang="zh-CN"><head><base href="/shared/js/"></head><body>' + html + '</body></html>');
  await page.evaluate(() => {
    window.__savedWallpaperKeys = [];
    window.MAOMAOWallpaperStore = {
      getByKey: async () => '',
      saveByKeyStrict: async (key) => { window.__savedWallpaperKeys.push(key); return true; }
    };
    window.PhoneStorage = { getCharacters: () => [{ id: 'role-a', name: '角色甲' }, { id: 'role-b', name: '角色乙' }] };
    window.confirm = () => true;
  });
  await page.addScriptTag({ content: runtime });
  await page.waitForFunction(() => !!document.querySelector('link[data-r91-chat-ui-css]')?.sheet);
  return page;
}

test('R91 mobile interactions: grey upload slots, swipe actions and persistent contact groups', async () => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const origin = 'http://127.0.0.1:' + address.port;
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await openPage(browser, origin + '/chat/chat/chat.html',
      '<div class="main-stage"><div class="cover-gradient-banner"></div><div class="cover-spacer"></div><button id="coverClickArea" class="cover-click-area"></button><div id="coverBox"></div></div>' +
      '<div class="tier4-floating-stream"><div class="floating-music-card"></div></div>' +
      '<div id="chatListContainer"><div class="chat-slim-card" data-id="role-a"><strong class="chat-name">角色甲</strong><span>最近消息</span></div></div>');
    await page.waitForSelector('.r91-home-feature-grid');
    assert.equal(await page.locator('.r91-photo-slot').count(), 2);
    assert.equal(await page.locator('.main-stage').evaluate((el) => el.classList.contains('r91-empty-cover')), true);

    await page.locator('[data-r91-file="today"]').setInputFiles({
      name: 'user-photo.png', mimeType: 'image/png', buffer: tinyPng
    });
    await page.waitForFunction(() => window.__savedWallpaperKeys.includes('r91_home_today_fragment_v1'));
    assert.equal(await page.locator('[data-r91-photo="today"] img').count(), 1);
    assert.equal(await page.locator('[data-r91-photo="today"] img').evaluate((img) => getComputedStyle(img).filter), 'none');

    const row = page.locator('.r91-chat-row');
    const box = await row.boundingBox();
    await page.mouse.move(box.x + box.width - 20, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 30, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    await page.waitForFunction(() => document.querySelector('.r91-chat-row')?.classList.contains('revealed'));
    const deleteColor = await page.locator('.r91-delete-action').evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.match(deleteColor, /rgb\(246, 232, 231\)|rgb\(246, 232, 231\)/);
    await page.locator('[data-r91-action="delete"]').click();
    await page.waitForFunction(() => !document.querySelector('.r91-chat-row'));
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('hidden_chat_dialog_ids'))), ['role-a']);
    await page.close();

    const contacts = await openPage(browser, origin + '/chat/contacts/contacts.html',
      '<div class="top-nav"></div><div id="contactStage"><div class="quick-entry-list"></div><div id="contactList">' +
      '<div class="contact-item" data-id="role-a"><div class="contact-avatar">甲</div><span>角色甲</span></div>' +
      '<div class="contact-item" data-id="role-b"><div class="contact-avatar">乙</div><span>角色乙</span></div>' +
      '</div></div>');
    await contacts.waitForSelector('.r91-contact-group-bar');
    await contacts.locator('.r91-contact-group-manage').click();
    await contacts.locator('[data-r91-primary]').click();
    await contacts.locator('#r91GroupName').fill('亲友');
    await contacts.locator('.r91-contact-group-member input[value="role-a"]').check();
    await contacts.locator('[data-r91-primary]').click();
    await contacts.waitForFunction(() => JSON.parse(localStorage.getItem('contact_groups_v1') || '[]').length === 1);
    await contacts.locator('.r91-contact-group-head button[data-r91-close]').click();
    await contacts.locator('.r91-contact-group-chip').filter({ hasText: '亲友' }).click();
    assert.equal(await contacts.locator('.contact-item[data-id="role-a"]').evaluate((el) => getComputedStyle(el).display !== 'none'), true);
    assert.equal(await contacts.locator('.contact-item[data-id="role-b"]').evaluate((el) => getComputedStyle(el).display === 'none'), true);
    await contacts.close();

    const detail = await openPage(browser, origin + '/chat/chat/chat-detail.html',
      '<button id="btn-header-video" aria-label="视频通话"></button>' +
      '<form id="chat-form" class="input-dock"><div class="input-capsule"><textarea id="chat-input"></textarea></div><button class="send-icon-btn" type="submit">发送</button></form>' +
      '<div id="plusPanelOverlay"><button class="plus-item" data-feat="img" type="button" onclick="this.dataset.clicked=\'yes\'"><span class="plus-icon-circle"><svg></svg></span><span class="plus-label">相片</span></button></div>' +
      '<div id="chat-messages"><div class="msg-row received"><div class="msg-avatar"><svg></svg></div><div class="msg-bubble">你好</div></div></div>');
    assert.equal(await detail.locator('#btn-header-video').count(), 0);
    assert.equal(await detail.locator('.r91-photo-shortcut img').getAttribute('src').then((src) => src.includes('flower-white.svg')), true);
    assert.equal(await detail.locator('.msg-avatar img').getAttribute('src').then((src) => src.includes('avatar-bunny.svg')), true);
    await detail.locator('.r91-photo-shortcut').click();
    assert.equal(await detail.locator('.plus-item[data-feat="img"]').evaluate((el) => el.dataset.clicked === 'yes'), true);
    await detail.close();

    const profile = await openPage(browser, origin + '/profile/profile.html',
      '<style>#profileAvatar{width:76px;height:76px} .profile-cover{height:180px}</style><div id="profileAvatar" onclick="window.__avatarClicked=true"><svg></svg></div>' +
      '<button id="editProfile" type="button" onclick="window.__editClicked=true">编辑资料</button>' +
      '<div class="profile-cover"></div>');
    await profile.locator('#profileAvatar').click();
    assert.equal(await profile.evaluate(() => !!window.__avatarClicked), false);
    await profile.locator('#editProfile').click();
    assert.equal(await profile.evaluate(() => !!window.__editClicked), true);
    assert.equal(await profile.locator('.profile-cover').evaluate((el) => el.classList.contains('r91-empty-cover')), true);
    await profile.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
