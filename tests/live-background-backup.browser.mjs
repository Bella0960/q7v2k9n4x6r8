import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit';
// Touch the actual stable, unobscured center even when headless WPE withholds animation frames.
// No forced click or DOM dispatch; verify one trusted click landed on the expected control.
async function trustedTap(page,selector){
 if(!apple)return page.locator(selector).tap();
 const h=await page.waitForFunction(async selector=>{
  const read=()=>{const e=document.querySelector(selector);if(!e||e.disabled||e.closest('[inert]'))return null;const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;const hit=document.elementFromPoint(x,y);return r.width>0&&r.height>0&&x>=0&&y>=0&&x<innerWidth&&y<innerHeight&&hit&&e.contains(hit)?{x,y,w:r.width,h:r.height}:null;};
  const a=read();if(!a)return null;await new Promise(r=>setTimeout(r,80));const b=read();return b&&Math.abs(a.x-b.x)<.5&&Math.abs(a.y-b.y)<.5&&Math.abs(a.w-b.w)<.5&&Math.abs(a.h-b.h)<.5?b:null;
 },selector,{timeout:15000,polling:100});
 const {x,y}=await h.jsonValue();
 await page.evaluate(selector=>{window.__liveTrustedTap=0;document.querySelector(selector).addEventListener('click',e=>{if(e.isTrusted)window.__liveTrustedTap++},{capture:true,once:true});},selector);
 await page.touchscreen.tap(x,y);
 assert.equal(await page.evaluate(()=>window.__liveTrustedTap),1,'one real trusted touch on '+selector);
}
const server=await startPwaBuiltServer(), browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
const id='MAO-AAAAAAAAAAAA', room=id+'::role-a';
const gif=Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64');
try{
 const context=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
 await context.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id,role:'user',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();const res=await r.fetch(),html=await res.text(),tags='<meta name="mao-account-id" content="'+id+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script><script>if(!localStorage.getItem("ai_custom_characters"))localStorage.setItem("ai_custom_characters",JSON.stringify([{id:"role-a",name:"测试主播",persona:"test"}]));</script>';return r.fulfill({response:res,body:html.replace(/<head\b[^>]*>/i,h=>h+tags)});});
 const live=await context.newPage();live.on('pageerror',e=>console.log('live',e.message));await live.goto(server.origin+'/companion/live.html?roleId=role-a');await live.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready===true);
 const settings=await context.newPage();settings.on('dialog',d=>d.accept());settings.on('pageerror',e=>console.log('settings',e.message));await settings.goto(server.origin+'/settings/settings.html');await settings.waitForFunction(()=>!!window.MAOMAOBackupEngine);
 await settings.evaluate(()=>{window.__exports=[];const create=URL.createObjectURL.bind(URL);URL.createObjectURL=function(blob){if(blob.type==='application/json')window.__exports.push(blob.text());return create(blob);};const click=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(this.download)return;return click.call(this);};});
 const getExport=async()=>settings.evaluate(async()=>{const before=window.__exports.length;await MAOMAOBackupEngine.exportScope('media');return window.__exports.length>before?JSON.parse(await window.__exports.at(-1)):null;});
 // Hold the real live stage within its account media/backup lock. The actual
 // Settings export engine must refuse, rather than snapshot dangling assets.
 await live.bringToFront();await live.evaluate(()=>{const original=PhoneStorage.MediaRepository.prototype.putBlob;PhoneStorage.MediaRepository.prototype.putBlob=async function(...args){const result=await original.apply(this,args);if(result.ok&&args[1]?.ownerType==='live-background-staging'){window.stageWaiting=true;await new Promise(resolve=>window.finishStage=resolve);}return result;};});
 await trustedTap(live,'#bgBtn');await live.locator('#bgUpload').setInputFiles({name:'real.gif',mimeType:'image/gif',buffer:gif});
 await live.waitForFunction(()=>window.stageWaiting===true,null,{timeout:15000,polling:100});
 assert.equal(await getExport(),null,'actual backup export must reject live held lock');
 await live.evaluate(()=>window.finishStage());
 await live.waitForFunction(room=>JSON.parse(localStorage.getItem('maomao_live_bg_v2')||'{}')[room]?.type==='asset'&&!document.querySelector('#bgBtn').disabled,room,{timeout:15000,polling:100});
 const asset=await live.evaluate(room=>JSON.parse(localStorage.getItem('maomao_live_bg_v2'))[room].assetId,room);
 const before=await live.evaluate(async asset=>{const r=await new PhoneStorage.MediaRepository().getAsset(asset);return {ok:r.ok,mime:r.value?.blob?.type,bytes:Array.from(new Uint8Array(await r.value.blob.arrayBuffer()))};},asset);
 assert.equal(before.mime,'image/gif');assert.deepEqual(before.bytes,[...gif]);
 let healthy=await getExport();for(let i=0;!healthy&&i<20;i++){await settings.waitForTimeout(250);healthy=await getExport();}
 assert.ok(healthy?.__backup.complete,'complete actual media backup after release');
 const row=healthy.indexedDB['maomao-assets'].blobs.find(r=>r.assetId===asset);assert.equal(row.blobStorage,'bytes-v1');assert.equal(row.mimeType,'image/gif');assert.deepEqual([...Buffer.from(row.blob,'base64')],[...gif]);
 assert.ok(healthy.indexedDB['maomao-assets'].refs.find(r=>r.assetId===asset).refs.some(r=>r.ownerType==='live-background'&&r.ownerId===room));
 // Malformed backup: no exact live reference is rejected before any deletion.
 const broken=structuredClone(healthy);broken.indexedDB['maomao-assets'].refs.find(r=>r.assetId===asset).refs=[{ownerType:'live-background',ownerId:'WRONG'}];
 await settings.evaluate(obj=>MAOMAOBackupEngine.importFile(new File([JSON.stringify(obj)],'bad.json',{type:'application/json'}),'media'),broken);
 await settings.waitForTimeout(500);assert.equal(await settings.evaluate(room=>JSON.parse(localStorage.getItem('maomao_live_bg_v2'))[room].assetId,room),asset);
 // Same-length changed GIF data passes structural counts but must fail SHA verification.
 const corrupted=structuredClone(healthy), corruptRow=corrupted.indexedDB['maomao-assets'].blobs.find(r=>r.assetId===asset),changed=Buffer.from(corruptRow.blob,'base64');changed[changed.length-1]^=1;corruptRow.blob=changed.toString('base64');
 await settings.evaluate(obj=>MAOMAOBackupEngine.importFile(new File([JSON.stringify(obj)],'same-size-corrupt.json',{type:'application/json'}),'media'),corrupted);
 await settings.waitForFunction(()=>document.querySelector('#toastMsg,#toastBox')?.textContent.includes('SHA-256'),null,{timeout:12000,polling:100});
 const foreign=structuredClone(healthy),otherRoom='MAO-BBBBBBBBBBBB::role-a';const map=JSON.parse(foreign.data.maomao_live_bg_v2);foreign.data.maomao_live_bg_v2=JSON.stringify({[otherRoom]:map[room]});const foreignRefs=foreign.indexedDB['maomao-assets'].refs.find(r=>r.assetId===asset);foreignRefs.ownerId=otherRoom;foreignRefs.refs=foreignRefs.refs.map(r=>r.ownerType==='live-background'?{...r,ownerId:otherRoom}:r);
 await settings.evaluate(obj=>MAOMAOBackupEngine.importFile(new File([JSON.stringify(obj)],'foreign-room.json',{type:'application/json'}),'media'),foreign);
 await settings.waitForFunction(()=>document.querySelector('#toastMsg,#toastBox')?.textContent.includes('其他账号'),null,{timeout:12000,polling:100});
 const still=await live.evaluate(async asset=>{const r=await new PhoneStorage.MediaRepository().getAsset(asset);return r.ok&&Array.from(new Uint8Array(await r.value.blob.arrayBuffer()));},asset);assert.deepEqual(still,[...gif]);
 // Corrupt bytes as a synthetic local test, then restore exact saved GIF.
 await live.close();
 await settings.evaluate(asset=>new Promise((resolve,reject)=>{const q=indexedDB.open('maomao-assets',2);q.onsuccess=()=>{const db=q.result,tx=db.transaction('blobs','readwrite'),s=tx.objectStore('blobs'),r=s.get(asset);r.onsuccess=()=>{const old=r.result;old.blob=new Uint8Array(old.blob.byteLength).buffer;s.put(old);};tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>reject(tx.error);};q.onerror=()=>reject(q.error);}),asset);
 await settings.evaluate(obj=>MAOMAOBackupEngine.importFile(new File([JSON.stringify(obj)],'live-good.json',{type:'application/json'}),'media'),healthy);
 await settings.waitForFunction(()=>document.querySelector('#toastMsg,#toastBox')?.textContent.includes('导入成功'),null,{timeout:30000}).catch(async e=>{console.log('restore result',await settings.evaluate(()=>document.querySelector('#toastMsg,#toastBox')?.textContent));throw e;});
 const restored=await context.newPage();await restored.goto(server.origin+'/companion/live.html?roleId=role-a');await restored.waitForFunction(()=>document.querySelector('.live-room').style.getPropertyValue('--stage-bg').includes('blob:'));
 const after=await restored.evaluate(async asset=>{const r=await new PhoneStorage.MediaRepository().getAsset(asset);return {mime:r.value.blob.type,bytes:[...new Uint8Array(await r.value.blob.arrayBuffer())]};},asset);assert.equal(after.mime,'image/gif');assert.deepEqual(after.bytes,[...gif]);
 console.log('PASS actual scoped Settings export/restore GIF bytes and refs, lock contention, invalid reference refuses',apple?'WebKit':'Chromium');
}finally{await browser.close();await server.close();}
