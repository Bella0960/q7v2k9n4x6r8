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
 for(const [width,height] of [[390,844],[768,1024],[844,390]]){
 await p.setViewportSize({width,height});
 await p.goto(server.origin+'/poster/poster.html');
 const back=p.locator('.top a');
 const base=await back.boundingBox();
 await p.evaluate(()=>{
   document.documentElement.style.setProperty('--mao-safe-top','59px');
   document.documentElement.style.setProperty('--mao-safe-bottom','34px');
 });
 const top=await back.boundingBox();
 await p.locator('.item').first().tap();
 await p.locator('.modal.open').waitFor();
 await p.waitForTimeout(330);
 const sheet=await p.locator('.sheet').boundingBox();
 console.log(base.y,top.y,sheet.y,p.viewportSize().height-sheet.y-sheet.height);
 assert.equal(base.y,width<=560?16:18);
 assert.equal(top.y,base.y+59);
 assert.ok(sheet.y>=70&&sheet.y+sheet.height<=height-45);
 await p.locator('#close').tap();
 await p.locator('.modal').waitFor({state:'hidden'});
 await back.tap();
 await p.waitForURL('**/index.html');
 }
}finally{await browser.close();await server.close()}
