import assert from 'node:assert/strict';
import { withChat } from './helpers/r8-chat.mjs';
await withChat(['讨论转账和红包', JSON.stringify({type:'transfer',amount:520,text:'备注'}),JSON.stringify({type:'packet',amount:6.66,text:'祝福'})], async ({page,requests,send}) => {
  await send('聊聊转账');
  await page.getByText('讨论转账和红包',{exact:true}).first().waitFor();
  const cards = page.locator('#chatStream button.packet');
  assert.equal(await cards.count(),0);
  assert.match(requests[0].raw,/transfer/);
  for (const [index, prompt] of ['发转账','发红包'].entries()) {
    await send(prompt);
    const card = cards.nth(index);
    await card.waitFor();
    await card.dblclick();
    await page.waitForFunction(n => JSON.parse(localStorage.chat_history_A).filter(m=>m.opened).length===n,index+1);
    await page.getByText(index ? '我领取了林深的红包' : '我领取了林深的转账', { exact: true }).waitFor();
    await page.reload();
    await card.waitFor();
    assert.match(await card.getAttribute('class'),/opened/);
    await card.click();
    await page.reload();
    await card.waitFor();
    const wallet = await page.evaluate(()=>JSON.parse(localStorage.workData));
    assert.equal(wallet.balance,index ? 1526.66 : 1520);
    assert.equal(wallet.history.length,index+1);
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.finance_records).length),index+1);
  }
});
