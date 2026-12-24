import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer(),browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
const role='frame-shape-role',other='frame-other-role',account='MAO-AAAAAAAAAAAA';
const seed={ai_custom_characters:JSON.stringify([{id:role,name:'头像框验收角色'},{id:other,name:'隔离角色'}])};
for(const id of [role,other]){
 seed['chat_history_'+id]=JSON.stringify([{mid:id+'a',role:'assistant',senderId:id,type:'text',text:'头像框测试消息',time:1700000000000},{mid:id+'b',role:'user',senderId:'me',type:'text',text:'保留原消息',time:1700000000010}]);
 seed['v21_chat_settings_'+id]=JSON.stringify({chatAvatar:true,chatPortraits:{self:true,role:true},textSnow:false});
}
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:411,height:818},serviceWorkers:'block',reducedMotion:'no-preference',acceptDownloads:true});
 const p=await ctx.newPage();p.setDefaultTimeout(25000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/*',async r=>{const u=new URL(r.request().url());if(u.protocol==='blob:'||u.protocol==='data:')return r.continue();if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();const res=await r.fetch({maxRetries:2}),h=await res.text(),tags='<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script><script>(function(){var seed='+JSON.stringify(seed)+';for(var k in seed)if(localStorage.getItem(k)===null)localStorage.setItem(k,seed[k]);})();</script>';return r.fulfill({response:res,body:h.replace(/<head\b[^>]*>/i,x=>x+tags)});});
 const editor=server.origin+'/theme-studio/message-cards.html?workbench=1&kind=myAvatarFrame&from=workspace';
 await p.goto(editor);await p.waitForFunction(()=>window.MaoMessageCardStyle&&window.__MAO_ACCOUNT_SCOPE__?.ready);
 await p.locator('#cardScope').selectOption('role:'+role);
 await p.locator('#cardBasicSection summary').tap();
 assert.match(await p.locator('#cardImageFile').getAttribute('accept'),/image\/jpeg/);
 async function make(name,w,h,transparent,mime){
  const bytes=await p.evaluate(async ({w,h,transparent,mime})=>{const c=document.createElement('canvas');c.width=w;c.height=h;const ctx=c.getContext('2d');ctx.fillStyle='#D86038';ctx.fillRect(0,0,w,h);if(transparent)ctx.clearRect(w*.22,h*.22,w*.56,h*.56);const blob=await new Promise(ok=>c.toBlob(ok,mime,.93));return Array.from(new Uint8Array(await blob.arrayBuffer()));},{w,h,transparent,mime});
  return {name,mimeType:mime,buffer:Buffer.from(bytes)};
 }
 const jpg=await make('large-opaque.jpg',1440,1448,false,'image/jpeg');
 const png=await make('large-alpha.png',789,786,true,'image/png');
 const opaquePng=await make('large-opaque.png',789,786,false,'image/png');
 const webp={name:'large-alpha.webp',mimeType:'image/webp',buffer:Buffer.from('UklGRlIAAABXRUJQVlA4TEYAAAAvFEPEEA8wYIM9OPMf8FDQSFKDE6TgXxUCep+I/k9AbmDkP/7jP/7bnFIolf/4j//4j//4j//4j//473OpsvzHf/zHf7sE','base64')};
 async function upload(file){
  const picker=p.waitForEvent('filechooser');await p.locator('#card-upload-image').tap();await(await picker).setFiles(file);
  await p.waitForFunction(()=>document.getElementById('cardStatus').textContent.includes('图片已进入草稿'));
  const status=await p.locator('#cardStatus').innerText();await p.locator('#mao-card-preview').scrollIntoViewIfNeeded();
  await p.waitForFunction(()=>{const im=document.querySelector('#cardSample img.mao-chat-decoration');return im&&im.complete&&im.naturalWidth>0});
  return {status,info:await p.locator('#cardSample img.mao-chat-decoration').evaluate(im=>({w:im.naturalWidth,h:im.naturalHeight}))};
 }
 async function measureImage(){return p.locator('#cardSample img.mao-chat-decoration').evaluate(im=>{const c=document.createElement('canvas');c.width=im.naturalWidth;c.height=im.naturalHeight;const x=c.getContext('2d');x.drawImage(im,0,0);return {center:[...x.getImageData(c.width>>1,c.height>>1,1,1).data],edge:[...x.getImageData(5,5,1,1).data]};});}
 let r=await upload(png);assert.deepEqual(r.info,{w:512,h:510});assert.equal(await p.locator('#card-edit-imageOpacity').inputValue(),'100');
 let px=await measureImage();assert.equal(px.center[3],0);assert.equal(px.edge[3],255);
 console.log('large PNG alpha preserved',r.info);
 r=await upload(webp);assert.deepEqual(r.info,{w:512,h:510});px=await measureImage();assert.equal(px.center[3],0);assert.equal(px.edge[3],255);console.log('large static WebP alpha preserved',r.info);
 r=await upload(opaquePng);assert.deepEqual(r.info,{w:512,h:510});assert.match(r.status,/无透明像素/);assert.equal(await p.locator('#card-edit-imageOpacity').inputValue(),'45');assert.equal((await measureImage()).center[3],255);
 r=await upload(jpg);assert.deepEqual(r.info,{w:509,h:512});assert.match(r.status,/无透明像素/);assert.equal((await measureImage()).center[3],255);
 console.log('opaque JPEG and PNG accepted without false alpha',r.info);
 // Optional owner photos stay local and are never committed as fixtures.
 // Only dimensions/alpha are reported. This block isn't used by CI.
 for(const path of [process.env.OWNER_FRAME_JPG,process.env.OWNER_FRAME_PNG].filter(Boolean)){
  r=await upload(path);assert.match(r.status,/无透明像素/);assert.equal(Math.max(r.info.w,r.info.h),512);assert.equal((await measureImage()).center[3],255);console.log('owner original local decode, opaque retained',r.info);
 }
 // Return to synthetic sample before screenshot / saved reference.
 await upload(jpg);
 await p.locator('[data-frame-preset="smart"]').tap();assert.equal(await p.locator('#card-edit-imageScale').inputValue(),'120');
 await p.locator('[data-frame-preset="circle-hole"]').tap();
 await p.locator('#mao-card-preview').scrollIntoViewIfNeeded();
 const preview=p.locator('#cardSample .mao-decor-preview');
 assert.equal(await p.locator('#card-edit-holeMode').inputValue(),'circle');assert.equal(await preview.evaluate(el=>getComputedStyle(el.querySelector('.photo')).borderRadius),'50%');
 function screenshotPixel(buffer){return p.evaluate(async bytes=>{const im=new Image(),url=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:'image/png'}));try{im.src=url;await im.decode();const c=document.createElement('canvas');c.width=im.naturalWidth;c.height=im.naturalHeight;const x=c.getContext('2d');x.drawImage(im,0,0);return [...x.getImageData(c.width>>1,c.height>>1,1,1).data];}finally{URL.revokeObjectURL(url)}},[...buffer]);}
 let holePixel=await screenshotPixel(await preview.screenshot());assert.ok(Math.abs(holePixel[0]-holePixel[1])<8&&holePixel[0]>180,'rounded center reveals grey avatar '+holePixel);
 const art=preview.locator('img.mao-avatar-frame');const circleMask=await art.evaluate(el=>getComputedStyle(el).maskImage||getComputedStyle(el).webkitMaskImage);assert.match(circleMask,/radial-gradient/);
 await p.locator('[data-frame-preset="square-hole"]').tap();await p.locator('#mao-card-preview').scrollIntoViewIfNeeded();assert.equal(await preview.evaluate(el=>getComputedStyle(el.querySelector('.photo')).borderRadius),'0px');
 const squareMask=await art.evaluate(el=>getComputedStyle(el).maskImage||getComputedStyle(el).webkitMaskImage);assert.match(squareMask,/linear-gradient/);assert.ok((squareMask.match(/linear-gradient/g)||[]).length===4);
 holePixel=await screenshotPixel(await preview.screenshot());assert.ok(Math.abs(holePixel[0]-holePixel[1])<8&&holePixel[0]>180,'square center reveals grey avatar '+holePixel);
 await p.locator('[data-frame-preset="restore-hole"]').tap();await p.locator('#mao-card-preview').scrollIntoViewIfNeeded();
 const restored=await screenshotPixel(await preview.screenshot());assert.ok(restored[0]-restored[1]>50,'disabling hole restores original red image '+restored);
 assert.equal((await measureImage()).center[3],255,'display-only holes never alter saved bytes');
 await p.locator('[data-frame-preset="circle-hole"]').tap();
 const bodyScale=p.locator('#card-edit-avatarScale').locator('..').locator('..').locator('.wb-safe-value');await bodyScale.fill('132');await bodyScale.press('Tab');
 const frameScale=p.locator('#card-edit-imageScale').locator('..').locator('..').locator('.wb-safe-value');await frameScale.fill('112');await frameScale.press('Tab');
 await p.locator('#card-edit-avatarShape').selectOption('rounded');
 const metrics=el=>{const photo=el.querySelector('.photo'),frame=el.querySelector('.mao-avatar-frame');return {radius:getComputedStyle(photo).borderRadius,body:getComputedStyle(photo).transform,frame:getComputedStyle(frame).width,base:el.getBoundingClientRect().width,mask:getComputedStyle(frame).maskImage||getComputedStyle(frame).webkitMaskImage}};
 await p.locator('#mao-card-preview').scrollIntoViewIfNeeded();await p.waitForFunction(()=>{const im=document.querySelector('#cardSample img.mao-avatar-frame');return im&&im.complete&&im.naturalWidth>0});
 const spec=await preview.evaluate(metrics);assert.equal(spec.radius,'22%');assert.match(spec.body,/1\.32/);assert.match(spec.mask,/radial-gradient/);
 await p.locator('#cardCodeRead').count();await p.locator('#cardExchange summary').tap();await p.locator('#cardCodeRead').tap();const code=JSON.parse(await p.locator('#cardCode').inputValue());assert.equal(code.values.avatarScale,132);assert.equal(code.values.imageScale,112);assert.equal(code.values.avatarShape,'rounded');assert.equal(code.values.holeMode,'circle');assert.ok(!Object.hasOwn(code.values,'image'));
 assert.equal(await p.evaluate(id=>MaoMessageCardStyle.entry('myAvatarFrame','role',id),role),null,'only draft before explicit apply');
 for(const w of [360,375,390,393,412,430,600,768]){await p.setViewportSize({width:w,height:w>=600?960:818});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'overflow '+w);}
 await p.setViewportSize({width:411,height:818});await p.locator('#cardExchange summary').tap();await p.evaluate(()=>document.querySelector('.card-scroll').scrollTop=0);
 if(process.env.WB_FRAME_SHOT){await p.screenshot({path:process.env.WB_FRAME_SHOT});await p.locator('#cardBasicSection').evaluate(e=>e.scrollIntoView({block:'start'}));await p.screenshot({path:process.env.WB_FRAME_SHOT.replace(/\.png$/,'-controls.png')});}
 await p.locator('#cardApply').tap();const saved=await p.evaluate(id=>MaoMessageCardStyle.resolve('myAvatarFrame','role',id),role);assert.equal(saved.holeMode,'circle');assert.equal(saved.avatarScale,132);assert.equal(saved.imageScale,112);
 assert.equal(await p.evaluate(id=>MaoMessageCardStyle.resolve('myAvatarFrame','role',id),other),null);
 await p.goto(server.origin+'/chat/v21/r21.html?chat='+role);
 await p.waitForFunction(()=>{const x=document.querySelector('#chatStream .msg.me > .chat-avatar-mini img.mao-avatar-frame');return x&&x.complete&&x.naturalWidth>0});
 const actual=await p.locator('#chatStream .msg.me > .chat-avatar-mini').filter({has:p.locator('img.mao-avatar-frame')}).last().evaluate(metrics);
 assert.equal(actual.radius,spec.radius);assert.equal(actual.body,spec.body);assert.equal(actual.mask,spec.mask);assert.ok(Math.abs(parseFloat(actual.frame)/actual.base-parseFloat(spec.frame)/spec.base)<.08,'relative frame scale consistent');
 await p.goto(editor);await p.locator('#cardScope').selectOption('role:'+role);await p.locator('#cardStop').tap();
 assert.equal(await p.evaluate(id=>MaoMessageCardStyle.resolve('myAvatarFrame','role',id),role),null);
 assert.deepEqual(errors,[]);console.log('PASS large PNG/JPEG/WebP-ready static normalization, opaque hint, alpha preservation, optional circular/square mask restore, editor and real R21 shape scale, role isolation, eight widths',apple?'WebKit':'Chromium');await ctx.close();
}finally{await browser.close();await server.close()}
