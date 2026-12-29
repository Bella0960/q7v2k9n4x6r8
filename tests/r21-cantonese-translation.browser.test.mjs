import assert from 'node:assert/strict';
import {test} from 'node:test';
import {withChatExt} from './helpers/r8-chat-ext.mjs';

for (const engine of ['chromium','webkit']) test(engine+' automatic Cantonese and explicit dialect translation',{timeout:120000},async()=>{
  const cantonese='你喺邊度呀？我而家冇時間。';
  const mandarin='你在哪里呀？我现在没有时间。';
  const normal='今天我用 iPhone 写完记录了。';
  const converted='今日我用 iPhone 寫完紀錄喇。';
  await withChatExt({engine,responses:[cantonese,mandarin,normal,converted],defaultTextSnow:false},async({page,requests,send})=>{
    const classification=await page.evaluate(()=>{
      const rt=window.MaoV21Chat;
      return ['你食咗飯未呀？','我唔知佢喺邊度。','這是我的紀錄。','今天我在学习粤语。','今天用 iPhone 和 ChatGPT 写东西。','https://example.invalid/唔該','Hello'].map(t=>[rt.isCantoneseText(t),rt.needsChineseTranslation(t)]);
    });
    assert.deepEqual(classification,[[true,true],[true,true],[false,false],[false,false],[false,false],[false,false],[false,true]]);
    await send('先讲一句粤语');
    await page.waitForFunction(([src,target])=>JSON.parse(localStorage.chat_history_A||'[]').some(m=>m.text===src&&m.translation===target&&m.translationLanguage==='ZH'),[cantonese,mandarin],{timeout:15000});
    assert.equal(requests.length,2);
    assert.match(requests[1].body.messages[0].content,/粤语口语.*简体普通话/);
    assert.equal(await page.locator('#chatStream .r13-trans-box').count(),1);
    await page.reload();await page.locator('#p-chat.active').waitFor();
    await page.waitForTimeout(900);
    assert.equal(requests.length,2,'saved translation must not request again');
    await send('再用普通话说一句');
    await page.waitForFunction(text=>JSON.parse(localStorage.chat_history_A||'[]').some(m=>m.text===text),normal);
    await page.waitForTimeout(900);
    assert.equal(requests.length,3,'ordinary Mandarin must not auto-translate');
    const idx=await page.evaluate(text=>{
      const s=window.__MAO_V21_R21_STATE__||window.state;
      return s.messages[s.contact].findIndex(m=>m.text===text);
    },normal);
    assert.ok(idx>=0);
    await page.evaluate(i=>window.messageMenu(i),idx);
    await page.locator('#r12Menu').getByRole('button',{name:/翻译粤语/}).tap();
    await page.waitForFunction(([src,target])=>JSON.parse(localStorage.chat_history_A||'[]').some(m=>m.text===src&&m.translation===target&&m.translationLanguage==='YUE'),[normal,converted],{timeout:15000});
    assert.equal(requests.length,4);
    assert.match(requests[3].body.messages[0].content,/书面粤语/);
    assert.equal(await page.locator('#chatStream .r13-trans-box').count(),2);
    const same=await page.evaluate(t=>window.MaoV21Chat.translateText(t,'YUE'),cantonese);
    assert.equal(same.skipped,true);assert.equal(requests.length,4);
    await page.reload();await page.locator('#p-chat.active').waitFor();
    await page.waitForTimeout(900);
    assert.equal(requests.length,4);
    assert.equal(await page.locator('#chatStream .r13-trans-box').count(),2);
  });
});
