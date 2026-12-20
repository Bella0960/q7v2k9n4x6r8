import assert from 'node:assert/strict';
import { withChatExt } from './helpers/r8-chat-ext.mjs';

const canvasStats = page => page.evaluate(() => {
  const c = document.querySelector('canvas[data-archive-text-snow]');
  if (!c) return null;
  const r = c.getBoundingClientRect();
  const cs = getComputedStyle(c);
  let painted = 0, checksum = 0;
  if (c.width > 0 && c.height > 0) {
    const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    for (let i = 3; i < data.length; i += 16) { if (data[i] > 0) { painted++; checksum = (checksum + data[i] * ((i % 97) + 1)) % 1000000007; } }
  }
  return { display: cs.display, zIndex: cs.zIndex, pointerEvents: cs.pointerEvents, width: c.width, height: c.height, rect: { width: r.width, height: r.height, left: r.left, top: r.top }, painted, checksum };
});

await withChatExt({ responses: ['今晚有雪。'], defaultTextSnow: false }, async ({ page, send }) => {
  await page.waitForTimeout(400);
  let s = await canvasStats(page);
  assert.ok(s, 'original Archive V19 snow canvas must be mounted');
  assert.equal(s.display, 'block');
  assert.equal(s.pointerEvents, 'none');
  assert.ok(Number(s.zIndex) >= 1);
  assert.ok(s.width > 300 && s.height > 300, 'canvas must cover the chat stream');
  assert.ok(s.rect.width > 200 && s.rect.height > 200);
  await page.waitForTimeout(500);
  const s2 = await canvasStats(page);
  assert.ok(s2.painted > 0, 'snow canvas must actually paint visible particles');
  assert.notEqual(s2.checksum, s.checksum, 'snow animation must be running, not a static frame');

  // 发一条消息，文字上方仍保留落雪/积雪动画
  await send('今晚有雪吗');
  await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A || '[]').some(m => m.role === 'assistant' && m.text === '今晚有雪。'));
  await page.waitForTimeout(400);
  const s3 = await canvasStats(page);
  assert.equal(s3.display, 'block');
  assert.ok(s3.painted > 0);

  // 真实开关：关闭后 canvas 真正隐藏并停止，不遮挡输入与滚动
  await page.evaluate(() => window.go('chatSettings'));
  await page.locator('#p-chatSettings.active').waitFor();
  await page.locator('#p-chatSettings .folder-head').filter({ hasText: '基本设置' }).click();
  const row = page.locator('#p-chatSettings .setting-row').filter({ hasText: '文字积雪' });
  await row.scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  await row.click();
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.v21_chat_settings_A).textSnow), false);
  await page.evaluate(() => window.go('chat'));
  await page.locator('#p-chat.active').waitFor();
  await page.waitForTimeout(300);
  s = await canvasStats(page);
  assert.equal(s.display, 'none');
  assert.equal(await page.locator('#p-chat .r7-snow').evaluate(el => el.hidden), true);
  assert.equal(await page.locator('#p-chat .composer button.send').isEnabled(), true);

  // 重新开启后恢复原稿动画
  await page.evaluate(() => window.go('chatSettings'));
  await page.locator('#p-chatSettings.active').waitFor();
  const basic2 = page.locator('#p-chatSettings .folder-head').filter({ hasText: '基本设置' });
  if (!(await basic2.evaluate(el => el.closest('.folder').classList.contains('open')))) await basic2.click();
  const row2 = page.locator('#p-chatSettings .setting-row').filter({ hasText: '文字积雪' });
  await row2.scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await row2.click();
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.v21_chat_settings_A).textSnow), true);
  await page.evaluate(() => window.go('chat'));
  await page.locator('#p-chat.active').waitFor();
  await page.waitForTimeout(500);
  const s4 = await canvasStats(page);
  assert.equal(s4.display, 'block');
  assert.ok(s4.painted > 0);

  await page.reload();
  await page.locator('#p-chat.active').waitFor();
  await page.waitForTimeout(500);
  const s5 = await canvasStats(page);
  assert.equal(s5.display, 'block');
  assert.ok(s5.painted > 0);
});

// 群聊：落雪开关独立控制群聊 canvas，且刷新后保持
const groups = [{ id: 'G', name: '测试群', groupName: '测试群', type: 'group', owner: 'me', members: [{ id: 'A', name: '林深' }], preferences: { myNickname: '群昵称甲' }, settings: { autoTalkEnabled: false, textSnow: true } }];
await withChatExt({ groups, chatId: 'G', chatName: '测试群', chatType: 'group', responses: [], defaultTextSnow: false }, async ({ page }) => {
  await page.waitForTimeout(450);
  let s = await canvasStats(page);
  assert.equal(s.display, 'block');
  assert.ok(s.painted > 0);
  const openSnowRow = async () => {
    await page.locator('#p-chat header button', { hasText: 'MENU' }).click();
    const panel = page.locator('#p-groupSettings.active');
    await panel.waitFor();
    for (const label of ['群资料', '通知']) {
      const head = panel.locator('.folder-head').filter({ hasText: label });
      if (!(await head.evaluate(el => el.closest('.folder').classList.contains('open')))) await head.click();
    }
    const row = panel.locator('.setting-row').filter({ hasText: '文字积雪' });
    await row.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    return row;
  };
  let row = await openSnowRow();
  await row.click();
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.phone_groups)[0].settings.textSnow), false);
  await page.evaluate(() => window.go('chat'));
  await page.locator('#p-chat.active').waitFor();
  await page.waitForTimeout(300);
  s = await canvasStats(page);
  assert.equal(s.display, 'none');
  await page.reload();
  await page.locator('#p-chat.active').waitFor();
  await page.waitForTimeout(350);
  s = await canvasStats(page);
  assert.equal(s.display, 'none');

  row = await openSnowRow();
  await row.click();
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.phone_groups)[0].settings.textSnow), true);
  await page.evaluate(() => window.go('chat'));
  await page.locator('#p-chat.active').waitFor();
  await page.waitForTimeout(450);
  s = await canvasStats(page);
  assert.equal(s.display, 'block');
  assert.ok(s.painted > 0);
  await page.reload();
  await page.locator('#p-chat.active').waitFor();
  await page.waitForTimeout(450);
  s = await canvasStats(page);
  assert.equal(s.display, 'block');
  assert.ok(s.painted > 0);
});
