import {chromium,webkit,devices} from 'playwright';
import assert from 'node:assert/strict';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const server=await startPwaBuiltServer({navigationAccountFixture:false});
const apple=process.env.ENGINE==='webkit';
const browser=await (apple?webkit:chromium).launch();
try{
 const c=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
 await c.route('**/*',r=>new URL(r.request().url()).origin===server.origin?r.continue():r.abort());
 await c.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-TEST0000000001',role:'user',status:'active'}}}));
 const p=await c.newPage();
 p.setDefaultTimeout(6500);
 const messages=[];
 p.on('dialog',async d=>{messages.push(d.message());await d.accept()});
 await p.addInitScript(()=>{
   const original=Storage.prototype.setItem;
   window.fault='silent';
   Storage.prototype.setItem=function(k,v){
     if(/(sticker_libraries|sound_settings)$/.test(k)){
       if(window.fault==='silent')return;
       if(window.fault==='throw')throw new DOMException('full','QuotaExceededError');
     }
     return original.call(this,k,v);
   };
 });
 await p.goto(server.origin+'/settings/sound-settings.html');
 const row=p.locator('[data-event=receive]');
 for(const fault of ['silent','throw']){
   await p.evaluate(v=>window.fault=v,fault);
   await row.locator('[data-key=none]').tap();
   assert.match(messages.at(-1),/音效未保存/);
   assert.equal(await row.locator('.active').getAttribute('data-key'),'bubble');
 }
 await p.evaluate(()=>window.fault='');
 await row.locator('[data-key=none]').tap();
 await p.reload();
 assert.equal(await row.locator('.active').getAttribute('data-key'),'none');
 await p.goto(server.origin+'/chat/sticker/sticker-manager.html');
 await p.locator('#addBtn').tap();
 await p.locator('#libNameInput').fill('新表情');
 for(const fault of ['silent','throw']){
   await p.evaluate(v=>window.fault=v,fault);
   await p.locator('#libSaveBtn').tap();
   assert.match(messages.at(-1),/表情库未保存/);
   assert.equal(await p.locator('#libNameInput').inputValue(),'新表情');
   assert.ok(await p.locator('#libOverlay').evaluate(el=>el.classList.contains('is-show')));
 }
 await p.evaluate(()=>window.fault='');
 await p.locator('#libSaveBtn').tap();
 await p.reload();
 assert.equal(await p.evaluate(()=>JSON.parse(localStorage.sticker_libraries).filter(x=>x.name==='新表情').length),1);
 console.log('PASS',apple?'WebKit':'Chromium','sound and sticker write failure and recovery');
}finally{await browser.close();await server.close()}
