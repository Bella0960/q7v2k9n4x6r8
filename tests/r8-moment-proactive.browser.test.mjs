import assert from 'node:assert/strict';
import { withChatExt } from './helpers/r8-chat-ext.mjs';

// 角色自然主动发圈：普通聊天未出现“发朋友圈”指令，模型按人设/生活语境输出 moment 动作，走正式发布服务。
const characters = [{ id: 'A', name: '林深', persona: 'PERSONA_PROACTIVE_MOMENT', createdAt: 1 }];
await withChatExt({
  characters,
  defaultTextSnow: false,
  extraSeed: { v21_chat_settings_A: { autoPost: true, moments: "开启" } },
  responses: [JSON.stringify({ type: 'moment', text: '山里的光落在肩上。', image: false })]
}, async ({ page, send, requests }) => {
  await send('今天山里光线真好');
  await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A || '[]').some(m => m.type === 'momentShare' && m.role === 'assistant'), null, { timeout: 8000 });
  const hist = await page.evaluate(() => JSON.parse(localStorage.chat_history_A || '[]'));
  const share = hist.find(m => m.type === 'momentShare');
  assert.equal(share.text, '山里的光落在肩上。');
  assert.ok(share.postId && share.actionId);
  const req = requests[0];
  const systemText = (req.body.messages || []).filter(m => m.role === 'system').map(m => m.content).join('\n');
  assert.match(systemText, /PERSONA_PROACTIVE_MOMENT/, '真实请求必须携带角色人设');
  // 朋友圈正式时间轴可见
  await page.goto(new URL('?page=moments', page.url()).href);
  await page.locator('#p-moments.active').waitFor();
  await page.waitForFunction(() => document.body.innerText.includes('山里的光落在肩上。'), null, { timeout: 6000 });
  const posts = await page.evaluate(() => {
    try { return JSON.parse(localStorage.moments || '[]'); } catch (_) { return []; }
  });
  assert.ok(posts.some(p => p && p.content === '山里的光落在肩上。' && String(p.authorId) === 'A'), '正式朋友圈数据作者归属角色 A');
  await page.reload();
  await page.locator('#p-moments.active').waitFor();
  await page.locator('#p-moments').getByText('山里的光落在肩上。', { exact: true }).waitFor();
  const hist2 = await page.evaluate(() => JSON.parse(localStorage.chat_history_A || '[]'));
  assert.ok(hist2.some(m => m.type === 'momentShare' && m.text === '山里的光落在肩上。'));
  console.log('PASS R8 proactive moment publication');
});
