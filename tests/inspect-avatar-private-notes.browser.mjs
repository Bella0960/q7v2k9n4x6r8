// Real built app, synthetic account/profile/role fixture. No external APIs or model calls.
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
import {installLifeFixture} from './life-browser-scope.mjs';

const server=process.env.BASE_URL?{origin:process.env.BASE_URL,close:async()=>{}}:await startPwaBuiltServer(),apple=process.env.ENGINE==='webkit';
const browser=await(apple?webkit:chromium).launch(apple?{executablePath:process.env.WEBKIT_PATH||undefined}:{executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
 const external=[];
 await ctx.route('**/*',r=>{
   const url=new URL(r.request().url());
   if(url.origin!==server.origin){external.push(url.origin);return r.abort();}
   if(url.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-TEST0000000001',role:'user',status:'active'}}});
   if(url.pathname.startsWith('/api/'))return r.fulfill({status:404,json:{ok:false}});
   return r.continue();
 });
 await installLifeFixture(ctx);
 await ctx.addInitScript(()=>{
   if(localStorage.getItem('role-avatar-regression-seeded'))return;
   const makeAvatar=(seed)=>{
     const canvas=document.createElement('canvas');canvas.width=128;canvas.height=128;
     const c=canvas.getContext('2d'),d=c.createImageData(128,128);
     let x=seed;
     for(let i=0;i<d.data.length;i+=4){ x=(1664525*x+1013904223)>>>0;d.data[i]=x&255;d.data[i+1]=(x>>>8)&255;d.data[i+2]=(x>>>16)&255;d.data[i+3]=255;}
     c.putImageData(d,0,0);return canvas.toDataURL('image/png');
   };
   const a=makeAvatar(1),b=makeAvatar(2),u=makeAvatar(3);
   localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'a',name:'同名甲',relationship:'朋友',affection:85,avatarUrl:a},{id:'b',name:'同名甲',relationship:'朋友',affection:40,avatar:b}]));
   localStorage.setItem('myProfile',JSON.stringify({name:'测试用户',avatar:u}));
   localStorage.setItem('role-avatar-regression-seeded','1');
 });
 const page=await ctx.newPage();page.setDefaultTimeout(18000);
 const errs=[];page.on('pageerror',e=>errs.push(e.message));
 async function tap(sel){const el=page.locator(sel).first();await el.scrollIntoViewIfNeeded();await el.tap();}
 async function open(id){
   await page.goto(server.origin+'/inspect-phone/select.html');
   await page.waitForFunction(id=>{const r=document.querySelector('.role[data-id="'+id+'"] .avatar');return r instanceof HTMLImageElement&&r.complete&&r.naturalWidth===128;},id);
   await tap('.role[data-id="'+id+'"]');
   await page.waitForFunction(id=>window.MaoInspectLife?.getDefault()?.roleId===id,id);
   await page.evaluate(id=>{PhoneStorage.saveChatHistory(id,[{role:'user',type:'text',text:'用户测试-'+id,time:Date.now()-1200},{role:'assistant',type:'text',text:'角色测试-'+id,time:Date.now()-1000}]);},id);
   await tap('#lock');await page.locator('[data-action=grant]').waitFor();await tap('[data-action=grant]');
   await tap('[data-action=all]');await tap('[data-action=start]');await page.locator('#appLayer.open').waitFor({state:'hidden'});
 }
 async function avatar(sel,kind){
   await page.waitForFunction(({sel,kind})=>{
     const im=document.querySelector(sel);
     const roles=JSON.parse(localStorage.ai_custom_characters),user=JSON.parse(localStorage.myProfile);
     const expected=kind==='u'?user.avatar:(kind==='a'?roles[0].avatarUrl:roles[1].avatar);
     return expected.length>6000&&im instanceof HTMLImageElement&&im.getAttribute('src')===expected&&im.complete&&im.naturalWidth===128;
   },{sel,kind});
 }
 await open('a');
 await tap('[data-app=chat]');await avatar('[data-detail=chat] img','u');await tap('[data-detail=chat]');
 await avatar('.nv-message.guest img','u');await avatar('.nv-message.owner img','a');
 assert.match(await page.locator('#appBody').innerText(),/用户测试-a/);
 await tap('#appHome');await tap('[data-app=notes]');
 const noPin=async()=>{assert.equal(await page.locator('input[type=password]').count(),0);assert.doesNotMatch(await page.locator('#appBody').innerText(),/输入密码|剧情密码/);};
 await noPin();
 const measured=[];
 for(const width of [360,390,430,768]){
   await page.setViewportSize({width,height:844});
   const style=await page.addStyleTag({content:'.nv-note-time{font-size:18px!important}.nv-note-copy strong{font-size:22px!important}'});
   const rects=await page.locator('.nv-note-row .nv-note-time').evaluateAll(elements=>elements.map(e=>{
     const row=e.closest('.nv-note-row').getBoundingClientRect(),r=e.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(e);const tx=range.getBoundingClientRect();
     return {within:tx.left>=row.left-1&&tx.right<=row.right+1&&r.left>=row.left-1&&r.right<=row.right+1,visible:tx.width>0};
   }));
   assert.ok(rects.length&&rects.every(r=>r.within&&r.visible),'date clipped at '+width);
   measured.push(width);await style.evaluate(e=>e.remove());
 }
 await page.setViewportSize({width:390,height:844});
 await tap('[data-action=notesPin]');await noPin();await tap('[data-detail=locked-note]');await page.locator('.nv-note-editor').waitFor();
 await tap('#appHome');await tap('[data-app=album]');await noPin();await tap('[data-action=albumPin]');await tap('[data-detail=hidden-photo]');await page.locator('.nv-photo-full').waitFor();
 const noUserStored=await page.evaluate(()=>!localStorage.getItem(InspectPhoneAccountGuard.storyKey('a')).includes(JSON.parse(localStorage.myProfile).avatar));
 assert.equal(noUserStored,true);
 await open('b');await tap('[data-app=chat]');await tap('[data-detail=chat]');await avatar('.nv-message.owner img','b');await avatar('.nv-message.guest img','u');
 assert.doesNotMatch(await page.locator('#appBody').innerText(),/用户测试-a|角色测试-a/);
 await tap('#appHome');await tap('[data-app=album]');await tap('[data-action=albumPin]');assert.equal(await page.locator('[data-detail=hidden-photo]').count(),0);
 assert.deepEqual(external,[]);assert.deepEqual(errs,[]);
 console.log(JSON.stringify({engine:apple?'WebKit':'Chromium',mobileNoteWidths:measured,roleImagesDecoded:true,userImagesDecoded:true,consentedPrivateNotes:true,albumTrustRetained:true,roleIsolation:true,noProfileImageInStory:true,externalRequests:external.length}));
}finally{await browser.close();await server.close();}
