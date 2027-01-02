import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer(),browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
const samples=JSON.parse(readFileSync(new URL('./fixtures/animated-beauty-fixtures.json',import.meta.url),'utf8'));
const A='MAO-AAAAAAAAAAAA',B='MAO-BBBBBBBBBBBB',seed={ai_custom_characters:JSON.stringify([{id:'role-alpha',name:'角色甲',persona:'甲'},{id:'role-beta',name:'角色乙',persona:'乙'}])};
for(const id of ['role-alpha','role-beta']){
 seed['chat_history_'+id]=JSON.stringify(Array.from({length:id==='role-alpha'?800:12},(_,i)=>({mid:id+i,role:i%2?'assistant':'user',senderId:i%2?id:'me',type:'text',text:'原文 '+i+' 雪落下来，听见了吗？'.repeat(2),time:1700000000000+i})));
 seed['v21_chat_settings_'+id]=JSON.stringify({chatAvatar:true,chatPortraits:{self:true,role:true},textSnow:false});
}
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'no-preference'});
 await ctx.addInitScript(()=>{const create=URL.createObjectURL,release=URL.revokeObjectURL;window.__decorURLs=new Set();URL.createObjectURL=function(b){const u=create.call(URL,b);if(b.type==='image/gif'||b.type==='image/webp')window.__decorURLs.add(u);return u;};URL.revokeObjectURL=function(u){window.__decorURLs.delete(u);return release.call(URL,u);};});
 async function acct(id){const p=await ctx.newPage();p.setDefaultTimeout(25000);await p.route('**/*',async r=>{const u=new URL(r.request().url());if(u.protocol==='blob:'||u.protocol==='data:')return r.continue();if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id,role:'user',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();const res=await r.fetch({maxRetries:2}),h=await res.text(),tags='<meta name="mao-account-id" content="'+id+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script><script>(function(){var seed='+JSON.stringify(seed)+';for(var k in seed)if(localStorage.getItem(k)===null)localStorage.setItem(k,seed[k]);})();</script>';return r.fulfill({response:res,body:h.replace(/<head\b[^>]*>/i,x=>x+tags)});});return p;}
 const p=await acct(A),q=await acct(B);
 async function gotoStable(p,url){for(let i=0;;i++){try{await p.goto(url);return;}catch(e){if(i>=2||!/interrupted by another navigation/.test(e.message))throw e;await p.waitForLoadState('load').catch(()=>{});}}}
 async function editor(p){await gotoStable(p,server.origin+'/theme-studio/message-cards.html');await p.waitForFunction(()=>window.MaoMessageCardStyle&&window.__MAO_ACCOUNT_SCOPE__?.ready);}
 await editor(p);
 const ids={};
 for(const [kind,format] of [['myAvatarFrame','gif'],['partnerAvatarFrame','png'],['myBubbleMotion','webp'],['partnerBubbleMotion','gif']]){
  await p.locator('#cardKind').selectOption(kind);await p.locator('#cardScope').selectOption('role:role-alpha');
  const chooser=p.waitForEvent('filechooser');await p.locator('#card-upload-image').tap();await(await chooser).setFiles({name:'decoration.'+format,mimeType:'image/'+format,buffer:Buffer.from(samples[format],'base64')});
  await p.waitForFunction(()=>document.getElementById('cardStatus').textContent.includes('图片已进入草稿'));
  await p.locator('#mao-card-preview').scrollIntoViewIfNeeded();
  await p.waitForFunction(()=>document.querySelector('#cardSample img.mao-chat-decoration')?.naturalWidth===144);
  assert.equal(await p.evaluate(k=>MaoMessageCardStyle.entry(k,'role','role-alpha'),kind),null);
  await p.locator('#cardApply').tap();await p.waitForFunction(k=>/^as_[A-Z2-7]{32}$/.test(MaoMessageCardStyle.entry(k,'role','role-alpha')?.values?.image||''),kind);ids[kind]=await p.evaluate(k=>MaoMessageCardStyle.entry(k,'role','role-alpha').values.image,kind);
  assert.match(ids[kind],/^as_[A-Z2-7]{32}$/);
  if(process.env.SHOTS&&kind==='myAvatarFrame')await p.screenshot({path:process.env.SHOTS+'-'+(apple?'webkit':'chromium')+'-frame-editor.png'});console.log('uploaded real',kind,format);
 }
 for(const w of [360,375,390,393,412,430,600,768]){await p.setViewportSize({width:w,height:w>=600?960:844});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'overflow '+w);}
 await p.setViewportSize({width:390,height:844});
 if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'-'+(apple?'webkit':'chromium')+'-editor.png'});
 // Real package path and same exact binary export/import under different accounts.
 async function works(p){await gotoStable(p,server.origin+'/theme-studio/works.html');await p.waitForFunction(()=>window.MaoThemePackage&&window.PhoneStorage?.MediaRepository);}
 await works(p);
 const exported=await p.evaluate(async()=>{const saved=await MaoThemePackage.save('装饰图作品','role','role-alpha',['cards']);if(!saved.ok)throw Error(saved.error);const file=await MaoThemePackage.exportFile(saved.value.id);if(!file.ok)throw Error(file.error);return file.value.blob.text();});
 const pack=JSON.parse(exported);assert.equal(Object.keys(pack.manifest.parts.cards).length,4);assert.ok(pack.assets.some(x=>x.mime==='image/gif'));assert.ok(pack.assets.some(x=>x.mime==='image/webp'));
 // Real backup engine preserves exact GIF/WebP/PNG original bytes, including alpha.
 p.on('dialog',d=>d.accept());
 await p.addScriptTag({url:server.origin+'/settings/js/backup-modules.js'});await p.addScriptTag({url:server.origin+'/settings/js/backup.js'});
 await p.evaluate(()=>{const toast=document.createElement('div');toast.id='toastBox';document.body.append(toast);const create=URL.createObjectURL;URL.createObjectURL=function(blob){if(blob.type==='application/json')window.__exportBackup=blob.text();return create.call(URL,blob);};const click=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(this.download)return;return click.call(this);};});
 await p.evaluate(()=>{window.__exportBackup=null;MAOMAOBackupEngine.exportScope('themes');});await p.waitForFunction(()=>window.__exportBackup);
 const backup=await p.evaluate(async()=>JSON.parse(await window.__exportBackup));assert.equal(backup.__backup.complete,true);
 for(const image of pack.assets){const saved=backup.indexedDB['maomao-assets'].blobs.find(x=>x.assetId===image.id);assert.equal(saved.blobStorage,'bytes-v1');assert.equal(saved.blob,image.base64);}
 await p.evaluate(obj=>MAOMAOBackupEngine.importFile(new File([JSON.stringify(obj)],'frames-backup.json',{type:'application/json'}),'themes'),backup);
 await p.waitForFunction(()=>document.getElementById('toastBox')?.textContent.includes('导入成功'),null,{timeout:45000});
 const rawRestored=await p.evaluate(async ids=>{const repo=new PhoneStorage.MediaRepository(),out={};for(const id of ids){const r=await repo.getAsset(id);out[id]=Array.from(new Uint8Array(await r.value.blob.arrayBuffer()));}return out;},pack.assets.map(x=>x.id));for(const x of pack.assets)assert.deepEqual(rawRestored[x.id],Array.from(Buffer.from(x.base64,'base64')));
 console.log('backup original animation and alpha bytes restored');
 await works(q);
 const imported=await q.evaluate(async(s)=>{const api=MaoThemePackage,p=await api.importFile(new File([s],'frames.json',{type:'application/json'}));if(!p.ok)throw Error(p.error);if(MaoMessageCardStyle.entry('myAvatarFrame','role','role-alpha'))throw Error('import auto-applied');return api.apply(p.value.id,'role','role-alpha',['cards']);},exported);
 assert.equal(imported.ok,true,imported.error);
 async function enter(p,id='role-alpha'){await gotoStable(p,server.origin+'/chat/v21/r21.html?chat='+id+'&type=role&name='+encodeURIComponent(id));await p.waitForFunction(id=>window.MaoV21Chat?.current()?.id===id&&document.querySelector('#chatStream .chat-avatar-mini'),id);}
 await enter(p);await p.waitForFunction(()=>['myAvatarFrame','partnerAvatarFrame','myBubbleMotion','partnerBubbleMotion'].every(k=>Array.from(document.querySelectorAll('[data-mao-decoration-active="'+k+'"] img.mao-chat-decoration')).some(el=>el.naturalWidth===144))).catch(async e=>{console.log(await p.evaluate(()=>({scroll:document.getElementById('chatStream').scrollTop,avatars:Array.from(document.querySelectorAll('.msg.me > .chat-avatar-mini')).slice(-5).map(e=>({r:e.getBoundingClientRect().toJSON(),kind:e.dataset.maoDecorationActive})),stream:document.getElementById('chatStream').getBoundingClientRect().toJSON(),active:Array.from(document.querySelectorAll('[data-mao-decoration-active]')).map(e=>[e.dataset.maoDecorationActive,e.getBoundingClientRect().toJSON()])})));throw e;});
 const live=await p.evaluate(()=>({nodes:document.querySelectorAll('#chatStream .mao-chat-decoration').length,urls:window.__decorURLs.size,images:Array.from(document.querySelectorAll('#chatStream .mao-chat-decoration')).map(e=>({kind:e.parentElement.dataset.maoDecorationActive,source:e.src,pe:getComputedStyle(e).pointerEvents,loaded:e.naturalWidth}))}));
 console.log('real visible decorations',JSON.stringify(live));assert.ok(live.nodes>0&&live.nodes<=24&&live.urls<=3);assert.ok(live.images.every(x=>x.source.startsWith('blob:')&&x.pe==='none'));
 assert.ok(await p.evaluate(()=>{const r=document.getElementById('chatStream').getBoundingClientRect();return Array.from(document.querySelectorAll('#chatStream .mao-chat-decoration')).every(img=>{const b=img.parentElement.getBoundingClientRect();return b.top<r.bottom&&b.bottom>r.top;});}));
 assert.ok(live.images.some(x=>x.kind==='myAvatarFrame'));assert.ok(live.images.some(x=>x.kind==='partnerAvatarFrame'));assert.ok(live.images.some(x=>x.kind==='myBubbleMotion'));
 const originalHistory=await p.evaluate(()=>localStorage.getItem('chat_history_role-alpha'));
 if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'-'+(apple?'webkit':'chromium')+'-chat.png'});
 for(let i=0;i<10;i++){await p.evaluate(i=>{const s=document.getElementById('chatStream');s.scrollTop=i%2?0:s.scrollHeight;},i);await p.waitForFunction(()=>document.querySelectorAll('#chatStream .mao-chat-decoration').length<=24);}
 for(let i=0;i<60;i++){
  const reached=await p.evaluate(()=>{const s=document.getElementById('chatStream');s.scrollTop=0;return /原文 0\D/.test(s.innerText);});
  await p.waitForFunction(()=>document.querySelectorAll('#chatStream .mao-chat-decoration').length<=24);
  if(reached)break;
 }
 assert.equal(await p.evaluate(()=>window.chatLoadedRange()?.start),0,'actual 800-record history reached without decoration growth');console.log('full scroll loaded',await p.locator('#chatStream [data-archive-message]').count(),'real rows');
 // Original avatar hit target remains available through a pointer-transparent
 // frame, and the existing overlay must suspend animation while open.
 await p.evaluate(()=>{const s=document.getElementById('chatStream');s.scrollTop=s.scrollHeight;});
 await p.waitForFunction(()=>document.querySelector('[data-mao-decoration-active="partnerAvatarFrame"] img')?.naturalWidth===144);
 const activeAvatar=p.locator('[data-mao-decoration-active="partnerAvatarFrame"]').first();
 await activeAvatar.tap();
 await p.waitForFunction(()=>document.querySelector('#overlay.active')||document.querySelector('#p-chat:not(.active)'));
 await p.waitForFunction(()=>document.querySelectorAll('#chatStream .mao-chat-decoration').length===0&&window.__decorURLs.size===0);
 await p.evaluate(()=>{if(document.querySelector('#overlay.active'))closeOverlay();else backPage();});
 await p.waitForFunction(()=>document.querySelector('#chatStream .mao-chat-decoration'));
 await p.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));});
 await p.waitForFunction(()=>document.querySelectorAll('#chatStream .mao-chat-decoration').length===0&&window.__decorURLs.size===0);
 for(let i=0;i<8;i++){await p.waitForTimeout(50);assert.equal(await p.evaluate(()=>window.__decorURLs.size),0);}
 await p.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});await p.waitForFunction(()=>document.querySelector('#chatStream .mao-chat-decoration'));
 await p.emulateMedia({reducedMotion:'reduce'});await p.waitForFunction(()=>!document.querySelector('[data-mao-decoration-active="myAvatarFrame"],[data-mao-decoration-active="myBubbleMotion"],[data-mao-decoration-active="partnerBubbleMotion"]')&&window.__decorURLs.size===0);
 assert.equal(await p.evaluate(()=>window.__decorURLs.size),0);
 assert.equal(await p.evaluate(()=>localStorage.getItem('chat_history_role-alpha')),originalHistory);
 await p.emulateMedia({reducedMotion:'no-preference'});
 await enter(p,'role-beta');assert.equal(await p.locator('#chatStream .mao-chat-decoration').count(),0,'role isolation');
 await enter(q);await q.waitForFunction(()=>document.querySelector('#chatStream .mao-chat-decoration'));
 await editor(p);await p.locator('#cardKind').selectOption('myAvatarFrame');await p.locator('#cardScope').selectOption('role:role-alpha');await p.locator('#cardStop').tap();
 await enter(p);await p.waitForFunction(()=>document.querySelector('[data-mao-decoration-active="partnerAvatarFrame"]')&&!document.querySelector('[data-mao-decoration-active="myAvatarFrame"]'));
 assert.equal(await p.locator('[data-mao-decoration-active="myAvatarFrame"]').count(),0);assert.ok(await p.locator('[data-mao-decoration-active="partnerAvatarFrame"]').count()>0);
 console.log('PASS real transparent animated frames, role-specific save/import/apply, visible bounded 800 history, offscreen and hidden revocation, reduced-motion, original history retained',apple?'WebKit':'Chromium');await ctx.close();
}finally{await browser.close();await server.close();}
