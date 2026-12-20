import assert from 'node:assert/strict';
import { withChat } from './helpers/r8-chat.mjs';
await withChat([], async ({page})=>{
  await page.evaluate(()=>window.go('chatSettings'));
  const panel=page.locator('#p-chatSettings.active');
  await panel.locator('.folder-head').filter({hasText:'基本设置'}).click();
  const row=panel.locator('.setting-row').filter({hasText:'文字积雪'});
  await row.scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  const state=()=>panel.evaluate(p=>[p.querySelector('.scroll').scrollTop,...Array.from(p.querySelectorAll('.folder'),el=>el.classList.contains('open'))]);
  const before=await state();
  assert.equal(before.filter(x=>x===true).length,2);
  for(let i=0;i<3;i++) {
    await row.click();
    assert.deepEqual(await state(),before);
  }
  await page.reload();
  await page.locator('#p-chat.active').waitFor();
  assert.equal(await page.locator('#p-chat .r7-snow').evaluate(el=>el.hidden),true);
});
