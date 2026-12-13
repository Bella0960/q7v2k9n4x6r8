import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const server = await startPwaBuiltServer();
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'});
  page.setDefaultTimeout(6000);
  await page.route('**/*', r => r.request().url().startsWith(server.origin + '/') ? r.continue() : r.abort());
  await page.addInitScript(() => {
    if (localStorage.getItem('ai_custom_characters')) return;
    localStorage.setItem('ai_custom_characters', JSON.stringify([{id:'probe',name:'测试',createdAt:1}]));
    localStorage.setItem('chat_history_probe',JSON.stringify(['a','b'].map((turnId,i) =>
      ({mid:'mid'+i,role:'assistant',time:Date.now()+i,text:'消息'+i,turnId}))));
  });
  await page.goto(server.origin+'/chat/chat/chat-detail.html?id=probe');
  const entries = page.locator('.chat-heart-entry');
  await entries.last().waitFor();
  assert.equal(await entries.count(),2);
  await page.evaluate(() => {
    for (const [speakerId,turnId,text] of [['probe','a','匹配'],['other','b','不可见']]) {
      if (!window.ChatHeartPolicy.appendHearts(localStorage,{conversationId:'probe',speakerId,turnId},[text],Date.now()).ok)
        throw Error('seed');
    }
  });
  await entries.last().tap();
  const panel = page.locator('#heartContent');
  assert.equal(await panel.innerText(),'暂无心声记录。');
  await page.locator('#heartOverlay button').last().tap();
  await entries.first().tap();
  assert.equal(await panel.locator('.inner-voice').innerText(),'******');
  await panel.locator('.inner-voice').tap();
  assert.equal(await panel.innerText(),'匹配');
  await page.locator('#heartOverlay button').last().tap();
  console.log('PASS turn and speaker isolation');
  const box = await page.locator('.msg-row.received .msg-bubble').first().boundingBox();
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
  await page.mouse.down();
  await page.locator('#msgSheetOverlay.active').waitFor();
  await page.mouse.up();
  const menu = page.locator('#msgSheetList');
  assert.equal((await menu.boundingBox()).width,240);
  await menu.locator('[data-act="heart"]').tap();
  await panel.locator('.inner-voice').waitFor();
  await page.locator('#heartOverlay button').last().tap();
  console.log('PASS long press');
  await page.locator('#plus-action-btn').tap();
  await page.locator("#archiveV19Matrix summary").tap();
  await page.locator('[data-archive-action="voice-msg"]').tap();
  await page.fill('#vmText','语音文字测试');
  for(const value of ['0','1.5','61']){
    await page.fill('#r11VoiceSeconds',value);
    await page.tap('#vmSend');
    assert.match(await page.innerText('#r11VoiceError'),/整数/);
  }
  await page.fill('#r11VoiceSeconds','37');
  await page.tap('#vmSend');
  await page.locator('.voice-dur').waitFor();
  await page.reload();
  await page.locator('.voice-dur').waitFor();
  assert.equal(await page.innerText('.voice-dur'),'37"');
  assert.equal(await page.locator('.voice-dur').count(),1);
  assert.equal(await page.locator('.voice-transcript').isVisible(),false);
  await page.tap('.voice-note');
  assert.match(await page.innerText('.voice-transcript'),/语音文字测试/);
  await page.tap('.voice-note');
  assert.equal(await page.locator('.voice-transcript').isVisible(),false);
  console.log('PASS voice input, validation and reload');
} finally {
  await browser?.close();
  await server.close();
}
