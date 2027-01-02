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
 for(const suffix of ['?workbench=1','']){
  await p.goto(server.origin+'/theme-studio/theme-studio.html'+suffix);
  const apply=p.locator('#applyButton');
  await apply.waitFor();
  const gap=()=>apply.evaluate(b=>innerHeight-b.getBoundingClientRect().bottom);
  assert.equal(await gap(),34);
  await p.evaluate(()=>document.documentElement.style.setProperty('--mao-safe-bottom','34px'));
  assert.equal(await gap(),42);
  await apply.tap();
  const enabled=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('maomao_theme_studio_v1'))?.enabled.list);
  assert.equal(await enabled(),true);
  await p.locator('#disableButton').tap();
  assert.equal(await enabled(),false);
  await p.reload();
  await apply.waitFor();
  assert.equal(await gap(),34);
  assert.equal(await enabled(),false);
 }
}finally{await browser.close();await server.close()}
