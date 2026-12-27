import assert from 'node:assert/strict';
import { withChatExt } from './helpers/r8-chat-ext.mjs';

// 群自主接话：模型在 groupFollowup 回合主动发出正式虚拟群红包，不依赖用户明确命令。
const characters = [
  { id: 'A', name: '林深', persona: 'PERSONA_A', createdAt: 1 },
  { id: 'B', name: '苏白', persona: 'PERSONA_B', createdAt: 1 }
];
const groups = [{
  id: 'P', name: '主动群', groupName: '主动群', type: 'group', owner: 'me',
  members: [{ id: 'A', name: '林深' }, { id: 'B', name: '苏白' }],
  preferences: { myNickname: '甲昵称' },
  settings: { autoTalkEnabled: true, autoTalkTotalRounds: 2, autoTalkDelayMs: 30, allowRoleActions: true, allowRedPacket: true, allowGroupRedPacket: true, allowSendRedPacket: true }
}];
const responses = [
  '今天大家辛苦了。',
  JSON.stringify({ type: 'packet', amount: 6, shares: 2, text: '请大家喝奶茶' })
];
await withChatExt({ authenticatedFixture: true, engine: process.env.ENGINE, characters, groups, chatId: 'P', chatName: '主动群', chatType: 'group', responses, defaultTextSnow: false, timeout: 15000 }, async ({ page, send }) => {
  assert.equal(await page.evaluate(() => window.__MAO_ACCOUNT_SCOPE__?.ready && window.__MAO_ACCOUNT_SCOPE__.accountId), 'MAO-FOUNDER000001');
  const getHistory = () => page.evaluate(() => JSON.parse(localStorage.chat_history_P || '[]'));
  const getWallet = () => page.evaluate(() => JSON.parse(localStorage.workData || '{"balance":1000,"history":[]}'));
  const w0 = await getWallet();
  await send('今天好累');
  await page.waitForFunction(() => {
    const list = JSON.parse(localStorage.chat_history_P || '[]');
    const card = list.find(m => m.type === 'packet' && m.role === 'assistant');
    return card && Array.isArray(card.claims) && card.claims.length >= 1 && card.remainingShares === 1;
  }, null, { timeout: 12000 });
  await page.locator('#chatStream button.packet.receive').waitFor();
  let hist = await getHistory();
  const card = hist.find(m => m.type === 'packet' && m.role === 'assistant');
  assert.equal(card.amount, 6);
  assert.equal(card.shares, 2);
  assert.equal(card.remainingShares, 1);
  assert.equal(card.claims.length, 1, '另一位 AI 群成员领取一份，用户份额等待用户自己领取');
  assert.notEqual(card.claims[0].memberId, card.memberId);
  assert.equal(card.claims[0].memberId === 'user', false);
  const w1 = await getWallet();
  assert.equal(w1.balance, w0.balance, 'AI 领取不得直接进入用户钱包');
  const beforeClick = card.remainingAmount;
  await page.locator('#chatStream button.packet.receive').click();
  await page.waitForFunction(() => {
    const c = JSON.parse(localStorage.chat_history_P || '[]').find(m => m.type === 'packet' && m.role === 'assistant');
    return c && c.claims.length === 2 && c.remainingShares === 0 && c.opened === true;
  });
  hist = await getHistory();
  const done = hist.find(m => m.type === 'packet' && m.role === 'assistant');
  const sum = done.claims.reduce((n, c) => n + Number(c.amount), 0);
  assert.ok(Math.abs(sum - 6) < 0.0001, '总领取等于红包总额');
  const userClaim = done.claims.find(c => c.memberId === 'user');
  assert.ok(userClaim && Math.abs(userClaim.amount - beforeClick) < 0.0001);
  const w2 = await getWallet();
  assert.ok(Math.abs(w2.balance - (w0.balance + userClaim.amount)) < 0.0001);
  assert.equal(w2.history.filter(h => h.conversationId === 'P').length, 1);
  // 模型自主接话动作也有独立 actionId/journal 回执，且刷新保持
  assert.ok(done.actionId);
  assert.ok(done.paymentId.includes('"group"'));
  const journal = await page.evaluate(() => JSON.parse(localStorage.v21_chat_action_journal_v1 || '[]'));
  assert.ok(journal.some(j => j.conversationId === 'P' && j.type === 'packet' && j.status === 'succeeded'));
  await page.reload();
  await page.locator('#chatStream button.packet.opened').waitFor();
  const after = await getHistory();
  assert.equal(after.filter(m => m.type === 'packet').length, 1, '单回合只生成一张群红包，不重复');
  console.log('PASS R8 group proactive packet via followup');
});
