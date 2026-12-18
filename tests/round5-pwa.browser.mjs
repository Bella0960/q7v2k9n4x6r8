import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const server=await startPwaBuiltServer();
const browser=await chromium.launch(process.env.EDGE_TEST?{channel:'msedge'}:{});
try {
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'allow'});
  const home=server.origin+'/index.html';
  const first=await context.newPage();
  await first.goto(home,{waitUntil:'domcontentloaded'});
  await first.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated',null,{timeout:45000});
  await first.evaluate(()=>{
    localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'qa-role',name:'测试角色'}]));
    localStorage.setItem('phone_current_contact','qa-role');
    localStorage.setItem('maoer_couple_profile_qa-role',JSON.stringify({nameA:'甲',nameB:'乙',startDate:'2024-01-01'}));
  });
  await first.close();
  for(const [id,index,path,back] of [
    ['settings',1,'settings/settings.html','.lp-title'],
    ['couple',1,'couple/couple.html','.nav button:first-child'],
    ['novelstudio',2,'novel/workshop.html','#novelDesktopReturn']
  ]){
    const page=await context.newPage();
    page.setDefaultTimeout(9000);
    await page.goto(home,{waitUntil:'domcontentloaded'});
    assert.equal(await page.evaluate(()=>navigator.serviceWorker.controller?.state),'activated');
    await page.locator('.page-dots .dot').nth(index).tap();
    await page.waitForTimeout(450);
    await page.locator('[data-drag="app_'+id+'"]').first().tap();
    await page.waitForURL(u=>u.pathname==='/'+path,{waitUntil:'domcontentloaded'});
    await page.locator(back).waitFor();
    await page.reload({waitUntil:'domcontentloaded'});
    if(id==='couple') assert.equal(await page.locator('#heroNameB').innerText(),'乙');
    if(id==='settings'){
      assert.equal(await page.locator('.lp-item').count(),13);
      for(let i=0;i<13;i++){
        await page.locator('.lp-item').nth(i).tap();
        const key=String(i+1).padStart(2,'0');
        await page.locator('[data-v9-page="'+key+'"] style').first().waitFor({state:'attached'});
        await page.waitForTimeout(950);
        await page.locator('#deckUi > #backBtn').tap();
        await page.waitForTimeout(950);
      }
    }
    await page.locator(back).tap();
    await page.waitForURL(u=>u.pathname==='/index.html'||u.pathname==='/',{waitUntil:'domcontentloaded'});
    console.log('PASS PWA controlled reopen and return',id);
    await page.close();
  }
} finally {await browser.close();await server.close()}
