import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
import {test} from 'node:test';
for(const apple of [false,true])test('font stale save '+(apple?'webkit':'chromium'),async()=>{
const server=await startPwaBuiltServer(), browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
let account='MAO-SETTINGSA1227';
try {
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],reducedMotion:'reduce',serviceWorkers:'block'});
 await ctx.route('**/*',async r=>{
   const u=new URL(r.request().url()); if(u.origin!==server.origin)return r.abort();
   if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});
   if(r.request().resourceType()!=='document')return r.continue();
   const res=await r.fetch();
   return r.fulfill({response:res,body:(await res.text()).replace(/<head\b[^>]*>/i,head=>head+'<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/account/account-scope.js?v=2"></script><script src="/shared/js/mao-account-scope.js?mao_rev='+server.release+'"></script>')});
 });
 const p=await ctx.newPage(), errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(13000);
 const home='/settings/settings.html',open=(suffix='')=>p.goto(server.origin+home+suffix,{waitUntil:'domcontentloaded'});
 const root=p.locator('[data-v9-page="05"]'),el=sel=>root.locator(sel),panel=el("#fontsPage.active"),size=el("#fontsPage #fontSize");
 const w=await ctx.newPage();
 for(const tab of [p,w]){
   await tab.goto(server.origin+home);
   await tab.locator('.lp-item[data-idx="4"]').tap();
   await tab.locator('[data-v9-page="05"] [data-open="fontsPage"]').tap();
 }
 const other=w.locator('[data-v9-page="05"] #fontsPage.active');
 await other.locator('#fontSize').fill('22');
 await other.locator('[data-save-close]').tap();
 const saved=()=>p.evaluate(()=>localStorage.getItem('font_size_global'));
 assert.equal(await saved(),'22');
 await panel.locator('[data-save-close]').tap();
 assert.equal(await saved(),'22','stale editor must not overwrite the newer size');
 assert.equal(await panel.isVisible(),true);
 await panel.locator('[data-close]').tap();
 await el('[data-open="fontsPage"]').tap();
 assert.equal(await size.inputValue(),'22');
 await size.fill('17');await panel.locator('[data-save-close]').tap();
 assert.equal(await saved(),'17');
 assert.deepEqual(errors,[]);
}finally{await browser.close();await server.close();}
});
