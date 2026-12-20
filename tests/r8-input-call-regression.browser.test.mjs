import assert from 'node:assert/strict';
import { withChatExt } from './helpers/r8-chat-ext.mjs';

// 一、输入框：发送清空、等待期间新输入不被误清、连续发送无重复、失败保留草稿、切会话不串写
const slowReply = async () => { await new Promise(r => setTimeout(r, 800)); return '慢回复。'; };
const characters = [
  { id: 'A', name: '林深', persona: 'CHARACTER_PERSONA_ALPHA', signature: '角色签名', createdAt: 1 },
  { id: 'B', name: '苏白', persona: 'CHARACTER_PERSONA_BETA', signature: '角色签名乙', createdAt: 1 }
];
await withChatExt({ characters, responses: [slowReply, '第二句回复。', '连续回复。', '重试成功。'], defaultTextSnow: false }, async ({ page }) => {
  const input = page.locator('#messageInput');
  const history = () => page.evaluate(() => JSON.parse(localStorage.chat_history_A || '[]'));
  const clickSend = () => page.locator('#p-chat .composer button.send').click();

  await input.fill('第一句');
  await clickSend();
  await page.waitForFunction(() => document.getElementById('messageInput').value === '');
  const duringGen = await history();
  assert.equal(duringGen.some(m => m.role === 'user' && m.text === '第一句'), true);
  assert.equal(duringGen.some(m => m.role === 'assistant' && m.text === '慢回复。'), false);

  // AI 正在生成时输入的新文字不能被发送完成回调清掉
  await input.fill('等待期间的新草稿');
  await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A || '[]').some(m => m.role === 'assistant' && m.text === '慢回复。'), null, { timeout: 8000 });
  await page.waitForTimeout(200);
  assert.equal(await input.inputValue(), '等待期间的新草稿');
  let hist = await history();
  assert.equal(hist.filter(m => m.role === 'user' && m.text === '第一句').length, 1);

  // 发送等待期间的新草稿后正常清空，不恢复旧文字、不重复
  await clickSend();
  await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A || '[]').some(m => m.role === 'assistant' && m.text === '第二句回复。'));
  assert.equal(await input.inputValue(), '');
  hist = await history();
  assert.equal(hist.filter(m => m.role === 'user' && m.text === '等待期间的新草稿').length, 1);
  assert.equal(hist.filter(m => m.role === 'user' && m.text === '第一句').length, 1);

  // 连续快速点击发送只落一条用户消息
  await input.fill('连续发送');
  await page.evaluate(() => { const b = document.querySelector('#p-chat .composer button.send'); b.click(); b.click(); });
  await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A || '[]').some(m => m.role === 'assistant' && m.text === '连续回复。'));
  assert.equal(await input.inputValue(), '');
  hist = await history();
  assert.equal(hist.filter(m => m.role === 'user' && m.text === '连续发送').length, 1);

  // 持久化失败：保留尚未发送的草稿，不写入历史
  await page.evaluate(() => {
    const rt = window.MaoV21Chat;
    window.__r8OrigSendText = rt.sendText;
    rt.sendText = async () => ({ ok: false, code: 'SEND_FAILED' });
  });
  await input.fill('未发送草稿');
  await clickSend();
  await page.waitForTimeout(450);
  assert.equal(await input.inputValue(), '未发送草稿');
  hist = await history();
  assert.equal(hist.some(m => m.role === 'user' && m.text === '未发送草稿'), false);
  await page.evaluate(() => { window.MaoV21Chat.sendText = window.__r8OrigSendText; window.closeOverlay(); });
  await clickSend();
  await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A || '[]').some(m => m.role === 'assistant' && m.text === '重试成功。'));
  assert.equal(await input.inputValue(), '');
  assert.equal((await history()).filter(m => m.role === 'user' && m.text === '未发送草稿').length, 1);

  // 切换会话：A 的未发送草稿不能串到 B
  await input.fill('A的未发送草稿');
  await page.waitForTimeout(100);
  await page.goto(new URL('r21.html?chat=B&name=' + encodeURIComponent('苏白') + '&type=role', page.url()).href);
  await page.locator('#p-chat.active').waitFor();
  await page.waitForTimeout(400);
  assert.equal(await input.inputValue(), '');
  await input.fill('B的草稿');
  await page.reload();
  await page.locator('#p-chat.active').waitFor();
  await page.waitForTimeout(300);
  assert.equal(await input.inputValue(), 'B的草稿');
});

// 二、通话记录幂等：语音/视频/拒接/最小化恢复各只写一条，刷新不重复
await withChatExt({ responses: ['接电话。', '视频来啦。', '再打一次。'], defaultTextSnow: false }, async ({ page, send }) => {
  const getCalls = () => page.evaluate(() => JSON.parse(localStorage.chat_history_A || '[]').filter(m => m.type === 'call'));

  await send('给我打电话');
  await page.waitForURL('**/voice-call.html?**', { timeout: 12000 });
  await page.locator('#incomingAccept').click();
  await page.waitForFunction(() => window.__MAO_CALL_STATE__ && window.__MAO_CALL_STATE__().state === 'ONGOING');
  await page.locator('#callMin').click();
  await page.waitForURL('**/r21.html?**');
  await page.locator('.mao-call-minibar').waitFor();
  assert.match(await page.locator('.mao-call-minibar').innerText(), /林深\/语音|林深 \/ 语音|语音/);
  await page.locator('.mao-call-minibar .mc-resume').click();
  await page.waitForURL(u => u.pathname.endsWith('/voice-call.html') && u.searchParams.get('resume') === '1');
  await page.waitForFunction(() => window.__MAO_CALL_STATE__ && window.__MAO_CALL_STATE__().restored === true);
  await page.locator('#callHangup').click();
  await page.waitForURL('**/r21.html?**');
  await page.locator('#p-chat.active').waitFor();
  await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A || '[]').some(m => m.type === 'call'));
  let calls = await getCalls();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].call.type, 'voice');
  assert.equal(calls[0].call.connected, true);
  assert.equal(calls.filter(c => c.call.callId === calls[0].call.callId).length, 1);

  // 刷新后仍只有一条，不重复写
  await page.reload();
  await page.locator('#p-chat.active').waitFor();
  await page.waitForTimeout(250);
  calls = await getCalls();
  assert.equal(calls.length, 1);

  // 视频来电接听挂断：只写一条视频记录
  await send('我想跟你视频');
  await page.waitForURL('**/video-call.html?**', { timeout: 12000 });
  await page.locator('#incomingAccept').click();
  await page.waitForFunction(() => window.__MAO_CALL_STATE__ && window.__MAO_CALL_STATE__().state === 'ONGOING');
  await page.locator('#callHangup').click();
  await page.waitForURL('**/r21.html?**');
  await page.locator('#p-chat.active').waitFor();
  await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A || '[]').filter(m => m.type === 'call').length === 2);
  calls = await getCalls();
  assert.equal(calls.filter(c => c.call.type === 'video').length, 1);
  assert.equal(new Set(calls.map(c => c.call.callId)).size, 2);

  // 拒接也只写一条“已拒绝”记录
  await send('现在打给我');
  await page.waitForURL('**/voice-call.html?**', { timeout: 12000 });
  await page.locator('#incomingDecline').click();
  await page.waitForURL('**/r21.html?**');
  await page.locator('#p-chat.active').waitFor();
  await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A || '[]').filter(m => m.type === 'call').length === 3);
  calls = await getCalls();
  assert.equal(calls.length, 3);
  assert.equal(new Set(calls.map(c => c.call.callId)).size, 3);
  const rejected = calls.find(c => c.call.connected === false);
  assert.ok(rejected && /已拒绝|已取消/.test(rejected.call.text || ''));
  await page.reload();
  await page.locator('#p-chat.active').waitFor();
  await page.waitForTimeout(250);
  assert.equal((await getCalls()).length, 3);
});
