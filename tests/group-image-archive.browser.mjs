import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer();
const browser=await (apple?webkit.launch({executablePath:process.env.WEBKIT_PATH}):chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
try{
 const context=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce',acceptDownloads:true});
 await context.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();const res=await r.fetch({maxRetries:2}),html=await res.text();return r.fulfill({response:res,body:html.replace(/<head\b[^>]*>/i,h=>h+'<meta name="mao-account-id" content="MAO-FOUNDER000001"><meta name="mao-account-role" content="super_admin"><script src="/shared/js/mao-account-scope.js"></script>')});});
 await context.addInitScript(()=>{if(localStorage.getItem('__group_image_archive_seed'))return;localStorage.setItem('__group_image_archive_seed','1');
  const r={id:'A',name:'真实成员甲'};localStorage.setItem('ai_custom_characters',JSON.stringify([r]));localStorage.setItem('myProfile',JSON.stringify({nickname:'本人'}));
  localStorage.setItem('phone_groups',JSON.stringify([{id:'group-a',name:'甲群',members:[r],userMembership:'joined',settings:{secretIdentity:true}},{id:'group-b',name:'乙群',members:[r],userMembership:'joined',settings:{}}]));
  const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aH0gAAAAASUVORK5CYII=';
  const image=(mid,more={})=>({mid,type:'image',role:'assistant',memberId:'A',photo:png,name:r.name,time:1,...more});
  const file={mid:'doc',type:'file',role:'user',file:{name:'真实文档.txt',kind:'TXT',size:4,created:true,text:'实际文档正文',url:'data:text/plain,real'}};
  localStorage.setItem('chat_history_group-a',JSON.stringify([image('a1'),image('hidden',{hiddenInV21:true}),image('private',{privateRoleId:'A'}),image('deleted',{deleted:true}),image('recalled',{recalled:true}),image('outside',{groupId:'group-b'}),image('offline',{mode:'date'}),image('unsafe',{photo:'https://example.invalid/private.jpg'}),file]));
  localStorage.setItem('chat_history_group-b',JSON.stringify([image('b1',{role:'user'})]));

 });
 const page=await context.newPage();page.setDefaultTimeout(15000);
 async function open(id,name){
  await page.goto(server.origin+'/chat/v21/r21.html?chat='+id+'&name='+encodeURIComponent(name)+'&type=group');
  await page.locator('#p-chat.active').waitFor();
  await page.waitForFunction(()=>MaoV21Chat.current()?.type==='group'&&window.__MAO_ACCOUNT_SCOPE__?.ready);
  await page.evaluate(()=>go('groupSettings'));
  await page.locator('#p-groupSettings.active').waitFor();
  const row=page.locator('#p-groupSettings .setting-row').filter({hasText:'群相册'});
  if(!await row.isVisible())await page.locator('#p-groupSettings .folder-head').filter({hasText:'归档'}).tap();
  await row.tap();
  await page.locator('#p-library.active').waitFor();
 }
 await open('group-a','甲群');
 const images=page.locator('#p-library [data-group-archive-image]');
 assert.equal(await images.count(),2);
 assert.deepEqual(await images.evaluateAll(r=>r.map(x=>x.dataset.groupArchiveImage)),['a1','unsafe']);
 assert.doesNotMatch(await page.locator('#p-library').innerText(),/真实成员甲|窗外的雪景|底层排版架构参考图/);
 await images.first().tap();
 await page.locator('#groupArchiveImage img').waitFor();
 assert.match(await page.locator('#groupArchiveImage img').getAttribute('src'),/^data:image\/png/);
 await page.evaluate(()=>closeOverlay());
 await images.last().tap();
 assert.match(await page.locator('#groupArchiveImage').innerText(),/图片暂不可读取/);
 assert.equal(await page.locator('#groupArchiveImage img').count(),0);
 await page.evaluate(()=>closeOverlay());
 await page.locator('#p-library [data-group-archive-document]').tap();
 await page.locator('#p-files.active').waitFor();
 await page.locator('#overlay.active').waitFor();
 assert.match(await page.locator('#overlay').innerText(),/实际文档正文/);
 await page.evaluate(()=>{closeOverlay();backPage()});
 await page.locator('#p-library.active').waitFor();
 await page.evaluate(()=>{const a=JSON.parse(localStorage.getItem('chat_history_group-a'));a[0].recalled=true;localStorage.setItem('chat_history_group-a',JSON.stringify(a));});
 await images.first().tap();
 assert.equal(await page.locator('#groupArchiveImage').isVisible(),false);
 assert.equal(await images.count(),1);
 await open('group-b','乙群');assert.equal(await images.count(),1);
 assert.equal(await images.first().getAttribute('data-group-archive-image'),'b1');
 assert.equal(await page.locator('#p-library [data-group-archive-document]').count(),0);
 // Plus must use the actual current group image sender, not a temporary sample upload.
 await page.locator('#p-library .nav button').last().tap();
 await page.locator('#groupArchiveAdd').waitFor();
 const chooserPromise=page.waitForEvent('filechooser');
 await page.locator('#groupArchiveAdd').tap();
 const chooser=await chooserPromise;
 await chooser.setFiles({name:'archive.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aH0gAAAAASUVORK5CYII=','base64')});
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('chat_history_group-b')).filter(m=>m.type==='image').length===2);
 await open('group-b','乙群');assert.equal(await images.count(),2);
 // The new record must have the actual durable asset. Remove only the test
 // fixture's small legacy mirror to exercise IndexedDB-backed album reads.
 const realMid=await page.evaluate(()=>{
   const rows=JSON.parse(localStorage.getItem('chat_history_group-b'));
   const m=rows.find(x=>x.type==='image'&&x.mid!=='b1');
   if(!m?.photoAssetId)return '';
   m.photo='';delete m.image;delete m.img;delete m.url;
   localStorage.setItem('chat_history_group-b',JSON.stringify(rows));
   return m.mid;
 });
 assert.ok(realMid,'actual media asset persisted');
 await page.reload();await page.locator('#p-chat.active').waitFor();
 await open('group-b','乙群');
 const real=page.locator('#p-library [data-group-archive-image]').filter({hasText:'本人'}).last();
 await real.tap();await page.locator('#groupArchiveImage img').waitFor();
 assert.match(await page.locator('#groupArchiveImage img').getAttribute('src'),/^data:image\//);
 await page.evaluate(()=>closeOverlay());
 // Hold the real read until the record becomes hidden, then release it.
 await page.evaluate(()=>{
   const old=MaoV21Chat.mediaDataUrl;
   MaoV21Chat.mediaDataUrl=async function(...args){const url=await old.apply(this,args);return new Promise(resolve=>{window.__releaseAlbumRead=()=>resolve(url);});};
 });
 await real.tap();await page.waitForFunction(()=>typeof window.__releaseAlbumRead==='function');
 await page.evaluate(mid=>{const a=JSON.parse(localStorage.getItem('chat_history_group-b'));a.find(r=>r.mid===mid).hiddenInV21=true;localStorage.setItem('chat_history_group-b',JSON.stringify(a));window.__releaseAlbumRead();},realMid);
 await page.waitForFunction(()=>document.querySelectorAll('#p-library [data-group-archive-image]').length===1);
 assert.equal(await page.locator('#overlay.active #groupArchiveImage').count(),0);
 await page.evaluate(()=>{const g=JSON.parse(localStorage.getItem('phone_groups'));g[1].userMembership='left';localStorage.setItem('phone_groups',JSON.stringify(g));});
 await images.first().tap();assert.equal(await images.count(),0);
 assert.equal(await page.locator('#p-library .nav button').last().isDisabled(),true);
 console.log('PASS actual group album, hidden/private/recalled/deleted filtering, source validation, existing file archive, real photo sender, membership and group isolation',apple?'WebKit':'Chromium');
 await context.close();
}finally{await browser.close();await server.close();}
