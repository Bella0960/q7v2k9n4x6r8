/* 全项目默认头像纯灰 + 旧内置动物头像迁移 + 自定义头像保留
 * 真实浏览器验收：桌面 / 资料 / 编辑资料 / 聊天列表 / 聊天详情 / 联系人 /
 * 角色档案 / 咖啡馆 / 游戏 / 论坛 / 直播。
 * 运行：npm run build && node tests/default-avatar-gray.browser.mjs
 * 可用 EDGE_TEST=1 改用本机 Edge。
 */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const server = await startPwaBuiltServer();
const browser = await chromium.launch(process.env.EDGE_TEST ? { channel: 'msedge' } : {});
const GRAY = 'rgb(222, 222, 222)';
let passed = 0;
function pass(name) { passed += 1; console.log('PASS ' + name); }

try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await ctx.route('**/*', route => route.request().url().startsWith(server.origin + '/') ? route.continue() : route.abort());
  await ctx.route('**/api/accounts/me',route=>route.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}}));
  await ctx.route(server.origin+'/chat/**/*.html*',async route=>{const response=await route.fetch();await route.fulfill({response,body:(await response.text()).replace(/<head[^>]*>/i,h=>h+'<meta name="mao-account-id" content="MAO-FOUNDER000001"><meta name="mao-account-role" content="super_admin"><script src="/shared/js/mao-account-scope.js"></script>')});});


  const retiredBunny = 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="200" height="200">' +
    '<ellipse cx="68.75" cy="50" rx="15.625" ry="43.75" fill="#e8e8ea"/>' +
    '<ellipse cx="131.25" cy="50" rx="15.625" ry="43.75" fill="#e8e8ea"/>' +
    '<ellipse cx="100" cy="118.75" rx="62.5" ry="56.25" fill="#f5f5f6"/></svg>');
  const customAvatar = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lF1KAAAAAElFTkSuQmCC';

  await page.goto(server.origin + '/index.html');
  await page.evaluate(({ retiredBunny, customAvatar }) => {
    localStorage.clear();
    localStorage.myProfile = JSON.stringify({ nickname: '验收用户', avatar: retiredBunny, bio: '保留的签名' });
    localStorage.ai_custom_characters = JSON.stringify([
      { id: 'gray-role', name: '灰头像角色', persona: 'alpha', avatar: retiredBunny },
      { id: 'custom-role', name: '自定义角色', persona: 'beta', avatar: customAvatar }
    ]);
    localStorage.phone_groups = JSON.stringify([
      { id: 'gray-group', name: '灰头像群', avatar: retiredBunny, members: ['gray-role'] },
      { id: 'custom-group', name: '自定义群', avatar: customAvatar, members: ['custom-role'] }
    ]);
    for (const id of ['gray-role', 'custom-role']) {
      localStorage['chat_history_' + id] = JSON.stringify([
        { mid: id + '-in', role: 'assistant', type: 'text', text: '你好', time: Date.now() },
        { mid: id + '-out', role: 'user', type: 'text', text: '在吗', time: Date.now() + 1 }
      ]);
    }
  }, { retiredBunny, customAvatar });
  await page.reload();
  const oldDesktopAvatars = await page.evaluate(() =>
    document.querySelectorAll('img[src*="avatar-bunny"], img[src*="avatar-cat"], img[src*="mao-bunny"]').length);
  assert.equal(oldDesktopAvatars, 0);
  pass('desktop-uses-updated-build-without-retired-avatar-assets');

  await page.goto(server.origin + '/profile/edit-profile.html');
  await page.waitForSelector('#recordAvatarReset');
  await page.waitForFunction(() => window.PhoneStorage && typeof PhoneStorage.getMyProfile === 'function');
  const migrated = await page.evaluate(() => ({
    profile: JSON.parse(localStorage.myProfile),
    roles: JSON.parse(localStorage.ai_custom_characters),
    groups: JSON.parse(localStorage.phone_groups),
    presets: PhoneStorage.getDefaultAvatarPresets().length
  }));
  assert.equal(migrated.profile.avatar, '');
  assert.equal(migrated.profile.bio, '保留的签名');
  assert.equal(migrated.roles[0].avatar, '');
  assert.equal(migrated.roles[1].avatar, customAvatar);
  assert.equal(migrated.groups[0].avatar, '');
  assert.equal(migrated.groups[1].avatar, customAvatar);
  assert.equal(migrated.presets, 0);
  pass('migration-clears-retired-animal-avatars-and-keeps-custom-data');

  await page.waitForFunction(() => document.querySelector('#recordAvatarReset')?.getAttribute('aria-pressed')==='true');
  const editState = await page.evaluate(() => {
    const presets=Array.from(document.querySelectorAll('[data-avatar-src="gray"]'));
    const box=document.querySelector('#recordPortrait'),style=getComputedStyle(box);
    return {count:presets.length,srcs:presets.map(p=>p.getAttribute('data-avatar-src')),boxBg:style.backgroundColor,
      boxImage:style.backgroundImage,boxText:box.textContent.trim(),boxMedia:box.querySelectorAll('img,svg').length,
      retiredRefs:document.querySelectorAll('[data-avatar-src*="avatar-"],[src*="avatar-bunny"],[src*="avatar-cat"]').length};
  });
  assert.equal(editState.count,1);assert.deepEqual(editState.srcs,['gray']);assert.equal(editState.boxBg,GRAY);assert.equal(editState.boxImage,'none');assert.equal(editState.boxText,'');assert.equal(editState.boxMedia,0);
  assert.equal(editState.retiredRefs, 0);
  pass('edit-profile-default-preview-and-preset-are-plain-gray');

  await page.goto(server.origin + '/chat/v21/home.html');
  await page.waitForSelector('.archive-swipe[data-conversation="gray-role"] .portrait .photo');
  const chatList = await page.evaluate(() => {
    const read = id => {
      const row = document.querySelector('.archive-swipe[data-conversation="' + id + '"]');
      if (!row) return null;
      const el = row.querySelector('.portrait .photo');
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return { bg: style.backgroundColor, bgImage: style.backgroundImage, text: el.textContent.trim(),
        visible: rect.width > 0 && rect.height > 0,
        rowHtmlHasRetired: /avatar-(?:bunny|cat|cat-dark)\.svg|ellipse[^>]*68\.75/i.test(row.innerHTML) };
    };
    return { gray: read('gray-role'), custom: read('custom-role'), grayGroup: read('gray-group'), customGroup: read('custom-group') };
  });
  assert.ok(chatList.gray, 'gray role conversation should render');
  assert.equal(chatList.gray.bg, GRAY);
  assert.equal(chatList.gray.bgImage, 'none');
  assert.equal(chatList.gray.text, '');
  assert.equal(chatList.gray.visible, true);
  assert.equal(chatList.gray.rowHtmlHasRetired, false);
  assert.match(chatList.custom.bgImage, /^url\("data:image\/png;base64,/);
  assert.equal(chatList.custom.text, '');
  assert.equal(chatList.custom.visible, true);
  assert.equal(chatList.grayGroup.bg, GRAY);
  assert.equal(chatList.grayGroup.bgImage, 'none');
  assert.equal(chatList.grayGroup.text, '');
  assert.equal(chatList.grayGroup.visible, true);
  assert.match(chatList.customGroup.bgImage, /^url\("data:image\/png;base64,/);
  assert.equal(chatList.customGroup.visible, true);
  pass('v21-home-default-gray-and-custom-avatar-kept');

  await page.goto(server.origin + '/chat/v21/r21.html?chat=gray-role');
  await page.waitForSelector('.page.active .chat-head');
  const v21ChatActive = await page.evaluate(() => {
    const pageEl = document.querySelector('.page.active');
    const html = pageEl.innerHTML;
    return {
      hasRetiredAsset: /avatar-(?:bunny|cat|cat-dark)\.svg|ellipse[^>]*68\.75|M44 68 L32 20 L76 44 Z/i.test(html),
      hasSvgData: /data:image\/svg\+xml/i.test(html),
      headerText: pageEl.querySelector('.chat-head')?.textContent.replace(/\s+/g, ' ').trim() || ''
    };
  });
  assert.equal(v21ChatActive.hasRetiredAsset, false);
  assert.equal(v21ChatActive.hasSvgData, false);
  assert.match(v21ChatActive.headerText, /灰头像角色/);
  pass('v21-chat-active-page-has-no-retired-animal-avatar');

  await page.goto(server.origin + '/chat/v21/r21.html?page=me');
  await page.waitForSelector('.page.active .me-portrait .sheet-photo');
  const v21Me = await page.evaluate(() => {
    const el = document.querySelector('.page.active .me-portrait .sheet-photo');
    const style = getComputedStyle(el);
    return { bg: style.backgroundColor, bgImage: style.backgroundImage, text: el.textContent.trim(),
      hasSvg: !!el.querySelector('svg'), hasImg: !!el.querySelector('img') };
  });
  assert.equal(v21Me.bg, GRAY);
  assert.equal(v21Me.bgImage, 'none');
  assert.equal(v21Me.text, '');
  assert.equal(v21Me.hasSvg, false);
  assert.equal(v21Me.hasImg, false);
  pass('v21-me-default-avatar-is-plain-gray');

  await page.goto(server.origin + '/chat/v21/r21.html?page=contacts');
  await page.waitForSelector('.contact[data-v21-contact="gray-role"] .photo');
  const contacts = await page.evaluate(() => {
    const read = id => {
      const row = document.querySelector('.contact[data-v21-contact="' + id + '"] .photo');
      if (!row) return null;
      const style = getComputedStyle(row);
      const rect = row.getBoundingClientRect();
      return { bg: style.backgroundColor, bgImage: style.backgroundImage, text: row.textContent.trim(),
        visible: rect.width > 0 && rect.height > 0,
        fallback: row.getAttribute('data-v21-fallback') };
    };
    return { gray: read('gray-role'), custom: read('custom-role') };
  });
  assert.equal(contacts.gray.bg, GRAY);
  assert.equal(contacts.gray.bgImage, 'none');
  assert.equal(contacts.gray.text, '');
  assert.equal(contacts.gray.visible, true);
  assert.equal(contacts.gray.fallback, '');
  assert.match(contacts.custom.bgImage, /^url\("data:image\/png;base64,/);
  assert.equal(contacts.custom.text, '');
  assert.equal(contacts.custom.visible, true);
  pass('v21-contacts-default-gray-and-custom-avatar-kept');

  await page.goto(server.origin + '/cafe/cafe.html');
  await page.waitForSelector('#partnerAvatar');
  const cafeState = await page.evaluate(() => {
    const el = document.querySelector('#partnerAvatar');
    const style = getComputedStyle(el);
    return { bg: style.backgroundColor, text: el.textContent.trim(), imgs: el.querySelectorAll('img').length };
  });
  assert.equal(cafeState.bg, GRAY);
  assert.equal(cafeState.text, '');
  pass('cafe-default-partner-avatar-is-plain-gray');

  await page.goto(server.origin + '/games/games.html');
  await page.waitForSelector('.partner-feature-portrait .role-avatar');
  const gamesState = await page.evaluate(() => {
    const el = document.querySelector('.partner-feature-portrait .role-avatar');
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return { bg: style.backgroundColor, text: el.textContent.trim(), imgs: el.querySelectorAll('img').length,
      visible: rect.width > 0 && rect.height > 0 };
  });
  assert.equal(gamesState.bg, GRAY);
  assert.equal(gamesState.text, '');
  assert.equal(gamesState.imgs, 0);
  assert.equal(gamesState.visible, true);
  pass('games-default-partner-avatar-is-plain-gray');

  await page.goto(server.origin + '/companion/live.html');
  await page.waitForSelector('#hostPortrait');
  const liveState = await page.evaluate(() => {
    const el = document.querySelector('#hostPortrait');
    const style = getComputedStyle(el);
    return { bg: style.backgroundColor, text: el.textContent.trim(), imgs: el.querySelectorAll('img').length };
  });
  assert.equal(liveState.bg, GRAY);
  assert.equal(liveState.text, '');
  pass('companion-live-default-host-avatar-is-plain-gray');

  await page.evaluate(()=>localStorage.setItem('forum_posts',JSON.stringify([{id:'fixture-gray-forum-post',name:'合成用户',body:'测试论坛灰头像',topic:'今日话题',themeId:'reality',owner:'me',comments:[],avatar:'',featured:true,created:Date.now()},{id:'fixture-gray-forum-feed',name:'合成访客',body:'测试列表灰头像',topic:'今日话题',themeId:'reality',owner:'community',comments:[],avatar:'',created:Date.now()-1}])));
  await page.goto(server.origin + '/forum/forum.html');
  await page.waitForSelector('.post-avatar');
  const forumState = await page.evaluate(() => {
    const bad = [];
    document.querySelectorAll('.post-avatar,.feature-byline .avatar').forEach(el => {
      const hasImg = !!el.querySelector('img');
      if (!hasImg) {
        if (el.textContent.trim() !== '' || getComputedStyle(el).backgroundColor !== 'rgb(222, 222, 222)') bad.push(el.outerHTML.slice(0, 160));
      }
    });
    return { count: document.querySelectorAll('.post-avatar,.feature-byline .avatar').length, bad,
      oldRefs: document.querySelectorAll('[src*="avatar-bunny"], [src*="avatar-cat"]').length };
  });
  assert.equal(forumState.count,2);
  assert.deepEqual(forumState.bad, []);
  assert.equal(forumState.oldRefs, 0);
  pass('forum-default-avatars-are-plain-gray');

  assert.deepEqual(errors, []);
  console.log('DEFAULT_AVATAR_GRAY_PASS ' + passed);
} finally {
  await browser.close();
  await server.close();
}