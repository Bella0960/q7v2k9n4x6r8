import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
for(const [name,engine] of [['chromium',chromium],['webkit',webkit]])test('encounter card retains old compact proportions and original operations: '+name,{timeout:110000},async()=>{
 const server=await startPwaBuiltServer();let browser;
 try{
  browser=await engine.launch(name==='chromium'?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}:{});const ctx=await browser.newContext({...devices[name==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
  const account='MAO-AAAAAAAAAAAA';
  await ctx.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();const resp=await r.fetch({maxRetries:2}),tags='<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/account/account-scope.js?v=2" data-mao-account-scope></script><script src="/shared/js/mao-account-scope.js?v=4&mao_rev='+server.release+'" data-mao-account-scope></script>';return r.fulfill({response:resp,body:(await resp.text()).replace(/<head\b[^>]*>/i,h=>h+tags)});});
  const page=await ctx.newPage();page.setDefaultTimeout(20000);await page.goto(server.origin+'/encounter/encounter.html');await page.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready===true&&document.querySelector('#frontCard .name'));
  for(const [width,height] of [[360,640],[375,667],[390,844],[393,852],[411,818],[411,920],[430,932],[600,960],[768,1024]]){
   await page.setViewportSize({width,height});
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   // Read actual layout after two animation frames, not the resize transition.
   const g=await page.evaluate(()=>{const r=s=>document.querySelector(s).getBoundingClientRect(),card=r('#frontCard'),deck=r('#deckArea'),back=r('.back-card'),pass=r('#passButton'),like=r('#likeButton'),swap=r('#swapButton'),foot=r('.card-footer'),phone=r('.phone');return {card:card.height,cardWidth:card.width,deckWidth:deck.width,cardTop:card.top,cardBottom:card.bottom,back:back.height,passTop:pass.top,passBottom:pass.bottom,likeBottom:like.bottom,swapBottom:swap.bottom,footBottom:foot.bottom,phoneBottom:phone.bottom,viewport:innerHeight,scrollHeight:document.documentElement.scrollHeight,scrollWidth:document.documentElement.scrollWidth,innerWidth};});
   assert.ok(g.card<=581,'original height limit');
    assert.ok(g.cardWidth<=g.deckWidth-61&&g.cardWidth>=g.deckWidth-63,'four pixel narrower on each side');
    assert.ok(g.footBottom<=g.cardBottom+1,'card content visible');
    assert.ok(g.passTop>=g.cardBottom-1&&g.passBottom<=g.phoneBottom+1&&g.likeBottom<=g.phoneBottom+1&&g.swapBottom<=g.phoneBottom+1,'all bottom actions within screen');
    assert.ok(g.scrollHeight<=g.viewport+1&&g.scrollWidth<=g.innerWidth+1,'no outer scrollbars');
    assert.ok(g.back<=g.card+30,'rear cards follow the original card, not viewport');
  }
  await page.setViewportSize({width:411,height:818});
  const before=await page.locator('#cardSequence').innerText();await page.locator('#passButton').click();await page.waitForFunction(old=>document.querySelector('#cardSequence').textContent!==old,before);await page.locator('#frontCard').click();await page.locator('#overlay.open').waitFor({state:'visible'});
  await page.locator('#sheet .close').click();await page.locator('#overlay.open').waitFor({state:'hidden'});
  await ctx.close();
 }finally{if(browser)await browser.close();await server.close()}
});
