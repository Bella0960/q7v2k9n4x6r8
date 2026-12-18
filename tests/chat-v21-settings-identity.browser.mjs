/* 第三轮 P0：R21 对话设置「我」的身份区必须读取本人在当前会话的身份，
 * 不能显示聊天对象的角色名 / 头像 / 微信号。
 * 运行：npm run build && node tests/chat-v21-settings-identity.browser.mjs
 */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const server = await startPwaBuiltServer();
let browser;
try {
  browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', e => errors.push(String(e && e.message || e)));
  await ctx.route('**/*', r => r.request().url().startsWith(server.origin + '/') ? r.continue() : r.abort());

  await page.goto(server.origin + '/index.html');
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('myProfile', JSON.stringify({ nickname: '阿澄', wechatId: 'acheng', avatar: './assets/r21-snow.jpg' }));
    localStorage.setItem('ai_custom_characters', JSON.stringify([
      { id: 'peer-b', name: '角色B', avatar: './assets/r21-ridge.jpg', wechatId: 'role_b', persona: '角色B的人设' },
      { id: 'peer-c', name: '角色C', avatar: './assets/r21-forest.jpg', wechatId: 'role_c', persona: '角色C的人设' }
    ]));
    localStorage.setItem('phone_groups', JSON.stringify([]));
    localStorage.setItem('chat_history_peer-b', JSON.stringify([
      { mid: 'b-1', role: 'assistant', type: 'text', text: 'B 的问候', time: Date.now() - 2000 },
      { mid: 'b-2', role: 'user', type: 'text', text: '我的回复', time: Date.now() - 1000 }
    ]));
    localStorage.setItem('chat_history_peer-c', JSON.stringify([
      { mid: 'c-1', role: 'assistant', type: 'text', text: 'C 的问候', time: Date.now() - 1000 }
    ]));
  });

  async function openSettings(id) {
    await page.goto(`${server.origin}/chat/chat/chat-detail.html?id=${id}`, { waitUntil: 'load' });
    await page.waitForURL(u => u.pathname.endsWith('/chat/v21/r21.html') && u.searchParams.get('id') === id);
    await page.waitForFunction(id => window.MaoV21Chat?.current?.()?.id === id, id);
    await page.evaluate(() => window.go('chatSettings'));
    await page.waitForFunction(() => document.querySelector('#p-chatSettings.active .profile-sheet[data-identity="self"]'));
    await page.waitForFunction(() => window.__MAO_V21_R21_STATE__?.page === 'chatSettings');
  }
  async function readCard() {
    return page.evaluate(() => {
      const card = document.querySelector('#p-chatSettings.active .profile-sheet');
      return {
        name: card.querySelector('#settingsName').textContent,
        sub: card.querySelector('.sub').textContent,
        photo: getComputedStyle(card.querySelector('.photo')).backgroundImage
      };
    });
  }
  async function openRoleProfile() {
    // 第四轮恢复原稿 00 设置目录 › 01—07 结构：先展开 00 设置目录，再展开 01 角色与记忆。
    const idx = page.locator('#p-chatSettings.active .folder.settings-index-root > .folder-head');
    if (!(await idx.evaluate(el => el.parentElement.classList.contains('open')))) await idx.click();
    const f01 = page.locator('#p-chatSettings.active .folder.settings-index-root .folder-head', { hasText: '角色与记忆' });
    if (!(await f01.evaluate(el => el.parentElement.classList.contains('open')))) await f01.click();
    await page.locator('#p-chatSettings.active .setting-row', { hasText: '角色资料' }).click();
    await page.locator('#overlay.active').waitFor({ state: 'visible' });
    const text = await page.locator('#overlayContent').innerText();
    await page.evaluate(() => window.closeOverlay());
    return text;
  }

  // 1) A(阿澄) 与角色B 对话：身份区显示 A，不是角色B
  await openSettings('peer-b');
  let card = await readCard();
  assert.equal(card.name, '阿澄', '对话设置身份区应显示本人昵称');
  assert.notEqual(card.name, '角色B');
  assert.equal(card.sub, '@acheng', '身份区副标题应为本人 handle');
  assert.match(card.photo, /r21-snow\.jpg/, '身份区头像应为本人的头像');
  assert.doesNotMatch(card.photo, /r21-ridge\.jpg/, '不应出现聊天对象头像');
  assert.match(await openRoleProfile(), /角色B/, '角色资料仍读取聊天对象角色');
  console.log('PASS peer-b self card shows own identity');

  // 2) 会话专属身份（chat_alias_<roleId>.myAlias）优先
  await page.evaluate(() => {
    localStorage.setItem('chat_alias_peer-b', JSON.stringify({ myAlias: '小澄', roleAlias: '阿B' }));
    window.v21RenderChatSettings();
  });
  card = await readCard();
  assert.equal(card.name, '小澄', '会话专属身份应优先显示');
  assert.match(card.photo, /r21-snow\.jpg/);
  assert.match(await openRoleProfile(), /角色B/, '修改自己的会话昵称不应改变角色名称');
  const identityB = await page.evaluate(() => window.v21SelfIdentity('peer-b'));
  assert.equal(identityB.name, '小澄');
  assert.notEqual(identityB.name, '角色B');
  console.log('PASS chat_alias myAlias wins without touching role');

  // 3) 样机 sync 不应把正式身份卡覆盖成「身份未确认」
  await page.evaluate(() => { if (typeof window.syncChatSettings === 'function') window.syncChatSettings(); });
  card = await readCard();
  assert.equal(card.name, '小澄', '样机 sync 不应覆盖正式身份');
  assert.match(card.photo, /r21-snow\.jpg/);
  console.log('PASS R21 demo sync cannot clobber self identity');

  // 4) 切换到角色C：不串联 B 的会话备注，仍显示本人身份
  await openSettings('peer-c');
  card = await readCard();
  assert.equal(card.name, '阿澄', '切到角色C仍显示本人在该会话的身份');
  assert.equal(card.sub, '@acheng');
  assert.match(card.photo, /r21-snow\.jpg/);
  assert.doesNotMatch(card.photo, /r21-forest\.jpg/);
  assert.doesNotMatch(await openRoleProfile(), /小澄/, '角色C资料不应混入其他会话的本人备注');
  console.log('PASS switching role keeps identity isolated');

  // 5) 修改本人 myProfile 昵称：正式身份区同步，不修改角色名称
  await page.evaluate(() => {
    localStorage.setItem('myProfile', JSON.stringify({ nickname: '新昵称', wechatId: 'acheng', avatar: './assets/r21-snow.jpg' }));
    window.v21RenderChatSettings();
  });
  card = await readCard();
  assert.equal(card.name, '新昵称');
  const profileText = await openRoleProfile();
  assert.match(profileText, /角色C/);
  assert.doesNotMatch(profileText, /新昵称/, '修改本人昵称不应写入角色资料');
  console.log('PASS myProfile nickname change updates self card only');

  // 6) 刷新后仍按会话专属身份 / 本人身份解析
  await page.goto(`${server.origin}/chat/chat/chat-detail.html?id=peer-b`, { waitUntil: 'load' });
  await page.waitForURL(u => u.pathname.endsWith('/chat/v21/r21.html') && u.searchParams.get('id') === 'peer-b');
  await page.waitForFunction(() => window.MaoV21Chat?.current?.()?.id === 'peer-b');
  await page.evaluate(() => window.go('chatSettings'));
  await page.waitForFunction(() => document.querySelector('#p-chatSettings.active .profile-sheet[data-identity="self"]'));
  card = await readCard();
  assert.equal(card.name, '小澄', '刷新后会话专属身份保持');
  assert.match(card.photo, /r21-snow\.jpg/);
  console.log('PASS reload keeps self identity');

  // 7) 聊天历史不受影响
  await page.evaluate(() => window.go('chat'));
  await page.waitForFunction(() => window.__MAO_V21_R21_STATE__?.page === 'chat');
  const stream = await page.locator('#chatStream').innerText();
  assert.match(stream, /B 的问候/);
  assert.match(stream, /我的回复/);
  console.log('PASS chat history untouched');

  assert.deepEqual(errors, [], '页面不应有脚本异常');
  console.log('ALL PASS chat-v21-settings-identity');
} finally {
  await browser?.close();
  await new Promise(r => setTimeout(r, 50));
  server?.close?.();
}