import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

for(const [name,engine] of [['chromium',chromium],['webkit',webkit]])test('direct avatar-frame CSS in real workbench and local-image isolation: '+name,{timeout:120000},async()=>{
 const server=await startPwaBuiltServer();let browser;
 try{
  browser=await engine.launch(name==='chromium'?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}:{});
  const ctx=await browser.newContext({...devices[name==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce',acceptDownloads:true});
  const p=await ctx.newPage(),account='MAO-AAAAAAAAAAAA',role='frame-alpha',other='frame-beta',seed={ai_custom_characters:JSON.stringify([{id:role,name:'头像甲'},{id:other,name:'头像乙'}])};
  await p.route('**/*',async r=>{const u=new URL(r.request().url());if(['data:','blob:'].includes(u.protocol))return r.continue();if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();const resp=await r.fetch({maxRetries:2}),html=await resp.text(),tags='<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script><script>(function(){var seed='+JSON.stringify(seed)+';for(var k in seed)if(localStorage.getItem(k)===null)localStorage.setItem(k,seed[k]);})();</script>';const injected=html.replace(/<head\b[^>]*>/i,h=>h+tags);assert.notEqual(injected,html);return r.fulfill({response:resp,body:injected});});
  await p.goto(server.origin+'/theme-studio/message-cards.html?workbench=1&from=workspace&kind=myAvatarFrame');
  await p.waitForFunction(a=>window.__MAO_ACCOUNT_SCOPE__?.ready===true&&window.__MAO_ACCOUNT_SCOPE__.accountId===a&&window.MaoMessageCardExchange?.supportsCSS('myAvatarFrame'),account);
  await p.locator('#cardScope').selectOption('role:'+role);
  if(!await p.locator('#cardBasicSection').evaluate(e=>e.open))await p.locator('#cardBasicSection summary').tap();
  const samples=JSON.parse(readFileSync(new URL('./fixtures/animated-beauty-fixtures.json',import.meta.url),'utf8'));
  const chooser=p.waitForEvent('filechooser');await p.locator('#card-upload-image').tap();await(await chooser).setFiles({name:'local-frame.png',mimeType:'image/png',buffer:Buffer.from(samples.png,'base64')});
  await p.waitForFunction(()=>document.getElementById('cardStatus').textContent.includes('图片已进入草稿'));
  if(!await p.locator('#cardExchange').evaluate(e=>e.open))await p.locator('#cardExchange summary').tap();
  await p.locator('#cardCodeReadCSS').tap();
  const css=await p.locator('#cardCode').inputValue();
  assert.match(css,/data-mao-frame-kind="myAvatarFrame"/);
  assert.doesNotMatch(css,/as_[A-Z2-7]{32}|data:image|frame-alpha|MAO-AAAA/);
  const changed=css.replace(/--mao-avatar-shape: [^;]+;/,'--mao-avatar-shape: square;').replace(/--mao-frame-scale: [^;]+;/,'--mao-frame-scale: 135%;').replace(/--mao-frame-width: [^;]+;/,'--mao-frame-width: 3px;').replace(/--mao-frame-color: [^;]+;/,'--mao-frame-color: #B489A2;');
  await p.locator('#cardCode').fill(changed);
  await p.waitForFunction(()=>document.getElementById('card-edit-imageScale').value==='135');
  assert.equal(await p.locator('#card-edit-avatarShape').inputValue(),'square');
  assert.equal(await p.locator('#cardSample .mao-decor-preview').evaluate(e=>getComputedStyle(e).borderTopWidth),'3px');
  assert.equal(await p.locator('#cardSample .mao-decor-preview').evaluate(e=>getComputedStyle(e).borderTopColor),'rgb(180, 137, 162)');
  assert.equal(await p.evaluate(r=>MaoMessageCardStyle.entry('myAvatarFrame','role',r),role),null,'typed CSS updates only draft');
  const download=p.waitForEvent('download');await p.locator('#cardCodeExportCSS').tap();const file=await download;
  assert.equal(file.suggestedFilename(),'mao-frame-myAvatarFrame.css');
  const downloaded=readFileSync(await file.path(),'utf8');assert.match(downloaded,/--mao-frame-scale: 135%/);
  await p.locator('#cardApply').tap();
  const saved=await p.evaluate(r=>MaoMessageCardStyle.resolve('myAvatarFrame','role',r),role);
  assert.equal(saved.imageScale,135);assert.equal(saved.avatarShape,'square');assert.match(saved.image,/^as_[A-Z2-7]{32}$/);
  assert.equal(await p.evaluate(r=>MaoMessageCardStyle.resolve('myAvatarFrame','role',r),other),null);
  await p.locator('[data-decoration-kind="partnerAvatarFrame"]').tap();
  if(!await p.locator('#cardExchange').evaluate(e=>e.open))await p.locator('#cardExchange summary').tap();
  await p.locator('#cardCodeReadCSS').tap();
  const partner=await p.locator('#cardCode').inputValue();assert.match(partner,/data-mao-frame-kind="partnerAvatarFrame"/);
  const pick=p.waitForEvent('filechooser');await p.locator('#cardCodeImport').tap();await(await pick).setFiles({name:'partner-frame.css',mimeType:'text/css',buffer:Buffer.from(partner.replace(/--mao-avatar-scale: [^;]+;/,'--mao-avatar-scale: 115%;'))});
  await p.waitForFunction(()=>document.getElementById('card-edit-avatarScale').value==='115');
  await p.locator('#cardApply').tap();
  assert.equal(await p.evaluate(r=>MaoMessageCardStyle.resolve('partnerAvatarFrame','role',r).avatarScale,role),115);
  assert.deepEqual(await p.evaluate(r=>MaoMessageCardStyle.resolve('myAvatarFrame','role',r),role),saved);
  for(const width of [360,375,390,393,412,430,600,768]){await p.setViewportSize({width,height:844});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'overflow at '+width);}
  await ctx.close();
 }finally{if(browser)await browser.close();await server.close();}
});