import {chromium,webkit,devices} from 'playwright';
import assert from 'node:assert/strict';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const server=await startPwaBuiltServer({navigationAccountFixture:true});
const apple=process.env.ENGINE==='webkit';
const browser=await (apple?webkit:chromium).launch();
try{
 const c=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
 await c.route('**/*',r=>new URL(r.request().url()).origin===server.origin?r.continue():r.abort());
 const p=await c.newPage();
 p.setDefaultTimeout(7000);
 await p.goto(server.origin+'/chat/v21/home.html');
 await p.locator('#p-home .tabs button').last().tap();
 const me=p.locator('#p-me.active');
 await me.waitFor();
 assert.equal(await me.locator('.me-stats strong').last().innerText(),String(await me.locator('.archive-link').count()).padStart(2,'0'));
 await me.locator('.folder-head').first().tap();
 await me.locator('.setting-row').filter({hasText:'摇一摇'}).tap();
 await p.waitForURL('**/chat/shake/shake.html');
 await p.locator('#shakeStage').tap();
 await p.locator('#shakeResult.show').waitFor();
 await p.locator('#btnShakeAgain').tap();
 await p.locator('.shake-nav-back').tap();
 await me.waitFor();
}finally{await browser.close();await server.close()}
