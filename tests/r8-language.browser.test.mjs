import assert from 'node:assert/strict';
import { withChat } from './helpers/r8-chat.mjs';
await withChat(['今天调试 API。[中译:今天调试 API。]','Hello[中译:你好]\n\nBonjour\n\n안녕하세요','早安','您好'], async ({page,send,requests})=>{
  await send('请用中文');
  await page.waitForFunction(()=>JSON.parse(localStorage.chat_history_A).some(m=>m.role==='assistant'));
  assert.equal(await page.locator('#chatStream .r13-trans-box').count(),0);
  await send('说几种语言');
  await page.waitForFunction(()=>JSON.parse(localStorage.chat_history_A).filter(m=>m.translation).length===3,null,{timeout:15000});
  const rows=await page.evaluate(()=>JSON.parse(localStorage.chat_history_A).filter(m=>m.role==='assistant'));
  assert.equal(rows[0].translation,undefined);
  assert.equal(rows[1].translation,'你好');
  for (let i=2;i<4;i++) {
    const source=requests[i].body.messages.at(-1).content;
    assert.equal(rows.find(m=>m.text===source).translation,['早安','您好'][i-2]);
  }
  await page.reload();
  await page.locator('#chatStream .r13-trans-box').nth(2).waitFor();
  assert.equal(requests.length,4);
});
