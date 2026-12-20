import assert from 'node:assert/strict';
import { withChatExt } from './helpers/r8-chat-ext.mjs';

await withChatExt({ responses: [JSON.stringify({ type: 'packet', amount: 8.88, text: '早安' }), JSON.stringify({ type: 'transfer', amount: 5.2, text: '午饭' })], defaultTextSnow: false }, async ({ page, send }) => {
  await send('给我发个红包');
  await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A || '[]').some(m => m.type === 'packet' && m.role === 'assistant'));
  let packet = page.locator('#chatStream button.packet.receive').first();
  await packet.waitFor();
  assert.match(await packet.innerText(), /FROM: 林深/);
  assert.doesNotMatch(await packet.innerText(), /UNA|Aki|Amber/);

  await send('给我转账5.2');
  await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A || '[]').some(m => m.type === 'transfer' && m.role === 'assistant'));
  const transfer = page.locator('#chatStream button.packet.transfer').first();
  assert.match(await transfer.innerText(), /FROM: 林深/);
  assert.match(await transfer.innerText(), /TO: 甲昵称/);
  assert.doesNotMatch(await transfer.innerText(), /UNA|Aki|Amber/);

  // 用户通过原有红包入口发送：记录用户发送时的身份快照，组件不显示 UNA
  await page.locator('#plusBtn').click();
  await page.locator('#matrixGrid button').filter({ hasText: 'RED PACKET' }).click();
  await page.locator('#moneyAmount').fill('12.34');
  await page.locator('#r4MoneyNote').fill('给你');
  await page.locator('#overlay button').filter({ hasText: '[ SEND ]' }).click();
  await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A || '[]').some(m => m.type === 'packet' && m.role === 'user'));
  const userPacket = page.locator('#chatStream button.packet').filter({ hasText: '甲昵称' }).last();
  await userPacket.waitFor();
  assert.match(await userPacket.innerText(), /FROM: 甲昵称/);
  assert.doesNotMatch(await userPacket.innerText(), /UNA|Aki|Amber/);
  const hist = await page.evaluate(() => JSON.parse(localStorage.chat_history_A || '[]'));
  assert.equal(hist.find(m => m.type === 'packet' && m.role === 'user').senderName, '甲昵称');
  assert.equal(hist.find(m => m.type === 'packet' && m.role === 'assistant').senderName, '林深');
  assert.equal(hist.find(m => m.type === 'transfer' && m.role === 'assistant').recipientName, '甲昵称');

  // 修改当前昵称后，历史消息仍保留发送时的原始身份归属
  await page.evaluate(() => {
    const profile = JSON.parse(localStorage.myProfile || '{}');
    profile.nickname = '新昵称'; profile.name = '新昵称';
    localStorage.myProfile = JSON.stringify(profile);
    const masks = JSON.parse(localStorage.user_masks || '[]').map(m => m.id === 'mask_a' ? { ...m, nickname: '新昵称', name: '新昵称' } : m);
    localStorage.user_masks = JSON.stringify(masks);
  });
  await page.reload();
  await page.locator('#p-chat.active').waitFor();
  await page.locator('#chatStream button.packet').first().waitFor();
  const allText = await page.locator('#chatStream').innerText();
  assert.doesNotMatch(allText, /FROM:\s*(UNA|Aki|Amber)/);
  assert.doesNotMatch(allText, /TO:\s*(UNA|Aki|Amber)/);
  assert.match(allText, /FROM: 甲昵称/);
  assert.match(allText, /FROM: 林深/);
  const after = await page.evaluate(() => JSON.parse(localStorage.chat_history_A || '[]'));
  assert.equal(after.find(m => m.type === 'packet' && m.role === 'user').senderName, '甲昵称');
  assert.equal(after.find(m => m.type === 'transfer' && m.role === 'assistant').recipientName, '甲昵称');
});
