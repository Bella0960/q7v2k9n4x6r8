import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const apple = process.env.ENGINE === 'webkit';
const browser = await (apple ? webkit : chromium).launch();
const server = await startPwaBuiltServer({ root:'dist' });
try {
  for (const partial of ['', '先保留这句话']) {
    const page = await browser.newPage({...devices[apple ? 'iPhone 13' : 'Pixel 7'], serviceWorkers:'block'});
    page.setDefaultTimeout(12000);
    await page.route('**/*', route => new URL(route.request().url()).origin === server.origin ? route.continue() : route.abort());
    await page.addInitScript(() => {
      localStorage.ai_custom_characters = JSON.stringify([{id:'role1',name:'测试',persona:'测试',createdAt:1}]);
      const profile = {id:'fixture',name:'fixture',provider:'custom',baseUrl:'https://mock.invalid/v1',apiKey:'dummy',model:'fixture'};
      localStorage.api_profiles_v1 = JSON.stringify([profile]);
      localStorage.api_settings = JSON.stringify(profile);
      localStorage.api_active_profile = profile.id;
    });
    await page.goto(server.origin + '/chat/v21/r21.html?id=role1&type=role');
    await page.waitForFunction(() => window.MaoV21Chat?.current?.()?.id === 'role1');
    await page.evaluate(preview => {
      window.notices = [];
      window.toast = message => notices.push(message);
      window.requests = 0;
      const mock = ({signal,onPaint}) => new Promise(resolve => {
        requests++;
        window.requestSignal = signal;
        if (preview) onPaint(preview);
        window.resolveLate = () => {
          onPaint('迟到内容');
          resolve({ok:true,text:'迟到内容'});
        };
      });
      window.MAOMAOChatService = {...window.MAOMAOChatService, sendTurn:mock, sendTurnStream:mock};
    }, partial);
    const input = page.locator('#messageInput');
    const control = page.locator('#p-chat .send-pair .send');
    await input.fill('您好');
    await control.tap();
    await page.waitForFunction(() => window.resolveLate && MaoV21Chat.isGenerating());
    assert.equal(await control.innerText(), 'STOP');
    assert.equal(await input.inputValue(), '');
    await control.tap();
    assert.equal(await page.evaluate(() => requestSignal.aborted), true);
    await input.fill('下一条草稿');
    await page.evaluate(() => resolveLate());
    await page.waitForFunction(() => !MaoV21Chat.isBusy());
    assert.equal(await control.innerText(), 'SEND');
    assert.equal(await input.inputValue(), '下一条草稿');
    const state = await page.evaluate(() => ({requests,notices,history:JSON.parse(localStorage.chat_history_role1)}));
    assert.equal(state.requests, 1);
    assert.deepEqual(state.notices, ['已停止生成']);
    assert.deepEqual(state.history.map(m=>m.text), ['您好',partial].filter(Boolean));
    assert.ok(!state.history.some(m=>m.sendFailed));
    console.log('PASS', browser.browserType().name(), 'partial', !!partial);
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
