import assert from 'node:assert/strict';
import { withChatExt } from './helpers/r8-chat-ext.mjs';

const responses = [
  '好的，转你。',
  '红包收好。',
  '一百块红包。',
  '位置发你。',
  '今天风很轻，想记下来。',
  '发你一张。',
  '接电话。',
  '给你打过来了。'
];

await withChatExt({ responses, callInitiate: false, callDnd: false }, async ({ page, requests, send }) => {
  const anyText = t => page.waitForFunction(text => JSON.parse(localStorage.chat_history_A || '[]').some(m => String(m.text || '').includes(text)), t);

  // 1) 用户只说普通自然语言、模型只返回普通文本：转账必须真实执行
  await send('给我转账520');
  await page.locator('#chatStream button.packet.transfer').waitFor();
  let transfer = page.locator('#chatStream button.packet.transfer').last();
  const firstPay = await page.evaluate(() => JSON.parse(localStorage.chat_history_A).find(m => m.type === 'transfer'));
  assert.equal(firstPay.amount, 520);
  assert.match(await transfer.innerText(), /FROM: 林深/);
  assert.match(await transfer.innerText(), /TO: 甲昵称/);
  assert.doesNotMatch(await transfer.innerText(), /UNA|Aki|Amber/);
  assert.match(requests[0].raw, /应用内动作协议 v2/);
  assert.match(requests[0].raw, /\\"type\\":\\"transfer\\"/);

  // 2) “给我发个红包”：没有金额时按明确请求的默认值 66.00 执行，不依赖模型 JSON
  await send('给我发个红包');
  await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A).some(m => m.type === 'packet' && m.amount === 66));
  await page.locator('#chatStream button.packet.receive').first().waitFor();

  // 3) “发个100块的红包给我”：金额来自自然语言
  await send('发个100块的红包给我');
  await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A).some(m => m.type === 'packet' && m.amount === 100));

  // 4) 位置特殊消息
  await send('给我发个位置');
  await page.locator('#chatStream .location-slip').waitFor();
  assert.match(await page.locator('#chatStream .location-slip').innerText(), /当前位置/);

  // 5) “去发一条朋友圈吧”：使用模型普通正文作为动态正文并真实写入正式 moments
  await send('去发一条朋友圈吧');
  await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A).some(m => m.type === 'momentShare'));
  const moments = await page.evaluate(() => JSON.parse(localStorage.moments || '[]'));
  assert.equal(moments.length, 1);
  assert.equal(moments[0].authorId, 'A');
  assert.equal(moments[0].author, '林深');
  assert.equal(moments[0].content, '今天风很轻，想记下来。');

  // 6) 未配置生图服务：“发张照片给我”必须明确失败，不得伪造图片或假成功
  await send('发张照片给我');
  await anyText('图片未执行');
  const afterPhoto = await page.evaluate(() => JSON.parse(localStorage.chat_history_A));
  assert.equal(afterPhoto.some(m => m.role === 'assistant' && m.type === 'image'), false);
  const photoReply = afterPhoto.slice(-4).find(m => m.role === 'assistant' && m.type !== 'sys' && String(m.text || '').includes('发你一张'));
  assert.equal(photoReply, undefined);
  assert.equal(await page.locator('#messageInput').inputValue(), '');

  // 7) 未开启“角色主动来电”时，明确请求仍触发真实来电页面
  await send('给我打电话');
  await page.waitForURL('**/voice-call.html?**', { timeout: 12000 });
  await page.locator('#incoming.active').waitFor();
  assert.match(await page.locator('#incomingName').innerText(), /林深/);
  await page.locator('#incomingDecline').click();
  await page.waitForURL('**/r21.html?**', { timeout: 8000 });
  await page.locator('#p-chat.active').waitFor();
  await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A || '[]').some(m => m.type === 'call'));

  // 8) “现在打给我”同样触发来电，不要求特殊命令
  await send('现在打给我');
  await page.waitForURL('**/voice-call.html?**', { timeout: 12000 });
  await page.locator('#incoming.active').waitFor();
  await page.locator('#incomingDecline').click();
  await page.waitForURL('**/r21.html?**', { timeout: 8000 });
  await page.locator('#p-chat.active').waitFor();
});
