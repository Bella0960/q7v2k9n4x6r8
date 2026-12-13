import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const server = await startPwaBuiltServer();
let browser;
try {
  browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  page.setDefaultTimeout(5000);
  await page.route('**/*', r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
  await page.addInitScript(()=>{
    if(localStorage.getItem('chat_blocked_ids')!==null) return;
    localStorage.setItem('chat_blocked_ids','["a",2]');
    localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'a',name:'<甲>'},{id:'2',name:'乙'}]));
    localStorage.setItem('chat_history_a','[{"text":"原记录"}]');
  });
  await page.goto(server.origin+'/profile/profile.html');
  await page.tap('#menuFavorites');
  assert.equal(await page.locator('#archiveFavorites nav a').count(),3);
  await page.tap('#archiveFavoritesBack');
  await page.tap('#archiveMeBlocked');
  const first=page.locator('#blockedRows button').first();
  assert.match(await first.innerText(),/<甲>/);
  page.once('dialog',d=>d.dismiss());
  await first.tap();
  assert.equal(await page.locator('#blockedRows button').count(),2);
  page.once('dialog',d=>d.accept());
  await first.tap();
  await page.reload();
  await page.tap('#archiveMeBlocked');
  assert.match(await first.innerText(),/乙/);
  assert.deepEqual(await page.evaluate(()=>[localStorage.chat_blocked_ids,localStorage.chat_history_a]),['[2]','[{"text":"原记录"}]']);
  await page.evaluate(()=>{window.__MAO_ACCOUNT_SCOPE__={accountId:'other',ready:true};});
  await first.tap();
  assert.equal(await page.evaluate(()=>localStorage.chat_blocked_ids),'[2]');
  await page.evaluate(()=>localStorage.setItem('chat_blocked_ids','{'));
  await page.reload();
  await page.tap('#archiveMeBlocked');
  assert.match(await page.innerText('#archiveBlocked [role=status]'),/读取失败/);
  assert.equal(await page.evaluate(()=>localStorage.chat_blocked_ids),'{');
  console.log('PASS cancel, unblock, reload, unchanged history, stale account and corrupt list');
} finally {
  await browser?.close();
  await server.close();
}
