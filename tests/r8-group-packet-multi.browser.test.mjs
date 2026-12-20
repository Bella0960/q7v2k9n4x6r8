import assert from 'node:assert/strict';
import { withChatExt } from './helpers/r8-chat-ext.mjs';

const characters = [
  { id: 'A', name: '林深', persona: 'CHARACTER_PERSONA_ALPHA', signature: '角色签名', createdAt: 1 },
  { id: 'B', name: '苏白', persona: 'CHARACTER_PERSONA_BETA', signature: '角色签名乙', createdAt: 1 }
];
const groups = [{
  id: 'G', name: '测试群', groupName: '测试群', type: 'group', owner: 'me',
  members: [{ id: 'A', name: '林深' }, { id: 'B', name: '苏白' }],
  preferences: { myNickname: '群昵称甲' },
  settings: { autoTalkEnabled: false, allowRoleActions: true, allowRedPacket: true, allowGroupRedPacket: true, allowSendRedPacket: true }
}];

await withChatExt({ characters, groups, chatId: 'G', chatName: '测试群', chatType: 'group', responses: [JSON.stringify({ type: 'packet', amount: 10, shares: 2, text: '拼手气' })], defaultTextSnow: false }, async ({ page, send }) => {
  const getHistory = () => page.evaluate(() => JSON.parse(localStorage.chat_history_G || '[]'));
  const getWallet = () => page.evaluate(() => JSON.parse(localStorage.workData || '{"balance":1000,"history":[]}'));

  await send('发个群红包');
  await page.locator('#chatStream button.packet').first().waitFor();
  await page.waitForFunction(() => {
    const list = JSON.parse(localStorage.chat_history_G || '[]');
    const card = list.find(m => m.type === 'packet' && m.role === 'assistant');
    return card && Array.isArray(card.claims) && card.claims.some(c => c.memberId !== card.memberId);
  });
  let hist = await getHistory();
  let card = hist.find(m => m.type === 'packet' && m.role === 'assistant');
  // 群发言者由正式选择器决定（A/B 均合法）；发送者自己不领取，另一位成员领取。
  const otherId = card.memberId === 'A' ? 'B' : 'A';
  const otherName = otherId === 'A' ? '林深' : '苏白';
  assert.equal(card.amount, 10);
  assert.equal(card.shares, 2);
  assert.equal(card.senderName, card.memberId === 'A' ? '林深' : '苏白');
  assert.ok(['A', 'B'].includes(card.memberId));
  assert.equal(card.claims.length, 1);
  assert.equal(card.claims[0].memberId, otherId);
  assert.equal(card.claims.some(c => c.memberId === card.memberId), false);

  const wBefore = await getWallet();
  await page.locator('#chatStream button.packet').first().dblclick();
  await page.waitForFunction(() => {
    const card = JSON.parse(localStorage.chat_history_G || '[]').find(m => m.type === 'packet' && m.role === 'assistant');
    return card && card.opened === true && card.claims.length === 2 && card.remainingShares === 0;
  });
  hist = await getHistory();
  card = hist.find(m => m.type === 'packet' && m.role === 'assistant');
  assert.equal(card.claims.filter(c => c.memberId === 'user').length, 1);
  assert.equal(card.packetStatus, '已领完');
  const sum = card.claims.reduce((n, c) => n + Number(c.amount), 0);
  assert.ok(Math.abs(sum - 10) < 0.0001, 'claims sum must equal 10');
  const userClaim = card.claims.find(c => c.memberId === 'user');
  const wAfter = await getWallet();
  assert.ok(Math.abs(wAfter.balance - (wBefore.balance + userClaim.amount)) < 0.0001);
  assert.ok(Math.abs(wAfter.history[0].amount - userClaim.amount) < 0.0001);
  assert.equal(wAfter.history.filter(h => h.conversationId === 'G').length, 1);
  assert.equal(wAfter.history.some(h => String(h.title || '').includes(otherName)), false);

  // 重复领取不重复入账
  if (await page.locator('#overlay.active').count()) await page.locator('#overlay .close').click();
  await page.locator('#chatStream button.packet').first().click();
  await page.waitForTimeout(500);
  if (await page.locator('#overlay.active').count()) await page.locator('#overlay .close').click();
  const wRepeat = await getWallet();
  assert.equal(wRepeat.balance, wAfter.balance);
  assert.equal(wRepeat.history.length, wAfter.history.length);

  // 刷新后状态保持
  await page.reload();
  await page.locator('#p-chat.active').waitFor();
  await page.locator('#chatStream button.packet.opened').waitFor();
  hist = await getHistory();
  assert.equal(hist.find(m => m.type === 'packet' && m.role === 'assistant').claims.length, 2);

  // 用户通过原有红包入口发送群红包：两名 AI 成员分别领取，金额总和不超过总额
  await page.locator('#plusBtn').click();
  await page.locator('#matrixGrid button').filter({ hasText: 'RED PACKET' }).click();
  await page.locator('#moneyAmount').fill('9.99');
  await page.locator('#overlay button').filter({ hasText: '[ SEND ]' }).click();
  await page.waitForFunction(() => {
    const card = JSON.parse(localStorage.chat_history_G || '[]').find(m => m.type === 'packet' && m.role === 'user');
    return card && Array.isArray(card.claims) && card.claims.length === 2 && card.remainingShares === 0;
  }, null, { timeout: 10000 });
  hist = await getHistory();
  const userCard = hist.find(m => m.type === 'packet' && m.role === 'user');
  assert.equal(userCard.shares, 2);
  assert.deepEqual(userCard.claims.map(c => c.memberId).sort(), ['A', 'B']);
  assert.ok(Math.abs(userCard.claims.reduce((n, c) => n + Number(c.amount), 0) - 9.99) < 0.0001);
  const wUserSent = await getWallet();
  assert.ok(Math.abs(wUserSent.balance - (wAfter.balance - 9.99)) < 0.0001);
  assert.equal(wUserSent.history.filter(h => h.conversationId === 'G').length, 2);
  assert.equal(wUserSent.history.filter(h => h.type === 'income').length, 1);

  // 不同会话/账号数据隔离
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.chat_history_A || '[]')), []);
});
