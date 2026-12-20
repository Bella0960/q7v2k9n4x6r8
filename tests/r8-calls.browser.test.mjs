import assert from 'node:assert/strict';
import { withChat } from './helpers/r8-chat.mjs';
for (const kind of ['voice','video']) {
  await withChat(['听到了。'], async ({page,requests,send}) => {
    const speech = [];
    await page.route('**/v1/t2a_v2?*', route => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}});
      speech.push(route.request().postDataJSON());
      return route.fulfill({status:503,headers:{'Access-Control-Allow-Origin':'*'},json:{}});
    });
    await page.evaluate(kind=>{
      localStorage.minimax_tts_config=JSON.stringify({enabled:true,apiKey:'synthetic',groupId:'mock'});
      localStorage.chat_voice_id_A='voice_A';
      localStorage.call_ai_initiate='true';
      localStorage.call_dnd='false';
      if(kind==='video') localStorage.chat_stream_A='0';
    },kind);
    await send(kind==='voice'?'给我打语音电话':'给我打视频电话');
    await page.waitForURL('**/'+kind+'-call.html?**',{timeout:12000});
    assert.equal(requests.length,0, '明确来电不依赖模型请求');
    await page.locator('#incomingAccept').click();
    await page.locator('#callInput').fill('听得到吗');
    await page.locator('#callInput').press('Enter');
    await page.locator('#callMsgs p.them').waitFor({timeout:8000});
    assert.equal(await page.locator('#callMsgs p.them').innerText(),'听到了。');
    assert.match(requests[0].raw,/CHARACTER_PERSONA_ALPHA/);
    assert.match(requests[0].raw,/USER_PERSONA_ALPHA_UNIQUE/);
    assert.match(requests[0].raw,/听得到吗/);
    await page.getByText('语音播放失败，已保留文字',{exact:true}).waitFor();
    assert.equal(speech.length,1);
    assert.equal(speech[0].text,'听到了。');
    assert.equal(speech[0].voice_setting.voice_id,'voice_A');
    await page.locator('#callHangup').click();
    await page.waitForURL('**/r21.html?**');
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.chat_history_A).at(-1).call.connected),true);
  });
}
