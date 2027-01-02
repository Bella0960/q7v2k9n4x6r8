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
 for(const [name,selector] of [['diary','#newEntryBtn'],['forum','.nav-item[data-page=discover]'],['encounter','#swapButton']]){
  await p.goto(server.origin+'/'+name+'/'+name+'.html');
  const button=p.locator(selector);
  await button.waitFor();
  const gap=()=>button.evaluate(el=>innerHeight-el.getBoundingClientRect().bottom);
  console.log(name,await gap());
  assert.ok(await gap()>=26);
  await p.evaluate(()=>document.documentElement.style.setProperty('--mao-safe-bottom','34px'));
  assert.ok(await gap()>=34);
  if(name==="forum"){
   const back=p.locator("#backButton");
   const top=()=>back.evaluate(el=>el.getBoundingClientRect().top);
   const original=await top();
   await p.evaluate(()=>document.documentElement.style.setProperty("--mao-safe-top","59px"));
   assert.equal(await top(),original+59);
  }
  const before=await p.locator('body').innerText();
  await button.tap();
  await p.waitForFunction(before=>document.body.innerText!==before,before);
  if(name==='diary')await p.locator('#editorHeading').waitFor();
 }
}finally{await browser.close();await server.close()}
