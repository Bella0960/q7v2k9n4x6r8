import {chromium} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const o=process.env.R3_OUT;
const s=fs.readFileSync(process.env.SRC,'utf8'),a=JSON.parse(s.split('settingsPageSourceArchive')[1].split('>')[1].split('<')[0])['01'],h=Buffer.from(a.html_b64,'base64').toString(),file='settings/settings.html',t=fs.readFileSync(file,'utf8'),p=JSON.parse(t.split('  const PAGES = ')[1].split(';\n')[0])[0];
const extract=x=>h.split('<'+x+'>')[1].split('</'+x+'>')[0];
assert.equal(createHash('sha256').update(h).digest('hex'),a.sha256);
assert.equal(p.css,extract('style'));
assert.deepEqual(p.scripts,[extract('script')]);
assert.equal(p.body,extract('body').replace('<script>'+p.scripts[0]+'</script>','').trim());
const b=await chromium.launch(),server=await startPwaBuiltServer();
try {
for(const mode of ['browser','standalone']){
 await Promise.all([360,375,390,393,412,430].map(async width=>{
 const height=({360:740,375:812,390:844,393:852,412:915,430:932})[width];
 const page=await b.newPage({viewport:{width,height},isMobile:true,hasTouch:true,serviceWorkers:'block'});
 // Chromium CDP does not emulate display-mode. Exercise standalone JS and CSS branches only.
 if(mode==='standalone')await page.addInitScript(()=>{
   const native=window.matchMedia.bind(window);
   window.matchMedia=query=>native(query.replace(/\(display-mode:\s*standalone\)/g,'(min-width:0px)').replace(/\(display-mode:\s*browser\)/g,'(max-width:0px)'));
   Object.defineProperty(navigator,'standalone',{value:true});
 });
 page.setDefaultTimeout(8000);
 let signed=true;
 await page.route('**/*',async r=>{
   const u=new URL(r.request().url());
   if(u.protocol==='file:')return r.continue();
   if(u.origin!==server.origin)return r.abort();
   if(mode==='standalone'&&u.pathname.endsWith('.css')){
     const response=await r.fetch();
     await r.fulfill({response,body:(await response.text()).replace(/\(display-mode:\s*standalone\)/g,'(min-width:0px)').replace(/\(display-mode:\s*browser\)/g,'(max-width:0px)')});
     return;
   }
   if(!u.pathname.startsWith('/api/'))return r.continue();
   if(!signed)return r.fulfill({status:401,json:{ok:false,error:{message:'LOGIN_REQUIRED'}}});
   const data=u.pathname.endsWith('/me')?{account:{username:'Una.',id:'004-891',qqEmail:'una@example.invalid',qqEmailVerified:true}}:
     {currentSessionId:'here',devices:[{id:'other',label:'其他登录设备',lastSeenAt:1760000000000}],sessions:[{id:'here',current:true},{id:'old',lastUsedAt:1760000000000},{id:'expired',expired:true}]};
   return r.fulfill({json:{ok:true,...data}});
 });
 const path=o+'/'+mode+'-'+width;
 async function open(ref){
   await page.goto(ref?pathToFileURL(process.env.SRC).href:server.origin+'/settings/settings.html',{waitUntil:'domcontentloaded'});
   await page.locator('.lp-item[data-idx="0"]').tap();
   await page.waitForTimeout(1400);
   return ref?page.frameLocator('iframe[data-page="01"]'):page.locator('[data-v9-page="01"]');
 }
 const read=host=>host.locator('.page').evaluate(main=>Array.from(main.querySelectorAll('*')).filter(e=>e.getBoundingClientRect().height).map(e=>{
   const r=e.getBoundingClientRect(),s=getComputedStyle(e);
   return [e.tagName,e.className,e.children.length?'':e.textContent.trim(),...[r.x,r.y,r.width,r.height].map(x=>Math.round(x)),s.fontFamily,s.fontSize,s.letterSpacing,s.color];
 }));
 let master;
 if(width===390){
   const src=await open(true);
   master=await read(src);
   await page.screenshot({path:path+'-master.png'});
 }
 const host=await open(false);
 assert.ok(await page.evaluate(m=>matchMedia('(display-mode: '+m+')').matches,mode));
 const q=s=>host.locator(s);
 assert.equal(await q('.device.current').count(),1);
 assert.equal(await q('.revoke').count(),2);
 assert.equal(await q('.session-record .revoke').getAttribute('data-account-id'),'old');
 assert.match(await q('#emailValue').textContent(),/\*\*\*/);
 assert.equal(await q('#avatarButton').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(222, 222, 222)');
 const box=await host.boundingBox();
 assert.equal(box.width,width);assert.equal(box.height,height);
 assert.ok(await q('.page').evaluate(e=>e.scrollWidth<=e.clientWidth));
 await page.screenshot({path:path+'-bound.png'});
 if(master){
   // Test-only visual substitutions for absent score and literal preview metadata.
   // Never write these to the store or the application bundle.
   await q('.page').evaluate((main,source)=>{
     const original=new DOMParser().parseFromString(source,'text/html');
     for(const selector of ['.score-number','.score-label','#emailValue','.device-meta']){
       const values=original.querySelectorAll(selector);
       main.querySelectorAll(selector).forEach((el,i)=>el.textContent=values[i].textContent);
     }
   },h);
   await page.screenshot({path:path+'-fixture.png'});
   const actual=await read(host);
   fs.writeFileSync(path+'.json',JSON.stringify({master,actual}));
   assert.deepEqual(actual,master);
 }
 await q('#logoutButton').scrollIntoViewIfNeeded();
 const end=await q('#logoutButton').boundingBox();
 assert.ok(end.y+end.height<=height+1);
 await q('#nameTrigger').tap();await page.waitForTimeout(500);
 const panel=await q('.glass-panel').boundingBox();
 assert.ok(Math.abs(panel.x+panel.width/2-width/2)<2&&Math.abs(panel.y+panel.height/2-height/2)<2);
 await q('#glassClose').tap();
 if(width===390){
   signed=false;await open(false);
   assert.match(await q('.profile-state').textContent(),/SIGNED OUT/);
   assert.equal(await q('.revoke').count(),0);
   await page.screenshot({path:path+'-signed-out.png'});
 }
 await page.locator('#deckUi > #backBtn').tap();
 await page.locator('.lp-item[data-idx="0"]').tap({trial:true});
 console.log('PASS',mode,width,height);
 await page.close();
 }));
}
}finally{await b.close();await server.close()}
