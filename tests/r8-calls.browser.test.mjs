import assert from 'node:assert/strict';
import { withChat } from './helpers/r8-chat.mjs';
for (const kind of ['voice','video']) {
  await withChat([JSON.stringify({type:'call',call:{type:kind}}),'听到了。'], async ({page,requests,send}) => {
    await page.evaluate(kind=>{
      localStorage.call_ai_initiate='true';
      localStorage.call_dnd='false';
      if(kind==='video') localStorage.chat_stream_A='0';
    },kind);
    await send(kind==='voice'?'给我打语音电话':'给我打视频电话');
    await page.waitForURL('**/'+kind+'-call.html?**',{timeout:12000});
    await page.locator('#incomingAccept').click();
    await page.locator('#callInput').fill('听得到吗');
    await page.locator('#callInput').press('Enter');
    await page.locator('#callMsgs p.them').waitFor({timeout:8000});
    assert.equal(await page.locator('#callMsgs p.them').innerText(),'听到了。');
    assert.match(requests[1].raw,/CHARACTER_PERSONA_ALPHA/);
    assert.match(requests[1].raw,/USER_PERSONA_ALPHA_UNIQUE/);
    assert.match(requests[1].raw,/听得到吗/);
    await page.locator('#callHangup').click();
    await page.waitForURL('**/r21.html?**');
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.chat_history_A).at(-1).call.connected),true);
  });
}
