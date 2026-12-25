import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
for(const [name,engine] of [['chromium',chromium],['webkit',webkit]])test('each chat archive cover is directly editable and account scoped: '+name,{timeout:120000},async()=>{
 const server=await startPwaBuiltServer();let browser;
 try{
  browser=await engine.launch(name==='chromium'?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}:{});
  const ctx=await browser.newContext({...devices[name==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
  let account='MAO-AAAAAAAAAAAA';
  await ctx.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();const resp=await r.fetch({maxRetries:2}),tags='<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js?v=4&mao_rev='+server.release+'" data-mao-account-scope></script>';return r.fulfill({response:resp,body:(await resp.text()).replace(/<head\b[^>]*>/i,h=>h+tags)});});
  const p=await ctx.newPage(),url=server.origin+'/chat/v21/r21.html';p.setDefaultTimeout(20000);
  async function open(){
   await p.goto(url,{waitUntil:'domcontentloaded'});
   await p.waitForFunction(expected=>window.__MAO_ACCOUNT_SCOPE__?.ready===true&&window.__MAO_ACCOUNT_SCOPE__.accountId===expected,account);
   await p.waitForFunction(()=>typeof window.go==='function');
   await p.locator('#p-favorites .hero[role=button]').waitFor({state:'attached'});
   await p.locator('#p-blocked .hero[role=button]').waitFor({state:'attached'});
   await p.waitForFunction(()=>typeof window.v21ChooseArchiveCover==='function'&&typeof window.v21LoadArchiveCover==='function');
  }
  async function route(id){await p.evaluate(id=>window.go(id),id);await p.locator('#p-'+id+'.active').waitFor();}
  async function bg(id){return p.locator('#p-'+id+' .hero > .photo').evaluate(el=>el.style.backgroundImage);}
  async function choose(id,color){
   await route(id);
   const encoded=await p.evaluate(color=>{const c=document.createElement('canvas');c.width=24;c.height=12;const g=c.getContext('2d');g.fillStyle=color;g.fillRect(0,0,24,12);return c.toDataURL('image/png').split(',')[1]},color);
   const chooser=p.waitForEvent('filechooser');
   await p.locator('#p-'+id+' .hero').click();
   const file=await chooser;
   await file.setFiles({name:'cover.png',mimeType:'image/png',buffer:Buffer.from(encoded,'base64')});
   await p.waitForFunction(id=>document.querySelector('#p-'+id+' .hero>.photo').style.backgroundImage.includes('data:image/'),id);
   return bg(id);
  }
  await open();await route('favorites');const initFav=await bg('favorites');await route('blocked');const initBlocked=await bg('blocked');
  const fav=await choose('favorites','#d02030');assert.notEqual(fav,initFav);assert.equal(await bg('blocked'),initBlocked);
  const blocked=await choose('blocked','#209040');assert.notEqual(blocked,fav);assert.equal(await bg('favorites'),fav);
  await open();await route('favorites');await p.waitForFunction(v=>document.querySelector('#p-favorites .hero>.photo').style.backgroundImage===v,fav);
  await route('blocked');await p.waitForFunction(v=>document.querySelector('#p-blocked .hero>.photo').style.backgroundImage===v,blocked);
  account='MAO-BBBBBBBBBBBB';await open();await route('favorites');await p.waitForFunction(()=>!document.querySelector('#p-favorites .hero>.photo').style.backgroundImage.includes('data:image/'));
  await route('blocked');await p.waitForFunction(()=>!document.querySelector('#p-blocked .hero>.photo').style.backgroundImage.includes('data:image/'));
  await ctx.close();
 }finally{if(browser)await browser.close();await server.close()}
});