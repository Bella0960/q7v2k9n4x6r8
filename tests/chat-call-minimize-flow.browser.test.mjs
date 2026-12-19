// 第四轮通话完整链路：语音/视频通话 -> 最小化 -> 返回桌面通话条 -> 恢复通话 -> 再次最小化 -> 挂断。
// 验证会话快照、通话中文字消息、最小化条、挂断记录落盘与无页面异常。
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const server = await startPwaBuiltServer({ root: 'dist' });
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
  for (const type of ['voice', 'video']) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    await context.addInitScript(() => {
      localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'call-role', name: '林岚', avatar: '' }]));
      if (!localStorage.getItem('chat_history_call-role')) localStorage.setItem('chat_history_call-role', JSON.stringify([{ mid: 'call_seed', role: 'assistant', type: 'text', text: '在的', time: Date.now() }]));
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e.message).slice(0, 180)));
    const file = type === 'video' ? 'video-call.html' : 'voice-call.html';
    await page.goto(`${server.origin}/chat/call/${file}?id=call-role&name=%E6%9E%97%E5%B2%9A&type=${type}`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__MAO_CALL_STATE__ && window.__MAO_CALL_STATE__().state === 'ONGOING', null, { timeout: 8000 });
    await page.locator('#callInput').fill('听得到吗');
    await page.locator('#callForm').evaluate(f => f.requestSubmit());
    assert.equal(await page.locator('#callMsgs p.me').last().innerText(), '听得到吗');
    assert.equal(await page.locator('#callMsgs p').count(), 1, '原稿通话输入只本地追加，不伪造对方回复');

    await page.locator('#callMin').click();
    await page.waitForURL(u => u.pathname.endsWith('/chat/v21/r21.html'));
    await page.waitForSelector('.mao-call-minibar', { timeout: 5000 });
    assert.match(await page.locator('.mao-call-minibar').innerText(), /林岚/);
    const session = await page.evaluate(() => JSON.parse(localStorage.getItem('mao_call_session') || 'null'));
    assert.equal(session && session.roleId, 'call-role');
    assert.equal(session && session.type, type);

    // 返回桌面后通话条继续存在，并且可以从桌面恢复
    await page.goto(server.origin + '/index.html', { waitUntil: 'load' });
    await page.waitForSelector('.mao-call-minibar', { timeout: 5000 });
    assert.match(await page.locator('.mao-call-minibar').innerText(), /林岚/);
    await page.locator('.mao-call-minibar .mc-resume').click();
    await page.waitForURL(u => u.pathname.endsWith('/chat/call/' + file) && u.searchParams.get('resume') === '1');
    await page.waitForFunction(() => window.__MAO_CALL_STATE__ && window.__MAO_CALL_STATE__().restored === true, null, { timeout: 8000 });
    assert.equal(await page.locator('#callMsgs p.me').last().innerText(), '听得到吗');
    if (type === 'voice') assert.equal(await page.locator('#callAvatar').evaluate(el => el.classList.contains('moved')), true);

    // 再次最小化，从聊天通话条点挂断
    await page.locator('#callMin').click();
    await page.waitForURL(u => u.pathname.endsWith('/chat/v21/r21.html'));
    await page.waitForSelector('.mao-call-minibar .mc-end', { timeout: 5000 });
    await page.locator('.mao-call-minibar .mc-end').click();
    await page.waitForURL(u => u.pathname.endsWith('/chat/v21/r21.html') && u.searchParams.get('callReturn') === '1', { timeout: 8000 });
    await page.waitForFunction(() => !localStorage.getItem('mao_call_session'));
    const after = await page.evaluate(() => {
      const list = JSON.parse(localStorage.getItem('chat_history_call-role') || '[]');
      return { last: list[list.length - 1], count: list.length, bar: !!document.querySelector('.mao-call-minibar') };
    });
    assert.equal(after.bar, false);
    assert.equal(after.last && after.last.type, 'call');
    assert.equal(after.last && after.last.call && after.last.call.type, type);
    assert.match(String(after.last && after.last.call && after.last.call.text || ''), /通话时长/);
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log('PASS R4 chat call minimize and hangup flow');
} finally {
  await browser?.close();
  await server.close();
}