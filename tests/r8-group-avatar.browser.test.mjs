import assert from 'node:assert/strict';
import { withChatExt } from './helpers/r8-chat-ext.mjs';

const oldH = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR42mP8z8AARAwMjDAGACwBA/+8RVWvAAAAAElFTkSuQmCC';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const groups = [
  { id: 'G', name: '测试群', groupName: '测试群', type: 'group', owner: 'me', members: [{ id: 'A', name: '林深' }], preferences: { myNickname: '群昵称甲' }, settings: { autoTalkEnabled: false } },
  { id: 'H', name: '另一个群', groupName: '另一个群', type: 'group', owner: 'me', members: [{ id: 'A', name: '林深' }], preferences: { myNickname: '群昵称乙' }, avatar: oldH, settings: { autoTalkEnabled: false } }
];

await withChatExt({ groups, chatId: 'G', chatName: '测试群', chatType: 'group', responses: [], defaultTextSnow: false }, async ({ page, server }) => {
  await page.locator('#p-chat header button', { hasText: 'MENU' }).click();
  const panel = page.locator('#p-groupSettings.active');
  await panel.waitFor();
  const avatarBtn = panel.locator('.group-profile button[aria-label="更换群头像"]');
  const photo = avatarBtn.locator('.sheet-photo');
  await photo.waitFor();
  assert.equal(await page.locator('#overlay.active').count(), 0);

  // 点击群头像直接打开系统选图，不弹 GROUP INFO / LOCAL
  const chooser1 = page.waitForEvent('filechooser');
  await avatarBtn.click();
  const fc1 = await chooser1;
  await page.waitForTimeout(200);
  assert.equal(await page.locator('#overlay.active').count(), 0);
  assert.doesNotMatch(await page.locator('body').innerText(), /GROUP INFO|LOCAL STORAGE|本地存储说明/);
  // 取消选择：保留原头像
  await fc1.setFiles([]);
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.phone_groups).find(g => g.id === 'G').avatar || ''), '');
  assert.equal(await page.locator('#overlay.active').count(), 0);

  // 选择图片：立即替换并正式保存到 phone_groups.avatar
  const chooser2 = page.waitForEvent('filechooser');
  await avatarBtn.click();
  const fc2 = await chooser2;
  await fc2.setFiles({ name: 'group-avatar.png', mimeType: 'image/png', buffer: png });
  await page.locator('.toast').filter({ hasText: '群头像已更新' }).waitFor();
  assert.equal(await page.locator('#overlay.active').count(), 0);
  await page.waitForFunction(() => /data:image\/jpeg/.test(document.querySelector('#p-groupSettings .group-profile .sheet-photo')?.style.backgroundImage || ''));
  const savedG = await page.evaluate(() => JSON.parse(localStorage.phone_groups).find(g => g.id === 'G').avatar);
  const savedH = await page.evaluate(() => JSON.parse(localStorage.phone_groups).find(g => g.id === 'H').avatar);
  assert.match(savedG, /^data:image\/jpeg/);
  assert.equal(savedH, oldH, 'other group avatar must stay independent');
  assert.doesNotMatch(await page.locator('#p-groupSettings .group-profile').innerText(), /GROUP INFO/);

  // 顶部不重叠
  const boxes = await panel.evaluate(p => {
    const r = el => { const b = el.getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, width: b.width, height: b.height }; };
    return {
      avatar: r(p.querySelector('.group-profile .sheet-photo')),
      name: r(p.querySelector('.group-profile .group-name')),
      meta: r(p.querySelector('.group-profile .group-meta')),
      profile: r(p.querySelector('.group-profile'))
    };
  });
  assert.ok(boxes.avatar.width > 20 && boxes.avatar.height > 20);
  assert.ok(boxes.avatar.right <= boxes.name.left + 1, 'avatar should not overlap group name');
  assert.ok(boxes.name.bottom <= boxes.meta.top + 2, 'group name should not overlap member count');
  assert.ok(boxes.meta.bottom <= boxes.profile.bottom + 1);

  // 三种资源独立：换头像不改变封面/聊天背景
  await page.evaluate(async () => {
    await window.v21R4SaveBgValue('chat_bg_G', 'sentinel-chat-bg-G');
    await window.v21R4SaveBgValue('group_cover_G', 'sentinel-cover-G');
  });
  const coverBefore = await page.evaluate(() => window.v21R4LoadBgValue('group_cover_G'));
  const bgBefore = await page.evaluate(() => window.v21R4LoadBgValue('chat_bg_G'));
  assert.equal(coverBefore, 'sentinel-cover-G');
  assert.equal(bgBefore, 'sentinel-chat-bg-G');

  // 换封面不改变头像和聊天背景
  const chooser3 = page.waitForEvent('filechooser');
  await page.locator('#groupCover').click();
  await (await chooser3).setFiles({ name: 'cover.png', mimeType: 'image/png', buffer: png });
  await page.waitForFunction(() => /data:image/.test(document.querySelector('#groupCover')?.style.backgroundImage || ''));
  assert.match(await page.evaluate(() => window.v21R4LoadBgValue('group_cover_G')), /^data:image/);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.phone_groups).find(g => g.id === 'G').avatar), savedG);
  assert.equal(await page.evaluate(() => window.v21R4LoadBgValue('chat_bg_G')), 'sentinel-chat-bg-G');

  // 换聊天背景不改变头像和封面
  const coverAfter = await page.evaluate(() => window.v21R4LoadBgValue('group_cover_G'));
  await page.evaluate(async () => { await window.v21R4SaveBgValue('chat_bg_G', 'data:image/png;base64,AAAA'); });
  assert.equal(await page.evaluate(() => window.v21R4LoadBgValue('chat_bg_G')), 'data:image/png;base64,AAAA');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.phone_groups).find(g => g.id === 'G').avatar), savedG);
  assert.equal(await page.evaluate(() => window.v21R4LoadBgValue('group_cover_G')), coverAfter);

  // 普通点击聊天内容区域不得弹出图片选择器
  await page.evaluate(() => window.go('chat'));
  await page.locator('#p-chat.active').waitFor();
  let pickedOnChatClick = false;
  const onChooser = () => { pickedOnChatClick = true; };
  page.on('filechooser', onChooser);
  await page.locator('#chatStream').click({ position: { x: 200, y: 200 } }).catch(() => {});
  await page.waitForTimeout(300);
  page.off('filechooser', onChooser);
  assert.equal(pickedOnChatClick, false);
  assert.equal(await page.locator('#overlay.active').count(), 0);

  // 刷新、重新进入后头像仍在
  await page.reload();
  await page.locator('#p-chat.active').waitFor();
  await page.locator('#p-chat header button', { hasText: 'MENU' }).click();
  await panel.waitFor();
  await page.waitForFunction(() => /data:image\/jpeg/.test(document.querySelector('#p-groupSettings .group-profile .sheet-photo')?.style.backgroundImage || ''));

  // 聊天首页群聊头像同步更新
  await page.goto(new URL('home.html', page.url()).href);
  await page.locator('#p-home.active').waitFor();
  await page.locator('[data-conversation="G"] .portrait .photo').waitFor();
  const homeStyle = await page.locator('[data-conversation="G"] .portrait .photo').evaluate(el => getComputedStyle(el).backgroundImage);
  assert.match(homeStyle, /data:image\/jpeg/);

  // 通讯录群聊头像同步更新
  await page.goto(new URL('r21.html?page=contacts', page.url()).href);
  await page.locator('#p-contacts.active').waitFor();
  const contactAvatar = page.locator('[data-v21-contact="G"] [data-v21-avatar]');
  await contactAvatar.waitFor();
  await page.waitForFunction(() => /data:image\/jpeg/.test(getComputedStyle(document.querySelector('[data-v21-contact="G"] [data-v21-avatar]')).backgroundImage || ''));
  assert.match(await contactAvatar.evaluate(el => getComputedStyle(el).backgroundImage), /data:image\/jpeg/);

  // 平板视口 768px：不横向溢出、顶部不重叠
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto(new URL('r21.html?chat=G&name=' + encodeURIComponent('测试群') + '&type=group', page.url()).href);
  await page.locator('#p-chat.active').waitFor();
  await page.locator('#p-chat header button', { hasText: 'MENU' }).click();
  await panel.waitFor();
  await page.waitForTimeout(300);
  const tablet = await page.evaluate(() => {
    const p = document.querySelector('#p-groupSettings');
    const a = p.querySelector('.group-profile .sheet-photo').getBoundingClientRect();
    const n = p.querySelector('.group-profile .group-name').getBoundingClientRect();
    const m = p.querySelector('.group-profile .group-meta').getBoundingClientRect();
    return { overflow: document.documentElement.scrollWidth - window.innerWidth, aRight: a.right, nLeft: n.left, nBottom: n.bottom, mTop: m.top, nRight: n.right };
  });
  assert.ok(tablet.overflow <= 1, 'tablet viewport must not overflow horizontally');
  assert.ok(tablet.aRight <= tablet.nLeft + 1);
  assert.ok(tablet.nBottom <= tablet.mTop + 2);
  assert.match(await photo.evaluate(el => el.style.backgroundImage), /data:image\/jpeg/);
});
