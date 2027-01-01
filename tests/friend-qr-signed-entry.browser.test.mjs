import assert from 'node:assert/strict';
import test from 'node:test';
import {preview} from 'vite';
import {chromium,webkit} from 'playwright';
const owner='MAO-AAAAAAAAAAAA';
for(const [name,engine] of Object.entries({chromium,webkit}))test(`${name}: real signed scanner from add and sidebar, new probe blocks revoked session`,async(t)=>{
  const server=await preview({preview:{host:'127.0.0.1',port:0}});
  t.after(()=>new Promise(resolve=>server.httpServer.close(resolve)));
  const origin='http://127.0.0.1:'+server.httpServer.address().port;
  const browser=await engine.launch();
  t.after(()=>browser.close());
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block',reducedMotion:'reduce'});
  let active=true,probes=0,scannerVisits=0;
  try{
    await context.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin!==origin)return route.abort();
      if(url.pathname==='/api/accounts/me'){
        probes++;
        return route.fulfill({status:active?200:401,json:active?{ok:true,account:{id:owner,role:'user',status:'active',displayName:'验收'}}:{ok:false,error:{code:'LOGIN_REQUIRED'}}});
      }
      if(url.pathname.startsWith('/api/'))return route.fulfill({status:404,json:{ok:false}});
      if(url.pathname==='/chat/contacts/scan-friend.html')scannerVisits++;
      if(url.pathname.startsWith('/chat/')&&url.pathname.endsWith('.html')){
        const response=await route.fetch();
        return route.fulfill({response,body:(await response.text()).replace(/<head[^>]*>/i,h=>h+`<meta name="mao-account-id" content="${owner}"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>`)});
      }
      return route.continue();
    });
    const page=await context.newPage();
    page.setDefaultTimeout(15000);
    async function home(){await page.goto(origin+'/chat/v21/home.html');await page.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready && window.__MAO_ACCOUNT_SCOPE__.isCurrentMask?.());await page.locator('header.rootnav:visible .rootactions button').filter({hasText:'[ ADD ]'}).waitFor();}
    async function openAdd(){await page.locator('header.rootnav:visible .rootactions button').filter({hasText:'[ ADD ]'}).click();return page.locator('#overlay.active .add-option').filter({hasText:'SCAN QR'});}
    async function scanner(){await page.waitForURL('**/chat/contacts/scan-friend.html');await page.locator('#camera').waitFor();assert.equal(await page.locator('#scanStatus').textContent(),'点击打开相机开始扫描。');}
    await home();let prior=probes;await (await openAdd()).click();await scanner();assert.ok(probes>prior);assert.equal(scannerVisits,1);
    await page.locator('#back').click();await page.waitForURL('**/chat/v21/home.html');await page.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready);
    // Open the actual sidebar via its existing left-edge gesture.
    const phone=await page.locator('#phone').boundingBox();await page.mouse.move(phone.x+5,phone.y+180);await page.mouse.down();await page.mouse.move(phone.x+85,phone.y+180,{steps:8});await page.mouse.up();
    await page.locator('#drawer[aria-hidden="false"] .quick-fold summary').click();prior=probes;
    await page.locator('#drawer .q-row').filter({hasText:'SCAN QR'}).click();await scanner();assert.ok(probes>prior);assert.equal(scannerVisits,2);
    await home();const scan=await openAdd();active=false;prior=probes;await scan.click();
    await page.waitForFunction(()=>!location.pathname.includes('/chat/v21/')||!window.__MAO_ACCOUNT_SCOPE__?.ready);
    assert.ok(probes>prior);assert.equal(scannerVisits,2,'revoked session never opens scanner');
  }finally{await context.close();}
});
