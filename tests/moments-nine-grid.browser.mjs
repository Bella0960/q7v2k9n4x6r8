import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

const apple=process.env.ENGINE==='webkit';
const server=await startPwaBuiltServer();
const browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
const account='MAO-AAAAAAAAAAAA';
try {
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
 let identity=account;
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url());
  if(u.origin!==server.origin)return r.abort();
  if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:identity,role:'user',status:'active'}}});
  if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});
  if(!u.pathname.endsWith('.html'))return r.continue();
  const response=await r.fetch(),tags='<meta name="mao-account-id" content="'+identity+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>';
  return r.fulfill({response,body:(await response.text()).replace(/<head[^>]*>/i,h=>h+tags)});
 });
 const p=await ctx.newPage(),errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 await p.goto(server.origin+'/chat/v21/r21.html?page=moments');
 await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready===true&&document.querySelector('#p-moments.active'));
 const fixture=await p.evaluate(()=>{
   const c=document.createElement('canvas');c.width=c.height=24;
   const g=c.getContext('2d');
   return Array.from({length:10},(_,i)=>{g.fillStyle='rgb('+(i*20+10)+',70,'+(230-i*15)+')';g.fillRect(0,0,24,24);return c.toDataURL('image/png');});
 });
 const files=fixture.map((data,i)=>({name:'fixture-'+(i+1)+'.png',mimeType:'image/png',buffer:Buffer.from(data.split(',')[1],'base64')}));
 await p.evaluate(f=>{
   localStorage.setItem('myProfile',JSON.stringify({nickname:'测试者'}));
   localStorage.setItem('moments',JSON.stringify([
     {id:'legacy-multiple',authorId:'me',author:'测试者',content:'旧多图',images:[f[0],'blob:expired',f[2]],time:9,likes:0,comments:0,commentList:[]},
     {id:'legacy-single',authorId:'me',author:'测试者',content:'旧单图',imageData:f[3],time:8,likes:0,comments:0,commentList:[]},
     {id:'legacy-two',authorId:'me',author:'测试者',content:'旧两图',images:f.slice(0,2),time:7,likes:0,comments:0,commentList:[]},
     {id:'legacy-four',authorId:'me',author:'测试者',content:'旧四图',images:f.slice(0,4),time:6,likes:0,comments:0,commentList:[]}
   ]));
 },fixture);
 await p.reload();await p.locator('#p-moments.active').waitFor();
 const old=p.locator('#postList .timeline-item').filter({hasText:'旧多图'});
 await old.locator('.moment-photo-slot').nth(1).scrollIntoViewIfNeeded();
 await old.locator('.moment-photo-slot[data-missing=true]').waitFor();
 assert.equal(await old.locator('.moment-photo-slot').count(),3);
 assert.equal(await p.locator('#postList .timeline-item').filter({hasText:'旧单图'}).locator('.moment-photo-grid').count(),0);
 assert.equal(await p.locator('#postList .timeline-item').filter({hasText:'旧两图'}).locator('.moment-photo-grid.two-cols .moment-photo-slot').count(),2);
 assert.equal(await p.locator('#postList .timeline-item').filter({hasText:'旧四图'}).locator('.moment-photo-grid.two-cols .moment-photo-slot').count(),4);
 const newPost=async()=>{await p.locator('#p-moments .rootnav button[onclick="go(\'composeMoment\')"]').click();await p.locator('#p-composeMoment.active').waitFor();};
 const select=async selected=>{const wanted=p.waitForEvent('filechooser');await p.locator('#mediaGrid>.media-tile').last().click();const fc=await wanted;assert.equal(await fc.isMultiple(),true);await fc.setFiles(selected);};
 const publish=p.locator('#p-composeMoment header button').last();
 await newPost();
 await select(files);
 await p.getByText('朋友圈最多9张，本次未添加，请重新选择。',{exact:true}).waitFor();
 assert.equal(await p.locator('#mediaGrid>.filled').count(),0);
 await select(files.slice(0,9));await p.waitForFunction(()=>document.querySelectorAll('#mediaGrid>.filled').length===9);
 assert.equal(await p.locator('#mediaGrid>.media-tile').count(),9);
 await p.locator('#mediaGrid .remove').nth(1).click();await select([files[1]]);
 assert.equal(await p.locator('#mediaGrid>.filled').count(),9);
 await p.locator('#postText').fill('正式九宫格');
 await publish.click();await p.locator('#p-moments.active').waitFor({timeout:30000});
 const row=await p.evaluate(()=>JSON.parse(localStorage.getItem('moments')).find(x=>x.content==='正式九宫格'));
 assert.equal(row.imageAssetIds.length,9);assert.equal(row.images.length,0);assert.equal(row.image,'');assert.equal(JSON.stringify(row).includes('blob:'),false);
 const real=await p.evaluate(async ids=>{let repo=new PhoneStorage.MediaRepository();return Promise.all(ids.map(async id=>{const r=await repo.toDataUrl(id);return r.ok?r.value:''}));},row.imageAssetIds);
 assert.deepEqual(real,[fixture[0],...fixture.slice(2,9),fixture[1]]);
 const grid=p.locator('#postList .timeline-item').filter({hasText:'正式九宫格'}).locator('.moment-photo-grid');
 assert.equal(await grid.locator('.moment-photo-slot').count(),9);
 const dims=await grid.evaluate(el=>{const children=[...el.children].map(x=>x.getBoundingClientRect());return {rows:[...new Set(children.map(x=>Math.round(x.y)))].length,cols:[...new Set(children.map(x=>Math.round(x.x)))].length,width:el.clientWidth,scroll:document.documentElement.scrollWidth,inner:innerWidth}});
 assert.equal(dims.rows,3);assert.equal(dims.cols,3);assert.ok(dims.scroll<=dims.inner+1);
 const viewport=p.viewportSize();
 for(const width of [360,375,390,393,412,430,600,768]){
   await p.setViewportSize({width,height:844});
   const d=await grid.evaluate(el=>{const cs=[...el.children].map(x=>x.getBoundingClientRect());return {rows:[...new Set(cs.map(x=>Math.round(x.y)))].length,cols:[...new Set(cs.map(x=>Math.round(x.x)))].length,within:el.getBoundingClientRect().right<=innerWidth+1,scroll:document.documentElement.scrollWidth,inner:innerWidth}});
   assert.equal(d.rows,3,'3 rows on '+width);assert.equal(d.cols,3,'3 columns on '+width);assert.ok(d.within&&d.scroll<=d.inner+1,'no horizontal overflow on '+width);
 }
 await p.setViewportSize(viewport);
 if(process.env.MOMENT_CAPTURE)await grid.screenshot({path:process.env.MOMENT_CAPTURE});

 // Click every distinct slot, prove actual preview bytes not thumbnails from another slot.
 for (const [index,expected] of [[0,fixture[0]],[8,fixture[1]]]){
  await grid.locator('.moment-photo-slot').nth(index).click();
  await p.waitForFunction(()=>document.querySelector('#overlay.active #momentFullPhoto')?.style.backgroundImage.includes('blob:'));
  const actual=await p.locator('#momentFullPhoto').evaluate(async node=>{const u=node.style.backgroundImage.match(/url\(["']?(.*?)["']?\)$/)[1];const b=await(await fetch(u)).blob();return await new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.readAsDataURL(b)})});
  assert.equal(actual,expected);
  const preview=await p.locator('#momentFullPhoto').evaluate(node=>node.style.backgroundImage.match(/url\(["']?(.*?)["']?\)$/)[1]);
  await p.locator('#overlay.active button.close').click();
  assert.equal(await p.evaluate(async u=>fetch(u).then(()=>false,()=>true),preview),true,'preview URL revoked');
 }
 await grid.scrollIntoViewIfNeeded();
 await p.waitForFunction(()=>Array.from(document.querySelectorAll('.moment-photo-grid .photo')).some(x=>x.style.backgroundImage.includes('blob:')));
 const thumb=await grid.evaluate(el=>[...el.querySelectorAll('.photo')].map(n=>n.style.backgroundImage).find(x=>x.includes('blob:'))?.match(/url\(["']?(.*?)["']?\)$/)[1]);
 assert.ok(thumb);
 await p.locator('#p-moments .rootnav button[onclick="go(\'contacts\',true)"]').click();
 await p.locator('#p-contacts.active').waitFor();
 assert.equal(await p.evaluate(async u=>fetch(u).then(()=>false,()=>true),thumb),true,'thumbnail URL revoked when leaving feed');
 await p.goto(server.origin+'/chat/moments/my-moments.html');
 await p.waitForURL('**/chat/v21/r21.html?page=moments');
 await p.locator('#p-moments.active').waitFor();
 const refreshed=p.locator('#postList .timeline-item').filter({hasText:'正式九宫格'});
 assert.equal(await refreshed.locator('.moment-photo-slot').count(),9);
 // Reuse first existing asset then inject actual second IDB submission failure.
 await newPost();await select([files[0],files[9]]);
 await p.locator('#postText').fill('故障不应发出');
 await p.evaluate(()=>{const C=PhoneStorage.MediaRepository.prototype;window.__originalMomentPut=C.putBlob;let n=0;C.putBlob=function(...args){if(args[1]?.ownerType==='moment-image'&&++n===2)return Promise.resolve({ok:false,error:{code:'QUOTA_EXCEEDED'}});return window.__originalMomentPut.apply(this,args)}});
 await publish.click();
 await p.getByText('图片保存失败，动态未发布，草稿已保留。',{exact:true}).waitFor({timeout:20000});
 assert.equal(await p.locator('#mediaGrid>.filled').count(),2);assert.equal(await p.locator('#postText').inputValue(),'故障不应发出');
 const retry=await p.evaluate(async ({id})=>{PhoneStorage.MediaRepository.prototype.putBlob=window.__originalMomentPut;const repo=new PhoneStorage.MediaRepository();const still=await repo.getBlob(id);const posts=JSON.parse(localStorage.getItem('moments'));return {ok:still.ok,count:posts.length,failed:posts.some(x=>x.content==='故障不应发出')};},{id:row.imageAssetIds[0]});
 assert.deepEqual(retry,{ok:true,count:5,failed:false});
 // Newly staged image followed by failed second write must be reclaimed.
 await p.locator('#mediaGrid .remove').first().click(); // leave new file #10 first
 await select([files[0]]);
 await p.evaluate(()=>{const C=PhoneStorage.MediaRepository.prototype;window.__originalMomentPut=C.putBlob;let n=0;C.putBlob=async function(...args){if(args[1]?.ownerType==='moment-image'){if(++n===2)return {ok:false,error:{code:'QUOTA_EXCEEDED'}};const result=await window.__originalMomentPut.apply(this,args);window.__stagedMomentId=result.value?.assetId;return result}return window.__originalMomentPut.apply(this,args)}});
 await publish.click();await p.getByText('图片保存失败，动态未发布，草稿已保留。',{exact:true}).waitFor({timeout:20000});
 await p.waitForFunction(()=>window.__stagedMomentId&&document.querySelector('#p-composeMoment').getAttribute('aria-busy')!=='true');
 const cleaned=await p.evaluate(async()=>{PhoneStorage.MediaRepository.prototype.putBlob=window.__originalMomentPut;return !(await new PhoneStorage.MediaRepository().getBlob(window.__stagedMomentId)).ok});
 assert.equal(cleaned,true,'uncommitted new image is reclaimed');
 // Real account-proxy setter fails after both images were staged. No post or dangling new reference.
 await p.evaluate(()=>{const storage=Storage.prototype;window.__priorSet=storage.setItem;storage.setItem=function(k,v){if(String(k).endsWith('__moments')||k==='moments')throw Error('injected quota');return window.__priorSet.call(this,k,v)}});
 await publish.click();await p.getByText('动态未保存，草稿已保留。',{exact:true}).waitFor({timeout:20000});
 await p.waitForFunction(()=>document.querySelector('#p-composeMoment').getAttribute('aria-busy')!=='true');
 const afterWrite=await p.evaluate(async()=>{Storage.prototype.setItem=window.__priorSet;return {clean:!(await new PhoneStorage.MediaRepository().getBlob(window.__stagedMomentId)).ok,post:JSON.parse(localStorage.getItem('moments')).some(x=>x.content==='故障不应发出')}});assert.deepEqual(afterWrite,{clean:true,post:false});
 assert.equal(await p.locator('#mediaGrid>.filled').count(),2);
 // Real Settings-scoped export includes all nine blobs and refuses matching-length corrupt image.
 const settings=await ctx.newPage();settings.on('dialog',d=>d.accept());await settings.goto(server.origin+'/settings/settings.html');await settings.waitForFunction(()=>!!window.MAOMAOBackupEngine);
 await settings.evaluate(()=>{window.exports=[];const original=URL.createObjectURL.bind(URL);URL.createObjectURL=function(blob){if(blob.type==='application/json')window.exports.push(blob.text());return original(blob)};const click=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(this.download)return;return click.call(this)};});
 const backup=await settings.evaluate(async()=>{await MAOMAOBackupEngine.exportScope('moments');return JSON.parse(await window.exports.at(-1))});
 assert.ok(backup.__backup.complete,JSON.stringify(backup.__backup.manifest));
 const stored=JSON.parse(backup.data.moments).find(x=>x.id===row.id);assert.deepEqual(stored.imageAssetIds,row.imageAssetIds);
 for(const [index,id] of row.imageAssetIds.entries()){const blob=backup.indexedDB['maomao-assets'].blobs.find(x=>x.assetId===id);assert.equal(blob.blob,real[index].split(',')[1]);assert.ok(backup.indexedDB['maomao-assets'].refs.find(x=>x.assetId===id).refs.some(x=>x.ownerType==='moment-image'&&x.ownerId===row.id))}
 const bad=structuredClone(backup),body=bad.indexedDB['maomao-assets'].blobs.find(x=>x.assetId===row.imageAssetIds[0]),bytes=Buffer.from(body.blob,'base64');bytes[bytes.length-1]^=1;body.blob=bytes.toString('base64');
 await settings.evaluate(b=>MAOMAOBackupEngine.importFile(new File([JSON.stringify(b)],'bad-moment.json',{type:'application/json'}),'moments'),bad);
 await settings.waitForFunction(()=>document.querySelector('#toastMsg,#toastBox')?.textContent.includes('SHA-256'),null,{timeout:15000});
 assert.equal(await p.evaluate(async id=>(await new PhoneStorage.MediaRepository().toDataUrl(id)).value,row.imageAssetIds[0]),fixture[0]);
 await settings.close();
 // Old standalone compose entry still works; it now uses the same original-byte store.
 const legacy=await ctx.newPage();await legacy.goto(server.origin+'/forum/post-create.html');await legacy.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready===true);
 await legacy.locator('#contentInput').fill('独立入口九图');
 await legacy.locator('#imageInput').setInputFiles(files.slice(0,9));
 await legacy.waitForFunction(()=>document.querySelectorAll('#imageGrid .grid-item img').length===9);
 await Promise.all([legacy.waitForURL('**/chat/v21/r21.html*'),legacy.locator('#btnPublish').click()]);
 const legacyPost=await legacy.evaluate(()=>JSON.parse(localStorage.getItem('moments')).find(x=>x.content==='独立入口九图'));
 assert.equal(legacyPost.imageAssetIds.length,9);assert.equal(legacyPost.images.length,0);
 const legacyBytes=await legacy.evaluate(async ids=>{const repo=new PhoneStorage.MediaRepository();return Promise.all(ids.map(async id=>(await repo.toDataUrl(id)).value));},legacyPost.imageAssetIds);assert.deepEqual(legacyBytes,fixture.slice(0,9));
 // A long feed in actual DOM may show only visible slots; never read every attached image.
 const perf=await legacy.evaluate(async()=>{const state=window.__MAO_V21_R21_STATE__,original=window.MaoV21Chat.momentImageBlob;let reads=0;
   window.MaoV21Chat.momentImageBlob=function(...args){reads++;return original.apply(this,args)};
   const sample=state.posts.find(x=>x.imageAssetIds?.length===9);for(let i=0;i<30;i++)state.posts.push({...sample,formalId:'fixture-long-'+i});
   renderPosts();await new Promise(r=>setTimeout(r,300));
   const list=document.querySelector('#p-moments .scroll');
   list.scrollTop=list.scrollHeight;
   await new Promise(r=>setTimeout(r,300));return {reads,slots:document.querySelectorAll('#postList .moment-photo-slot').length};});
 assert.ok(perf.slots>=270&&perf.reads<35,'offscreen slots not materialized '+JSON.stringify(perf));await legacy.close();
 // Actual formal bridge must not bypass lazy loading for historical image/imageData/images.
 const oldFeed=await ctx.newPage(), legacyRequests=new Set();
 await oldFeed.route('**/moment-fixture-old-*.png',r=>{legacyRequests.add(new URL(r.request().url()).pathname);return r.fulfill({contentType:'image/png',body:files[0].buffer});});
 await oldFeed.goto(server.origin+'/chat/v21/r21.html?page=moments');
 await oldFeed.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready===true);
 await oldFeed.evaluate(({inline,origin})=>{
   const posts=Array.from({length:100},(_,i)=>({id:'old-lazy-'+i,authorId:'me',author:'测试者',content:'旧图长列表 '+i,time:1000-i,likeCount:0,commentList:[],
     ...(i%3===0?{image:origin+'/moment-fixture-old-'+i+'.png'}:i%3===1?{imageData:inline}:{images:[origin+'/moment-fixture-old-'+i+'.png',inline]})}));
   localStorage.setItem('moments',JSON.stringify(posts));
 },{inline:fixture[0],origin:server.origin});
 await oldFeed.reload();await oldFeed.locator('#p-moments.active').waitFor();
 await oldFeed.waitForFunction(()=>document.querySelectorAll('#postList .timeline-item').length===24);
 await oldFeed.waitForTimeout(500); // paintMomentAvatars previously ran on the route's delayed task.
 const oldStats=()=>oldFeed.evaluate(()=>{const root=document.querySelector('#p-moments .scroll').getBoundingClientRect();const slots=[...document.querySelectorAll('#postList .moment-photo-slot')];const painted=slots.filter(b=>b.querySelector('.photo').style.backgroundImage&&!['none',''].includes(b.querySelector('.photo').style.backgroundImage));return {slots:slots.length,painted:painted.length,far:painted.filter(b=>{const r=b.getBoundingClientRect();return r.top>=root.bottom||r.bottom<=root.top}).length};});
 const oldInitial=await oldStats();assert.equal(oldInitial.slots,32);assert.equal(oldInitial.far,0);assert.ok(oldInitial.painted>0&&oldInitial.painted<12,JSON.stringify(oldInitial));assert.ok(legacyRequests.size<12,'offscreen URL fetches: '+legacyRequests.size);
 for(const count of [48,72,96,100]){
   await oldFeed.locator('#p-moments .scroll').evaluate(el=>el.scrollTop=el.scrollHeight);
   await oldFeed.waitForFunction(n=>document.querySelectorAll('#postList .timeline-item').length===n,count);
 }
 assert.equal((await oldStats()).slots,133);
 const oldLast=oldFeed.locator('#postList .timeline-item').filter({hasText:'旧图长列表 99'});
 await oldLast.locator('.moment-photo-slot').scrollIntoViewIfNeeded();
 await oldFeed.waitForFunction(()=>document.querySelector('#postList .timeline-item:last-child .moment-photo-slot .photo').style.backgroundImage.includes('moment-fixture-old-99.png'));
 assert.equal((await oldStats()).far,0);
 await oldLast.locator('.moment-photo-slot').click();await oldFeed.locator('#momentFullPhoto').waitFor();
 assert.ok((await oldFeed.locator('#momentFullPhoto').evaluate(el=>el.style.backgroundImage)).includes('moment-fixture-old-99.png'));
 await oldFeed.locator('#overlay.active button.close').click();
 await oldFeed.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));});
 await oldFeed.waitForTimeout(100);assert.equal((await oldStats()).painted,0,'hidden legacy backgrounds released');
 await oldFeed.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});
 await oldFeed.waitForFunction(()=>[...document.querySelectorAll('#postList .moment-photo-slot .photo')].some(n=>n.style.backgroundImage.includes('moment-fixture-old-99.png')));
 await oldFeed.locator('#p-moments .rootnav button[onclick="go(\'contacts\',true)"]').click();
 await oldFeed.locator('#p-contacts.active').waitFor();assert.equal((await oldStats()).painted,0,'route exit releases old URL and inline backgrounds');
 await oldFeed.close();
 // Account B in the same browser context must see neither original account A posts nor resolved asset.
 identity='MAO-BBBBBBBBBBBB';
 await p.goto(server.origin+'/chat/v21/r21.html?page=moments');
 await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.accountId==='MAO-BBBBBBBBBBBB'&&window.__MAO_ACCOUNT_SCOPE__?.ready===true);
 assert.equal(await p.locator('#postList').getByText('正式九宫格').count(),0);
 assert.equal(await p.evaluate(async id=>(await new PhoneStorage.MediaRepository().getBlob(id)).ok,row.imageAssetIds[0]),false);
 console.log('PASS',apple?'WebKit':'Chromium','9 images, order, max, remove, exact 3x3/8 widths, old single/two/four/missing slots, exact preview and URL release, refresh, staged and storage rollback, actual Settings export/tamper rejection, old standalone original bytes, lazy long feed, 100 old inline/URL records first-screen and hidden release, account isolation; page errors:',JSON.stringify(errors));
 assert.deepEqual(errors,[]);
} finally {await browser.close();await server.close();}
