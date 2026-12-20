import assert from 'node:assert/strict';
import { withChatExt } from './helpers/r8-chat-ext.mjs';

const responses = [
  '给你点心意。刚才没有发出去。\n```json\n{"type":"transfer","amount":52.5,"text":"拿去买咖啡"}\n```',
  "{'type':'packet','amount':18.88,'text':'喝奶茶',}",
  '好的\n{"type":"transfer","amount":5,"text":"a"}\n{"type":"transfer","amount":5,"text":"b"}',
  '{"type":"transfer","amount":-3,"text":"bad"}',
  '正常回复。',
  '好。',
  '字面意思。',
  '没有。'
];

await withChatExt({ responses, defaultTextSnow: false }, async ({ page, send }) => {
  const countCards = () => page.locator('#chatStream button.packet').count();
  const countHistory = type => page.evaluate(t => JSON.parse(localStorage.chat_history_A || '[]').filter(m => m.type === t).length, type);
  const sendReady = async text => {
    await page.waitForFunction(() => window.MaoV21Chat?.isBusy && !window.MaoV21Chat.isBusy('A'));
    await send(text);
  };

  // 文本与结构化动作混合：执行动作、剥离 JSON；成功时过滤与事实冲突的“没发出去”
  await sendReady('今天有点累');
  await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A).some(m => m.type === 'transfer'));
  assert.equal(await countHistory('transfer'), 1);
  const transfer = await page.evaluate(() => JSON.parse(localStorage.chat_history_A).find(m => m.type === 'transfer'));
  assert.equal(transfer.amount, 52.5);
  assert.equal(transfer.senderName, '林深');
  const historyText = await page.evaluate(() => JSON.parse(localStorage.chat_history_A).filter(m => m.role === 'assistant').map(m => m.text || '').join('\n'));
  assert.match(historyText, /给你点心意。/);
  assert.doesNotMatch(historyText, /没发出去|\{"type"/);

  // 非标准 JSON：单引号 + 尾逗号
  await sendReady('有什么开心的事');
  await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A).some(m => m.type === 'packet' && m.amount === 18.88));
  assert.equal(await countHistory('packet'), 1);

  // 重复动作：只落一张卡，第二次标记 DUPLICATE_ACTION
  await sendReady('随便说点');
  await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A).some(m => m.type === 'transfer') && JSON.parse(localStorage.chat_history_A).some(m => m.text === '[ 转账未执行：已执行过 ]'));
  assert.equal(await countHistory('transfer'), 2); // 前一轮 52.5 + 本轮 5 只落一次
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.chat_history_A).filter(m => m.type === 'transfer' && m.amount === 5).length), 1);

  // 动作执行失败：不得卡死；显示克制失败提示，不生成卡片；GEN/SEND/输入框恢复
  await sendReady('说个秘密');
  await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A).some(m => String(m.text || '').includes('转账未执行：参数无效')));
  assert.equal(await countHistory('transfer'), 2);
  assert.equal(await page.locator('#messageInput').inputValue(), '');
  assert.equal(await page.locator('#p-chat .composer button.send').isDisabled(), false);
  assert.equal(await page.locator('#p-chat .composer button.gen').isDisabled(), false);
  await sendReady('继续');
  await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A).some(m => m.role === 'assistant' && m.text === '正常回复。'));
  assert.equal(await page.locator('#messageInput').inputValue(), '');

  // 否定、引用、历史询问：不得误触发动作
  const cardsBefore = await countCards();
  for (const [text, reply] of [['不要给我转账520', '好。'], ['“给我转账520”是什么意思？', '字面意思。'], ['上次你给我发红包了吗', '没有。']]) {
    await sendReady(text);
    await page.waitForFunction(r => JSON.parse(localStorage.chat_history_A).some(m => m.role === 'assistant' && m.text === r), reply);
  }
  assert.equal(await countCards(), cardsBefore);
  assert.equal(await countHistory('transfer'), 2);
  assert.equal(await countHistory('packet'), 1);
});

// 流式分片：每 2 个字符一切片，动作 JSON 必然跨多个分片
await withChatExt({ responses: ['{"type":"packet","amount":12.34,"text":"跨分片"}'], chunkSize: 2, defaultTextSnow: false }, async ({ page, requests, send }) => {
  await page.waitForFunction(() => window.MaoV21Chat?.isBusy && !window.MaoV21Chat.isBusy('A'));
  await send('说点什么');
  await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A).some(m => m.type === 'packet' && m.amount === 12.34));
  assert.match(requests[0].raw, /应用内动作协议 v2/);
  const stored = await page.evaluate(() => JSON.parse(localStorage.chat_history_A).find(m => m.type === 'packet'));
  assert.equal(stored.amount, 12.34);
  assert.equal(stored.senderName, '林深');
  assert.equal(stored.opened, false);
});
