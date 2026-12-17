import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
import assert from 'node:assert/strict';
const server=await startPwaBuiltServer(),browser=await chromium.launch();
try {
 const p=await browser.newPage({serviceWorkers:'block'});
 p.setDefaultTimeout(4500);
 p.on('dialog',d=>d.accept());
 await p.goto(server.origin+'/settings/settings.html');
 const download=async fn=>{
   const event=p.waitForEvent('download');
   await fn();
   return readFile(await (await event).path(),'utf8');
 };
 await p.evaluate(()=>{
   localStorage.api_settings=JSON.stringify({apiKey:'secret-probe'});
   localStorage.chat_history_aa=JSON.stringify([{text:'saved-message',role:'user'}]);
 });
 await p.locator('[data-idx="12"]').press('Shift+Enter');
 await p.locator('#holoOverlay .holo-item').first().click();
 const report=await download(()=>p.locator('#runtimeLogExport').click());
 assert.match(report,/ITEMS/);
 assert.doesNotMatch(report,/secret-probe|saved-message/);
 console.log('PASS summary');
 await p.keyboard.press('Escape');
 await p.locator('[data-idx="11"]').press('Shift+Enter');
 await p.locator('#holoOverlay .holo-item').first().click();
 await p.selectOption('#backupModuleSelect','chats');
 const data=await download(()=>p.click('#moduleBackupExport'));
 assert.match(data,/saved-message/);
 assert.doesNotMatch(data,/secret-probe/);
 await p.evaluate(()=>{localStorage.chat_history_aa='[]';localStorage.maomao_color_mode='dark'});
 await p.setInputFiles('#moduleRestoreInput',{name:'scope.json',mimeType:'application/json',buffer:Buffer.from(data)});
 await p.waitForFunction(()=>localStorage.chat_history_aa?.includes('saved-message'));
 assert.ok(await p.evaluate(()=>localStorage.maomao_color_mode==='dark'&&localStorage.api_settings.includes('secret-probe')));
 console.log('PASS scoped restore');
}finally{await browser.close();await server.close()}
