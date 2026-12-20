import assert from 'node:assert/strict';
import { withChat } from './helpers/r8-chat.mjs';
await withChat([],async ({page})=>{
  await page.locator('#plusBtn').tap();
  await page.locator('#matrixGrid [onclick="matrixAction(9)"]').tap();
  await page.locator('#moneyAmount').fill('12.34');
  await page.locator('#r4MoneyNote').fill('祝福');
  await page.locator('#overlay [onclick*="v21R4SendMoney"]').tap();
  await page.locator('#chatStream button.packet').waitFor();
  await page.reload();
  await page.locator('#chatStream button.packet').waitFor();
  const [card,wallet]=await page.evaluate(()=>[JSON.parse(localStorage.chat_history_A).at(-1),JSON.parse(localStorage.workData)]);
  assert.equal(card.role,'user');
  assert.equal(card.type,'packet');
  assert.equal(card.text,'祝福');
  assert.equal(card.amount,12.34);
  assert.equal(wallet.balance,987.66);
  assert.equal(wallet.history.length,1);
});
