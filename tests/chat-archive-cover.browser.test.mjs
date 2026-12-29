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
  const p=await ctx.newPage(),url=server.origin+'/chat/v21/r21.html?page=me';p.setDefaultTimeout(20000);
  await p.route('**/*',async r=>{const u=new URL(r.request().url());if(['blob:','data:'].includes(u.protocol))return r.continue();if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();const resp=await r.fetch({maxRetries:2}),html=await resp.text(),tags='<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>';const injected=html.replace(/<head\b[^>]*>/i,h=>h+tags);assert.notEqual(injected,html,"account fixture must inject before page scripts");return r.fulfill({response:resp,body:injected});});
  async function open(){
   await p.bringToFront();await p.goto(url,{waitUntil:'domcontentloaded'});
   await p.waitForFunction(expected=>window.__MAO_ACCOUNT_SCOPE__?.ready===true&&window.__MAO_ACCOUNT_SCOPE__.accountId===expected,account);
   await p.waitForFunction(()=>typeof window.go==='function');
   await p.locator('#p-favorites .hero[role=button]').waitFor({state:'attached'});
   await p.locator('#p-blocked .hero[role=button]').waitFor({state:'attached'});
   await p.waitForFunction(()=>typeof window.v21ChooseArchiveCover==='function'&&typeof window.v21LoadArchiveCover==='function');
  }
  async function route(id){
   // The actual user-facing route is ME → 我的收藏/黑名单, not just a
   // synthetic click against a hidden page.
   if(!await p.locator('#p-me.active').isVisible()){
    const me=p.locator('.page.active .tabs button').filter({hasText:/^ME$/});
    if(await me.count())await me.tap();
    else await p.evaluate(()=>window.go('me',true));
   }
   await p.locator('#p-me.active').waitFor();
   await p.locator('#p-me .archive-link').filter({hasText:id==='favorites'?'我的收藏':'黑名单'}).tap();
   await p.locator('#p-'+id+'.active').waitFor();
   // Explicitly await the real persistence reader, not an immediately true
   // empty-background assertion while the IndexedDB promise is in flight.
   await p.evaluate(id=>window.v21LoadArchiveCover(id),id);
  }
  async function bg(id){return p.locator('#p-'+id+' .hero > .photo').evaluate(el=>el.style.backgroundImage);}
  async function choose(id,color){
   await route(id);
   const encoded=await p.evaluate(color=>{const c=document.createElement('canvas');c.width=24;c.height=12;const g=c.getContext('2d');g.fillStyle=color;g.fillRect(0,0,24,12);return c.toDataURL('image/png').split(',')[1]},color);
   const chooser=p.waitForEvent('filechooser');
   await p.locator('#p-'+id+' .hero[role=button]').tap();
   const file=await chooser;
   assert.equal(await file.element().getAttribute('id'),'v21ArchiveCoverInput');
   await file.setFiles({name:'cover.png',mimeType:'image/png',buffer:Buffer.from(encoded,'base64')});
   await p.waitForFunction(id=>document.querySelector('#p-'+id+' .hero>.photo').style.backgroundImage.includes('data:image/'),id);
   const rendered=await bg(id);const stored=await p.evaluate(id=>window.v21R4LoadBgValue('chat_archive_cover_'+id+'_'+encodeURIComponent(window.__MAO_ACCOUNT_SCOPE__.accountId)),id);assert.ok(stored.startsWith('data:image/'));assert.ok(rendered.includes(stored));return rendered;
  }
  await open();await route('favorites');const initFav=await bg('favorites');await route('blocked');const initBlocked=await bg('blocked');
  const fav=await choose('favorites','#d02030');assert.notEqual(fav,initFav);assert.equal(await bg('blocked'),initBlocked);
  // A canvas export can return the empty data URL without throwing.
  await p.evaluate(()=>{
    const original=HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL=function(type,...args){
      if(type!=='image/jpeg')return original.call(this,type,...args);
      HTMLCanvasElement.prototype.toDataURL=original;
      window.emptyExportSeen=true;
      return 'data:,';
    };
  });
  const picking=p.waitForEvent('filechooser');
  await p.locator('#p-favorites .hero[role=button]').tap();
  const png=await p.evaluate(()=>document.createElement('canvas').toDataURL().split(',')[1]);
  await (await picking).setFiles({name:'next.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
  await p.waitForFunction(()=>window.emptyExportSeen);
  await p.getByText('封面处理失败，已保留原图',{exact:true}).first().waitFor({state:'visible',timeout:3000});
  assert.equal(await p.evaluate(()=>localStorage.getItem("r4bg_chat_archive_cover_favorites_"+window.__MAO_ACCOUNT_SCOPE__.accountId)),null);
  assert.equal(await bg("favorites"),fav);
  await p.evaluate(()=>window.v21LoadArchiveCover('favorites'));
  const retained=await p.evaluate(()=>window.v21R4LoadBgValue('chat_archive_cover_favorites_'+encodeURIComponent(window.__MAO_ACCOUNT_SCOPE__.accountId)));
  assert.ok(retained.startsWith('data:image/')&&fav.includes(retained),'empty export must preserve the saved cover');
  assert.equal(await bg('favorites'),fav);
  const blocked=await choose('blocked','#209040');assert.notEqual(blocked,fav);assert.equal(await bg('favorites'),fav);
  await open();await route('favorites');await p.waitForFunction(v=>document.querySelector('#p-favorites .hero>.photo').style.backgroundImage===v,fav);
  await route('blocked');await p.waitForFunction(v=>document.querySelector('#p-blocked .hero>.photo').style.backgroundImage===v,blocked);
  account='MAO-BBBBBBBBBBBB';await open();await route('favorites');assert.equal(await bg('favorites'),initFav);
  await route('blocked');assert.equal(await bg('blocked'),initBlocked);
  const bFav=await choose('favorites','#3080d0');assert.notEqual(bFav,fav);assert.equal(await bg('blocked'),initBlocked);
  account='MAO-AAAAAAAAAAAA';await open();await route('favorites');assert.equal(await bg('favorites'),fav);
  await route('blocked');assert.equal(await bg('blocked'),blocked);
  account='MAO-BBBBBBBBBBBB';await open();await route('favorites');assert.equal(await bg('favorites'),bFav);
  await route('blocked');assert.equal(await bg('blocked'),initBlocked);
  await ctx.close();
 }finally{if(browser)await browser.close();await server.close()}
});