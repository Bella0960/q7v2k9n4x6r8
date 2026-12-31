// Exact R21 contacts extraction parity; both rendered source versions from local builds.
// No real accounts, providers, network data or formal QA deployment.
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from '../tests/helpers/pwa-built-server.mjs';
const roots=[process.env.BASE,process.env.DIST||'dist'];
assert.ok(roots[0],'Set BASE to built 740 baseline');
const account='MAO-ROOTCONTACT0001',foreign='MAO-OTHERCONTACT0002';
const data=[{id:'r1',name:'苏北川',persona:'合成角色',createdAt:1},{id:'r2',name:'夏景辞',createdAt:1},{id:'r3',name:'Aki',createdAt:1},{id:'r4',name:'123 档案',createdAt:1},{id:'r5',name:'zoe',createdAt:1}];
const groups=[{id:'g1',groupName:'测试群聊',members:[]}];
const prefix=id=>'__mao_account_v1__'+encodeURIComponent(id)+'__';
const widths=(process.env.ME_WIDTHS||'360,390,430,600').split(',').map(Number);
assert.ok(widths.every(w=>[360,390,430,600].includes(w)));


const picData='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
async function capture(browser,engine,root,width,candidate){
 const server=await startPwaBuiltServer({root});
 const ctx=await browser.newContext({...devices[engine==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width,height:844},deviceScaleFactor:1,serviceWorkers:'block',reducedMotion:'reduce'});
 let p,errors=[],status='active';
 try{
  await ctx.addInitScript(({account,foreign,data,groups,picData})=>{
   const prefix=id=>'__mao_account_v1__'+encodeURIComponent(id)+'__';
   if(localStorage.getItem('__me_continuity_seed'))return;
   localStorage.setItem('__me_continuity_seed','1');
   localStorage.setItem(prefix(account)+'ai_custom_characters',JSON.stringify(data));
   localStorage.setItem(prefix(account)+'phone_groups',JSON.stringify(groups));
   localStorage.setItem(prefix(account)+'myProfile',JSON.stringify({nickname:'合成用户',wechatId:'@check_01',sign:'薄雾和雪',avatar:picData}));
   localStorage.setItem(prefix(foreign)+'myProfile',JSON.stringify({nickname:'另一账号不应出现',sign:'其他秘密'}));
   localStorage.setItem('myProfile',JSON.stringify({nickname:'裸键不应出现'}));
  },{account,foreign,data,groups,picData});
  await ctx.route('**/*',route=>{
   const url=new URL(route.request().url());if(url.origin!==server.origin)return route.abort();
   if(url.pathname==='/api/accounts/me')return route.fulfill({json:{ok:true,account:{id:account,role:'user',status}}});
   if(url.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false}});
   return route.continue();
  });
  await ctx.route(server.origin+'/chat/**/*.html*',async route=>{
   const response=await route.fetch();
   const tags='<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>';
   const html=(await response.text()).replace(/<head[^>]*>/i,h=>h+tags);
   return route.fulfill({response,body:html});
  });
  p=await ctx.newPage();p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(e.message));
  await p.goto(server.origin+'/chat/v21/home.html');
  await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready&&window.MaoV21Chat?.listContacts&&document.querySelectorAll('#p-home.active .conversation').length===6);
  await p.evaluate(async()=>{await document.fonts.ready;window.__meDocumentToken=1;});
  const beforeHome=await p.screenshot({animations:'disabled',caret:'hide',mask:[p.locator('#mbTime'),p.locator('#mbBar'),p.locator('#lyricFloat')]});
  const nav=name=>p.locator('.page.active .tabs button').filter({hasText:new RegExp('^'+name+'$')});
  const entered=Date.now();await nav('ME').tap();
  await p.waitForFunction(()=>document.querySelector('#p-me.active .me-portrait .name')?.textContent==='合成用户'&&getComputedStyle(document.querySelector('#p-me.active')).opacity==='1');
  await p.waitForFunction(()=>window.MaoChatPoke?.openSettings);
  await p.locator('#p-me.active .archive-link').first().tap({trial:true});
  await p.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))});
  const enter=Date.now()-entered;
  assert.equal(await p.evaluate(()=>window.__meDocumentToken===1),candidate);
  const me=p.locator('#p-me.active');
  assert.match(await me.innerText(),/薄雾和雪/);assert.doesNotMatch(await me.innerText(),/另一账号不应出现|裸键不应出现/);
  assert.deepEqual(await me.locator('.me-stats .stat strong').allTextContents(),['05','00','03']);
  const geo=await p.evaluate(()=>[...document.querySelectorAll('#p-me.active .rootnav,#p-me.active .me-hero,#p-me.active .me-portrait,#p-me.active .me-stats,#p-me.active .section-label,#p-me.active .archive-link,#p-me.active .folder-head')].map(x=>{const r=x.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(v=>Math.round(v*100)/100)}));
  const png=await p.screenshot({animations:'disabled',caret:'hide'});
  // Actual Personal Functions has the original runtime-inserted grayscale row.
  await me.locator('.timeline>.folder>.folder-head').tap({position:{x:12,y:9}});
  await me.locator('.setting-row[role=switch][aria-label="灰度滤镜"]').waitFor({state:'visible'});
  const expanded=await p.screenshot({animations:'disabled',caret:'hide'});
  await me.locator('.timeline>.folder>.folder-head').tap({position:{x:12,y:9}});
  // Check a real English label toggles without triggering its parent link.
  const stat=me.locator('.me-stats .stat small').first();assert.equal(await stat.innerText(),'FRIENDS');await stat.tap();assert.match(await stat.innerText(),/好友/);
  // Actual avatar preview must show the user's own stored image.
  await me.locator('.me-portrait>button').tap();
  await p.locator('#overlay.active .fullphoto').waitFor();assert.match(await p.locator('#overlay.active .fullphoto').evaluate(el=>el.style.backgroundImage),/data:image/);
  await p.locator('#overlay.active button.close').tap();await p.locator('#overlay.active').waitFor({state:'hidden'});
  const ret=Date.now();await nav('CHATS').tap();
  await p.waitForFunction(()=>document.querySelector('#p-home.active')&&document.querySelectorAll('#p-home.active .conversation').length===6&&getComputedStyle(document.querySelector('#p-home.active')).opacity==='1');
  await p.locator('#p-home.active .conversation').first().tap({trial:true});const exit=Date.now()-ret;
  assert.equal(await p.evaluate(()=>window.__meDocumentToken===1),candidate);
  if(width===390&&candidate){
   await nav('CONTACTS').tap();await p.locator('#p-contacts.active .contact').first().waitFor();
   await nav('ME').tap();await p.locator('#p-me.active .me-portrait .name').waitFor();assert.equal(await p.evaluate(()=>window.__meDocumentToken),1);
   await nav('CONTACTS').tap();await p.locator('#p-contacts.active .contact').first().waitFor();assert.equal(await p.evaluate(()=>window.__meDocumentToken),1);
   await nav('ME').tap();await p.locator('#p-me.active').waitFor();
   await p.locator('#p-me.active .timeline>.folder>.folder-head').tap({position:{x:12,y:9}});
   await p.locator('#p-me.active .setting-row').filter({hasText:'我的主页'}).tap();
   await p.locator('#overlay.active [data-identity="self"]').waitFor();assert.match(await p.locator('#overlay.active').innerText(),/合成用户/);
   await p.locator('#overlay.active button').filter({hasText:'CLOSE'}).tap();await p.locator('#overlay.active').waitFor({state:'hidden'});
   const gray=p.locator('#p-me.active .setting-row[role=switch][aria-label="灰度滤镜"]');await gray.tap();assert.equal(await gray.getAttribute('aria-checked'),'true');assert.equal(await p.evaluate(()=>localStorage.getItem('mao_chat_ui_grayscale')),'1');await gray.tap();assert.equal(await gray.getAttribute('aria-checked'),'false');
   await p.locator('#p-me.active .setting-row').filter({hasText:'拍一拍'}).tap();
   await p.locator('#maoPokeVerb').waitFor({state:'visible'});
   assert.deepEqual(await p.locator('#overlay.active').evaluate(el=>{const s=getComputedStyle(el);return [s.alignItems,s.paddingTop];}),['center','24px']);
   assert.ok((await p.locator('#maoPokeVerb').boundingBox()).height>=30,'original select remains physically visible');
   await p.locator('#maoPokeVerb').selectOption('poke');await p.locator('#maoPokeSuffix').fill('的合成测试');await p.locator('#maoPokeSave').tap();
   await p.locator('#overlay.active').waitFor({state:'hidden'});
   await p.locator('#p-me.active .setting-row').filter({hasText:'拍一拍'}).tap();assert.equal(await p.locator('#maoPokeSuffix').inputValue(),'的合成测试');await p.locator('#overlay.active .close').tap();
   // Original child pages retain their actual R21 route and back to Me.
   await p.locator('#p-me.active .archive-link').filter({hasText:'隐私与权限'}).tap();
   await p.locator('#p-privacy.active').waitFor();await p.locator('#p-privacy.active .nav button').first().tap();
   await p.waitForURL('**/chat/v21/home.html?page=me');await p.locator('#p-me.active .me-portrait .name').waitFor();
   await p.locator('#p-me.active .section-label button').tap();
   await p.locator('#p-editRecord.active #record-name').waitFor();assert.equal(await p.locator('#record-name').inputValue(),'合成用户');
   await p.locator('#record-name').fill('合成用户更新');await p.locator('#record-bio').fill('仍是自己的签名');
   await p.locator('#p-editRecord.active .nav button').filter({hasText:'[ SAVE ]'}).tap();await p.waitForURL('**/chat/v21/home.html?page=me');await p.waitForFunction(()=>document.querySelector('#p-me.active .me-portrait .name')?.textContent==='合成用户更新');assert.match(await p.locator('#p-me.active .me-portrait .bio').innerText(),/仍是自己的签名/);
   // A legacy R21 Me URL remains independently usable, and MOMENTS is not migrated.
   await nav('MOMENTS').tap();await p.locator('#p-moments.active').waitFor();
   await nav('ME').tap();await p.locator('#p-me.active').waitFor();assert.match(p.url(),/r21\.html/);
   await p.goto(server.origin+'/chat/v21/home.html?page=me');await p.locator('#p-me.active').waitFor();
   await ctx.setOffline(true);await p.waitForFunction(()=>!window.__MAO_ACCOUNT_SCOPE__.ready&&document.body.inert);
   assert.deepEqual(await p.evaluate(()=>{let write=false;try{localStorage.setItem('__me_probe','x')}catch{write=true};return {read:localStorage.getItem('myProfile')===null,write,root:!!document.getElementById('p-me')}}),{read:true,write:true,root:false});
   await ctx.setOffline(false);await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__.ready&&!document.body.inert&&document.querySelector('#p-me.active .me-portrait .name')?.textContent==='合成用户更新');
   status='disabled';await nav('CHATS').tap();await p.waitForURL('**/account/index.html?disabled=1');
  }
  assert.deepEqual(errors,[]);
  return {enter,exit,png,beforeHome,geo,expanded};
 }catch(e){console.error('ME_FAIL '+JSON.stringify({engine,width,candidate,path:p?.url(),reason:e.message.slice(0,500),errors}));throw e;}
 finally{await ctx.close();await server.close()}
}
async function diffPixels(browser,a,b){
 const p=await browser.newPage();
 try{
  return await p.evaluate(async({a,b})=>{
   const load=src=>new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=reject;image.src='data:image/png;base64,'+src});
   const [x,y]=await Promise.all([load(a),load(b)]);
   if(x.width!==y.width||x.height!==y.height)throw Error('screenshot dimensions differ');
   const canvas=document.createElement('canvas');canvas.width=x.width;canvas.height=x.height;const g=canvas.getContext('2d');
   g.drawImage(x,0,0);const A=g.getImageData(0,0,x.width,x.height).data;g.clearRect(0,0,x.width,x.height);
   g.drawImage(y,0,0);const B=g.getImageData(0,0,y.width,y.height).data;
   let sum=0,n=0,tiles={};for(let i=0;i<A.length;i+=4){let max=0;for(let c=0;c<3;c++){const d=Math.abs(A[i+c]-B[i+c]);sum+=d;max=Math.max(max,d)}if(max>8){n++;const col=(i/4)%x.width,row=Math.floor(i/4/x.width),key=Math.floor(col/40)*40+':'+Math.floor(row/40)*40;tiles[key]=(tiles[key]||0)+1;}}
   return {mean:sum/(x.width*x.height*3),fraction:n/(x.width*x.height),width:x.width,height:x.height,tiles:Object.fromEntries(Object.entries(tiles).sort((a,b)=>b[1]-a[1]).slice(0,30))};
  },{a:a.toString('base64'),b:b.toString('base64')});
 }finally{await p.close()}
}


const failures=[];
for(const engine of [chromium,webkit]){
 const browser=await engine.launch();
 try{for(const width of widths){
  try{
   const before=await capture(browser,engine.name(),roots[0],width,false),after=await capture(browser,engine.name(),roots[1],width,true);
   const me=await diffPixels(browser,before.png,after.png),chats=await diffPixels(browser,before.beforeHome,after.beforeHome),expanded=await diffPixels(browser,before.expanded,after.expanded);
   console.log('ME_PARITY '+JSON.stringify({engine:engine.name(),width,before:{enter:before.enter,exit:before.exit},after:{enter:after.enter,exit:after.exit},me,chats,expanded,geo:{before:before.geo,after:after.geo}}));
   assert.deepEqual(after.geo,before.geo,'Me geometry');assert.ok(me.mean<=.25&&me.fraction<=.001,'Me pixels '+JSON.stringify(me));assert.ok(chats.mean<=.25&&chats.fraction<=.001,'CHATS pixels '+JSON.stringify(chats));assert.ok(expanded.mean<=.25&&expanded.fraction<=.001,'expanded Me pixels '+JSON.stringify(expanded));
  }catch(e){failures.push({engine:engine.name(),width,error:e.message.slice(0,500)});}
 }}finally{await browser.close()}
}
assert.deepEqual(failures,[]);
