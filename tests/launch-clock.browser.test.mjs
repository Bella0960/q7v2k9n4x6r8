import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium,webkit,devices} from 'playwright';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const A='MAO-AAAAAAAAAAAA',B='MAO-BBBBBBBBBBBB';
for(const [name,engine] of Object.entries({chromium,webkit}))test('real signed launch surface, local image selection and untouched desktop: '+name,{timeout:180000},async()=>{
 const sr=await startPwaBuiltServer(),apple=name==='webkit';
 const browser=await engine.launch({executablePath:apple?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH,...(!apple?{args:['--no-sandbox']}:{} )});
 try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},timezoneId:'Asia/Shanghai',serviceWorkers:'block',reducedMotion:'reduce'});const urls=[];
 async function actor(id,standalone=false){const p=await ctx.newPage();p.setDefaultTimeout(15000);
  if(standalone)await p.addInitScript(()=>Object.defineProperty(navigator,'standalone',{value:true,configurable:true}));
  await p.route('**/*',async r=>{const u=new URL(r.request().url());if(['data:','blob:'].includes(u.protocol))return r.continue();if(u.origin!==sr.origin)return r.abort();urls.push(u.pathname);
   if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id,role:'user',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});
   if(!u.pathname.endsWith('.html')&&u.pathname!=='/')return r.continue();const res=await r.fetch();const h=await res.text();
   return r.fulfill({response:res,body:h.replace(/<head\b[^>]*>/i,s=>s+'<meta name="mao-account-id" content="'+id+'"><meta name="mao-account-role" content="user"><script src="/account/account-scope.js?v=2" data-mao-account-scope></script><script src="/shared/js/mao-account-scope.js?v=4" data-mao-account-scope></script>')});
  });await p.bringToFront();return p;}
 const p=await actor(A),q=await actor(B),manifest=JSON.parse(await readFile('dist/manifest.json','utf8')),entry=new URL(manifest.start_url,sr.origin+'/manifest.json').href;
 const face=p.locator('#maoLaunchFace[open]'),button=face.getByRole('button',{name:'进入桌面'});
 const clock=async pg=>{await pg.bringToFront();await pg.goto(entry);await pg.locator('#maoLaunchFace[open]').waitFor();};
 await clock(p);
 const minimal=await readFile('dist/launch.html','utf8');assert.ok(Buffer.byteLength(minimal)<12000);assert.doesNotMatch(minimal,/font-loader|phone_api_monitor|chrome61-compat|homeScreen|launcher-cat/);
 const actual=await face.evaluate(f=>({time:f.querySelector('.ml-time').textContent,real:[new Date().getHours(),new Date().getMinutes()].map(n=>String(n).padStart(2,'0')).join(':'),date:f.querySelector('.ml-date').textContent,background:getComputedStyle(f).backgroundColor}));assert.equal(actual.time,actual.real);assert.match(actual.date,/月.*日.+星期/);assert.equal(actual.background,'rgb(255, 255, 255)');
 // Capture the actual system clock, not a hard-coded clock or imitation device chrome.
 for(const width of [375,390,430,600,768]){await p.setViewportSize({width,height:width>=600?1024:844});assert.ok(await face.evaluate(f=>{const a=f.querySelector('.ml-date').getBoundingClientRect(),b=f.querySelector('.ml-time').getBoundingClientRect(),c=f.querySelector('button').getBoundingClientRect();return a.bottom<=b.top+2&&b.bottom<c.top&&a.top>35&&c.bottom<=innerHeight&&f.getBoundingClientRect().width<=innerWidth+1;}));
  if(process.env.LAUNCH_SHOTS&&width===390){await mkdir(process.env.LAUNCH_SHOTS,{recursive:true});await p.screenshot({path:resolve(process.env.LAUNCH_SHOTS,name+'-390.png')});}
 }
 await p.setViewportSize({width:390,height:844});
 for(const [x,y] of [[190,360],[270,430],[90,430],[190,510]]){await clock(p);await p.mouse.move(190,430);await p.mouse.down();await p.mouse.move(x,y,{steps:3});await p.mouse.up();await p.waitForURL('**/index.html');await p.locator('#homeScreen').waitFor();}
 await clock(p);await button.tap();await p.waitForURL('**/index.html');await p.locator('[data-drag="app_theme_store"]').tap();await p.waitForURL('**/theme-store/theme-store.html');await p.goBack();await p.locator('#homeScreen').waitFor();assert.equal(await p.locator('#maoLaunchFace[open]').count(),0);
 await clock(p);await button.focus();await p.keyboard.press('Enter');await p.waitForURL('**/index.html');
 await p.goto(sr.origin+'/chat/v21/home.html');assert.equal(await p.locator('#maoLaunchFace').count(),0);
 const old=await actor(A,true);await old.goto(sr.origin+'/index.html');await old.waitForURL('**/launch.html');await old.getByRole('button',{name:'进入桌面'}).tap();await old.waitForURL('**/index.html');await old.reload();await old.locator('#homeScreen').waitFor();assert.equal(await old.locator('#maoLaunchFace').count(),0);await old.close();
 async function picker(pg){await pg.bringToFront();await pg.goto(sr.origin+'/theme-store/theme-store.html');await pg.locator('[data-category="categories"]').tap();const entry=pg.getByRole('button',{name:/锁屏壁纸/});assert.equal(await entry.count(),1);await entry.tap();await pg.locator('#sfLockFile:not(:disabled)').waitFor();}
 const upload={name:'private.png',mimeType:'image/png',buffer:await readFile('theme-store/builtins/pink-star/star.png')};
 await picker(p);const prevWall=await p.evaluate(()=>MAOMAOWallpaperStore.get());await p.locator('#sfLockFile').setInputFiles(upload);await p.locator('#sfLockPreview img').waitFor();await p.locator('.sf-close').tap();assert.equal(await p.evaluate(()=>MAOMAOWallpaperStore.readLockPicture()),'');
 await picker(p);await p.locator('#sfLockFile').setInputFiles({name:'not-a-png.png',mimeType:'image/png',buffer:Buffer.from('plaintext-is-not-an-image')});await p.locator('.sf-error').getByText('图片格式不匹配').waitFor();assert.equal(await p.locator('#sfLockSave').isDisabled(),true);
 await p.locator('#sfLockFile').setInputFiles(upload);await p.locator('#sfLockPreview img').waitFor();await p.locator('#sfLockSave').tap();await p.locator('.sf-overlay').waitFor({state:'detached'});const saved=await p.evaluate(()=>MAOMAOWallpaperStore.readLockPicture());assert.match(saved,/^data:image\//);assert.equal(await p.evaluate(()=>MAOMAOWallpaperStore.get()),prevWall);
 await clock(p);await p.locator('#maoLaunchFace[data-picture] .ml-paper').waitFor();assert.equal(await face.locator('img').getAttribute('src'),saved);await clock(q);assert.equal(await q.evaluate(()=>MAOMAOWallpaperStore.readLockPicture()),'');assert.equal(await q.locator('#maoLaunchFace img[src]').count(),0);
 // No implicit rebind or fallback on conflict, malformed data, or a failed IndexedDB transaction.
 await picker(p);const fail=await p.evaluate(async(saved)=>{const api=MAOMAOWallpaperStore;
  let conflict=false,bad=false,rejected=false;
  try{await api.saveLockPicture('','');}catch(e){conflict=String(e).includes('另一窗口');}
  try{await api.saveLockPicture(saved,'data:image/png;base64,AAAAAAAAAAAAAAAA');}catch(e){bad=true;}
  const original=IDBObjectStore.prototype.delete;IDBObjectStore.prototype.delete=function(key){if(String(key).startsWith('mao_lock_picture_v1|'))throw new DOMException('test capacity','QuotaExceededError');return original.call(this,key);};
  try{await api.saveLockPicture(saved,'');}catch(e){rejected=true;}finally{IDBObjectStore.prototype.delete=original;}
  return [conflict,bad,rejected,await api.readLockPicture()===saved];
 },saved);assert.deepEqual(fail,[true,true,true,true]);
 await p.locator('#sfLockClear').tap();assert.equal(await p.evaluate(()=>MAOMAOWallpaperStore.readLockPicture()),saved);await p.locator('#sfLockSave').tap();await p.locator('.sf-overlay').waitFor({state:'detached'});await clock(p);assert.equal(await p.evaluate(()=>MAOMAOWallpaperStore.readLockPicture()),'');
 assert.equal(await p.evaluate(()=>Array.from({length:localStorage.length},(_,i)=>localStorage.key(i)).some(k=>k&&k.includes('mao_lock_picture'))),false);
 await ctx.close();
 }finally{await browser.close();await sr.close();}
});
