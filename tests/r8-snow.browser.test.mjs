import assert from 'node:assert/strict';
import { withChat } from './helpers/r8-chat.mjs';
await withChat([], async ({page})=>{
  await page.evaluate(()=>window.go('chatSettings'));
  const panel=page.locator('#p-chatSettings.active');
  await panel.locator('.folder-head').filter({hasText:'基本设置'}).click();
  const row=panel.locator('.setting-row').filter({hasText:'文字积雪'});
  // An expanding drawer can push an initially visible row below the fold.
  // Finish the transition and Playwright's own auto-scroll before measuring.
  await row.evaluate(async el=>{
    const folder=el.closest('.folder');
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    await Promise.allSettled(folder.getAnimations({subtree:true})
      .filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished));
    el.scrollIntoView({block:'center',behavior:'instant'});
  });
  await row.click({trial:true});
  const state=()=>panel.evaluate(p=>[p.querySelector('.scroll').scrollTop,...Array.from(p.querySelectorAll('.folder'),el=>el.classList.contains('open'))]);
  const before=await state();
  assert.equal(before.filter(x=>x===true).length,2);
  for(let i=0;i<3;i++) {
    await row.click();
    assert.equal(await row.locator('.value').textContent(),i===1?'[ ON ]':'[ OFF ]');
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.v21_chat_settings_A).textSnow),i===1);
    assert.deepEqual(await state(),before);
  }
  await page.reload();
  await page.locator('#p-chat.active').waitFor();
  assert.equal(await page.locator('#p-chat .r7-snow').evaluate(el=>el.hidden),true);
});
