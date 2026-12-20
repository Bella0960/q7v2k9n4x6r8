import assert from 'node:assert/strict';
import { withChat } from './helpers/r8-chat.mjs';
await withChat([],async ({page})=>{
  await page.evaluate(()=>{
    const groups=JSON.parse(localStorage.phone_groups);
    groups.push({...groups[0],id:'H',name:'另一个群'});
    localStorage.phone_groups=JSON.stringify(groups);
  });
  const open=async id=>{
    await page.goto(new URL('?chat='+id+'&type='+(id==='A'?'role':'group'),page.url()).href);
    await page.locator('#p-chat.active').waitFor();
  };
  await open('G');
  await page.locator('#p-chat header button',{hasText:'MENU'}).click();
  const panel=page.locator('#p-groupSettings.active');
  assert.equal(await panel.locator('.folder').count(),4);
  await panel.locator('.folder-head').filter({hasText:'群资料'}).click();
  await panel.locator('.folder-head').filter({hasText:'通知'}).click();
  const row=panel.locator('.setting-row').filter({hasText:'文字积雪'});
  await row.scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  const layout=()=>panel.evaluate(p=>[p.querySelector('.scroll').scrollTop,...Array.from(p.querySelectorAll('.folder'),el=>el.classList.contains('open'))]);
  const before=await layout();
  assert.deepEqual(before.slice(1),[false,true,false,false]);
  for(const expected of ['[ OFF ]','[ ON ]','[ OFF ]']) {
    await row.click();
    assert.deepEqual(await layout(),before);
    assert.equal(await row.locator('.value').textContent(),expected);
  }
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.phone_groups)[0].settings.textSnow),false);
  await page.reload();
  for(const id of ['G','H','A','G']) {
    await open(id);
    await page.waitForFunction(off=>document.querySelector('#p-chat .r7-snow')?.hidden===off,id==='G');
    assert.equal(await page.locator('#p-chat .r7-snow').count(),1);
  }
});
