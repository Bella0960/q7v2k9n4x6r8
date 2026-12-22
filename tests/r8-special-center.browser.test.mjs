import assert from 'node:assert/strict';
import { withChatExt } from './helpers/r8-chat-ext.mjs';

// Special Messages / ACTION CENTER 全类型正式接线：礼物、虚拟亲属卡、纪念日、位置、音乐、旁白、心声。
const wire = [
  { type: 'gift', text: '手工书签' },
  { type: 'anniversary', text: '相遇纪念日', date: '2026-01-01' },
  { type: 'location', text: '虚拟灯塔', address: '海岸' },
  { type: 'music', text: '夜曲', artist: '测试' },
  { type: 'narration', text: '起风了' }
];
const responses = [
  '送你了。\n' + JSON.stringify(wire[0]),
  '好。', // 亲属卡由明确指令规划执行，普通文本不阻塞
  JSON.stringify(wire[1]),
  JSON.stringify(wire[2]),
  JSON.stringify(wire[3]),
  JSON.stringify(wire[4]),
  '晚安。\n[心声:其实还想再说一会儿。]'
];

await withChatExt({ responses, defaultTextSnow: false, authenticatedFixture: true }, async ({ page, send, requests }) => {
  const waitType = t => page.waitForFunction(t => JSON.parse(localStorage.chat_history_A || '[]').some(m => m.type === t && m.role === 'assistant'), t);

  await send('送我一个手工书签当礼物');
  await waitType('gift');
  await send('给我发个500的亲属卡');
  await waitType('family');
  await send('今天是什么纪念日呀');
  await waitType('anniversary');
  await send('给我发个位置');
  await waitType('location');
  await send('分享一首夜曲');
  await waitType('music');
  await send('说一句旁白');
  await waitType('narration');
  await send('跟我说声晚安');
  await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A || '[]').some(m => m.role === 'assistant' && m.innerVoice === '其实还想再说一会儿。'));

  const rows = await page.evaluate(() => JSON.parse(localStorage.chat_history_A || '[]').filter(m => m.role === 'assistant'));
  const actionRows = rows.filter(m => m.actionId && m.type !== 'sys');
  assert.deepEqual(actionRows.map(m => m.type), ['gift', 'family', 'anniversary', 'location', 'music', 'narration']);
  assert.equal(actionRows[1].text, '500.00');
  const walletBefore = await page.evaluate(() => RoleFamilyCards.readAll());
  assert.equal(walletBefore.length, 1);
  assert.equal(walletBefore[0].status, 'pending');
  assert.equal(walletBefore[0].monthlyLimit, 500);
  assert.equal(walletBefore[0].roleId, 'A');
  assert.equal(actionRows[3].location.virtual, true);
  assert.equal(rows.find(m => m.innerVoice).innerVoice, '其实还想再说一会儿。');
  assert.ok(new Set(actionRows.map(m => m.actionId)).size === 6, '每个动作应有独立 actionId');
  assert.equal(new Set(rows.map(m => m.mid)).size, rows.length);

  // 原稿组件渲染
  for (const sel of ['.ticket', '.ticket.family', '.anniversary', '.location-slip', '.music-ticket', '.narration']) {
    await page.locator('#chatStream ' + sel).first().waitFor();
  }
  assert.equal(await page.locator('#chatStream .inner-voice').count(), 0, '心声默认隐藏，不常驻显示');

  // 礼物：点击详情 -> 签收 -> 写回正式历史
  const gift = page.locator('#chatStream .ticket').filter({ hasText: 'GIFT VOUCHER' }).first();
  await gift.click();
  await page.locator('#overlay.active').waitFor();
  assert.match(await page.locator('#overlay').innerText(), /手工书签/);
  await page.locator('#overlay button').filter({ hasText: '[ 签收 ]' }).click();
  await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A || '[]').some(m => m.type === 'gift' && m.accepted === true));

  // 虚拟亲属卡：点击 -> 激活 -> 写回正式历史（仅应用内虚拟额度）
  const family = page.locator('#chatStream .ticket.family').first();
  await family.click();
  await page.locator('#overlay.active').waitFor();
  const famOverlay = await page.locator('#overlay').innerText();
  assert.match(famOverlay, /500\.00/);
  assert.match(famOverlay, /不涉及真实支付/);
  await page.locator('#overlay button').filter({ hasText: '[ 激活 ]' }).click();
  await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A || '[]').some(m => m.type === 'family' && m.accepted === true));

  // 位置详情
  await page.locator('#chatStream .location-slip').click();
  await page.locator('#overlay.active').waitFor();
  assert.match(await page.locator('#overlay').innerText(), /虚拟灯塔/);
  await page.locator('#overlay .close').click();

  // 纪念日 / 音乐 / 旁白原文
  assert.match(await page.locator('#chatStream .anniversary').innerText(), /01 \. 01/);
  assert.match(await page.locator('#chatStream .anniversary').innerText(), /相遇纪念日/);
  assert.match(await page.locator('#chatStream .music-ticket').innerText(), /夜曲/);
  assert.match(await page.locator('#chatStream .narration').innerText(), /起风了/);

  // 心声：正式消息入口 -> 点击逐字解密
  const heartIndex = await page.evaluate(() => state.messages[state.contact].findIndex(m => m && m.innerVoice === '其实还想再说一会儿。'));
  assert.ok(heartIndex >= 0);
  await page.evaluate(i => window.messageAction(i, 9), heartIndex);
  await page.locator('#overlay.active').waitFor();
  assert.equal(await page.locator('#specialVoice').textContent(), '******');
  await page.locator('#specialVoice').click();
  await page.waitForFunction(() => document.getElementById('specialVoice')?.getAttribute('data-inner-state') === 'decrypted', null, { timeout: 5000 });
  assert.equal(await page.locator('#specialVoice').textContent(), '其实还想再说一会儿。');
  await page.locator('#overlay .close').click();

  // 刷新后全部恢复，签收/激活状态保持，没有演示身份回退
  await page.reload();
  await page.locator('#p-chat.active').waitFor();
  await page.locator('#chatStream .ticket').first().waitFor();
  const after = await page.locator('#chatStream').innerText();
  assert.match(after, /GIFT VOUCHER/);
  assert.match(after, /RELATIVE CARD/);
  assert.match(after, /手工书签/);
  assert.match(after, /500\.00/);
  assert.match(after, /已签收/);
  assert.match(after, /已激活/);
  assert.match(after, /虚拟灯塔/);
  assert.match(after, /夜曲/);
  assert.match(after, /起风了/);
  assert.doesNotMatch(after, /\b(UNA|Aki|Amber)\b/);
  const persisted = await page.evaluate(() => JSON.parse(localStorage.chat_history_A || '[]').filter(m => m.role === 'assistant'));
  assert.equal(persisted.find(m => m.type === 'gift').accepted, true);
  assert.equal(persisted.find(m => m.type === 'family').accepted, true);
  const walletPage = await page.context().newPage();
  await walletPage.goto(new URL('/wallet/family-cards.html', page.url()).href);
  await walletPage.locator('.family-card').first().waitFor();
  assert.equal(await walletPage.locator('.family-card').count(), 1);
  assert.match(await walletPage.locator('.family-card').innerText(), /可使用/);
  assert.match(await walletPage.locator('.family-card').innerText(), /500\.00/);
  await walletPage.close();
  assert.equal(persisted.find(m => m.innerVoice).innerVoice, '其实还想再说一会儿。');
  assert.ok(requests.length >= 7);
  console.log('PASS R8 special messages action center formal wiring');
});
