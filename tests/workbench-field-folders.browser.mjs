import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer(),browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});return r.continue();});
 const p=await ctx.newPage();p.setDefaultTimeout(30000);await p.goto(server.origin+'/theme-studio/theme-studio.html?workbench=1&panel=bubble');
 const folders=p.locator('.field-folder');await folders.first().waitFor();assert.equal(await folders.count(),3);assert.equal(await p.locator('.field-folder[open]').count(),1);
 const partner=folders.nth(1);await partner.locator('summary').tap();await partner.locator('input').first().waitFor();assert.equal(await p.locator('.field-folder[open]').count(),2);
 const edit=partner.locator('.wb-safe-value').first();await edit.scrollIntoViewIfNeeded();const old=await p.locator('#editor').evaluate(n=>n.scrollTop);await edit.fill('18');await edit.press('Enter');assert.equal(await p.locator('.field-folder[open]').count(),2);assert.ok(Math.abs(await p.locator('#editor').evaluate(n=>n.scrollTop)-old)<5,'parameter edit keeps editor scroll position');
 await p.locator('[data-tab="list"]').tap();assert.equal(await p.locator('.field-folder[open]').count(),1,'new tab begins with first section only');await p.locator('[data-tab="bubble"]').tap();assert.equal(await p.locator('.field-folder[open]').count(),2,'old tab remembers open sections');
 await partner.locator('summary').tap();assert.equal(await p.locator('.field-folder[open]').count(),1);assert.equal(await partner.locator('input').first().isVisible(),false);
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 console.log('PASS studio folder organization, no auto collapse or jump, per-tab fold state, hidden controls',apple?'WebKit':'Chromium');await ctx.close();
}finally{await browser.close();await server.close();}
