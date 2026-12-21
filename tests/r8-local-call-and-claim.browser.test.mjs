import assert from 'node:assert/strict';
import { withChat } from './helpers/r8-chat.mjs';

await withChat([], async ({ page, requests, send }) => {
  let providerAttempts = 0;
  await page.route('https://mock-maomao.test/v1/**', route => {
    providerAttempts++;
    return route.abort();
  });
  await page.evaluate(() => { localStorage.call_ai_initiate = 'false'; localStorage.call_dnd = 'false'; });
  await send('给我打电话');
  await page.waitForURL('**/voice-call.html?**', { timeout: 12000 });
  await page.locator('#incoming.active').waitFor();
  await page.locator('#incomingDecline').click();
  await page.waitForURL('**/r21.html?**');
  await page.locator('#p-chat.active').waitFor();
  await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A).some(m => m.type === 'call'));
  assert.equal(await page.getByText('[通话邀请]', { exact: true }).count(), 0);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.chat_history_A).filter(m => m.inviteId && m.type === 'text').length), 1);
  await send('给我打视频');
  await page.waitForURL('**/video-call.html?**', { timeout: 12000 });
  await page.locator('#incoming.active').waitFor();
  await page.locator('#incomingDecline').click();
  await page.waitForURL('**/r21.html?**');
  await page.locator('#p-chat.active').waitFor();
  await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A).filter(m => m.type === 'call').length === 2);
  await page.reload();
  await page.locator('#p-chat.active').waitFor();
  assert.equal(await page.getByText('[通话邀请]', { exact: true }).count(), 0);
  await page.evaluate(() => { localStorage.call_dnd = 'true'; });
  await send('给我打电话');
  await page.getByText('已开启通话免打扰，未发起来电', { exact: true }).waitFor();
  assert.equal(providerAttempts, 0);
  assert.equal(requests.length, 0);

  // Existing unclaimed outgoing packet, e.g. sent on the preceding QA version.
  await page.evaluate(() => {
    const history = JSON.parse(localStorage.chat_history_A || '[]');
    history.push({ mid: 'mid_prior_packet', role: 'user', senderId: 'user', type: 'packet',
      paymentId: 'outgoing_mid_prior_packet', amount: 520, shares: 1, remainingShares: 1,
      remainingAmount: 520, claims: [], packetStatus: '待领取', time: Date.now() });
    localStorage.chat_history_A = JSON.stringify(history);
  });
  await page.reload();
  await page.locator('#p-chat.active').waitFor();
  await page.getByRole('button', { name: '生成回复', exact: true }).click();
  await page.waitForFunction(()=>!MaoV21Chat.isBusy('A'));
  await page.reload();
  await page.locator('#p-chat.active').waitFor();
  const history = await page.evaluate(() => JSON.parse(localStorage.chat_history_A));
  const stillPending = history.find(m => m.mid === 'mid_prior_packet');
  assert.equal(stillPending.amount, 520);
  assert.equal(stillPending.remainingAmount, 520);
  assert.equal(stillPending.remainingShares, 1);
  assert.equal(stillPending.claims.length, 0);
  assert.equal(stillPending.opened, undefined);
  assert.equal(history.filter(m => m.text === '林深领取了我的红包').length, 0);
  assert.equal(providerAttempts, 1, 'GEN still invokes only the blocked synthetic transport, never auto-claims a legacy card');
});
