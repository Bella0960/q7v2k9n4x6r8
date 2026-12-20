import assert from 'node:assert/strict';
import { withChat } from './helpers/r8-chat.mjs';
await withChat([JSON.stringify({type:'packet',amount:8.88,text:'新年快乐'})],async ({page,send,requests})=>{
  await page.evaluate(()=>{
    const groups=JSON.parse(localStorage.phone_groups);
    groups[0].settings.allowRoleActions=true;
    localStorage.phone_groups=JSON.stringify(groups);
  });
  await page.goto(new URL('?chat=G&type=group',page.url()).href);
  await page.locator('#p-chat.active').waitFor();
  await send('发个群红包');
  const card=page.locator('#chatStream button.packet');
  await card.waitFor();
  assert.match(requests[0].raw,/虚拟群红包/);
  await card.dblclick();
  await page.waitForFunction(()=>JSON.parse(localStorage.chat_history_G).some(m=>m.opened));
  await page.reload();
  await page.locator('#chatStream button.packet.opened').waitFor();
  const result=await page.evaluate(()=>[JSON.parse(localStorage.workData),JSON.parse(localStorage.chat_history_G),JSON.parse(localStorage.chat_history_A)]);
  assert.equal(result[0].balance,1008.88);
  assert.equal(result[0].history[0].conversationId,'G');
  assert.equal(result[1].find(m=>m.opened).memberId,'A');
  assert.deepEqual(result[2],[]);
});
