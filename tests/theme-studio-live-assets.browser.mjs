import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer(),browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
 const A='MAO-AAAAAAAAAAAA',B='MAO-BBBBBBBBBBBB',seed={ai_custom_characters:JSON.stringify([{id:'role-alpha',name:'角色甲',persona:'alpha'}]),'chat_history_role-alpha':JSON.stringify([{mid:'role-alpha-1',role:'assistant',senderId:'role-alpha',senderName:'角色甲',type:'text',text:'真实测试原文',time:1700000000000},{mid:'role-alpha-2',role:'user',senderId:'me',type:'text',text:'原文不改',time:1700000000001}]),maomao_theme_studio_v1:JSON.stringify({v:1,enabled:{list:true,detail:true},list:{itemBg:'#ffeecc',headerBg:'#1d2d3d'},detail:{chatBg:'#abcdef'},presets:[]})};
 async function account(id){const p=await ctx.newPage();p.setDefaultTimeout(30000);await p.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id,role:'user',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();const res=await r.fetch({maxRetries:2}),html=await res.text(),tags='<meta name="mao-account-id" content="'+id+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script><script>(function(){var seed='+JSON.stringify(seed)+';for(var k in seed)if(localStorage.getItem(k)===null)localStorage.setItem(k,seed[k]);})();</script>';return r.fulfill({response:res,body:html.replace(/<head\b[^>]*>/i,h=>h+tags)});});return p;}
 async function list(p){await p.goto(server.origin+'/chat/v21/home.html');await p.locator('#conversationList .conversation').first().waitFor();}
 async function detail(p){await p.goto(server.origin+'/chat/v21/r21.html?chat=role-alpha&name='+encodeURIComponent('角色甲')+'&type=role');await p.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='role-alpha'&&document.querySelector('#chatStream .msg.me'));}
 async function style(p,q,prop){return p.locator(q).first().evaluate((el,k)=>getComputedStyle(el)[k],prop);}
 async function edit(p,id,value){const el=p.locator('#edit-'+id),d=p.locator('details.field-folder:has(#edit-'+id+')');if(await d.getAttribute('open')===null)await d.locator('summary').tap();await el.fill(String(value));}
 const p=await account(A),q=await account(B); const requests=[];
 p.on('request',r=>{if(r.url().includes('theme-studio-assets.js'))requests.push(r.url());});
 const assetReq=()=>requests.length;
 await list(p);assert.equal(assetReq(),0,'legacy enabled must not load images');
 await p.goto(server.origin+'/theme-studio/theme-studio.html?workbench=1&panel=list');
 async function upload(p,n,f){
  const file=p.waitForEvent('filechooser');await p.locator('.image-slot').nth(n).locator('.image-actions button').first().tap();await (await file).setFiles(f);
  await p.waitForFunction(i=>document.querySelectorAll('.image-slot .image-copy small')[i]?.textContent==='已选择本机图片',n);
 }
 await upload(p,0,'chat/chat/assets/r21-ridge.jpg');await upload(p,1,'chat/chat/assets/r21-snow.jpg');console.log('real list upload complete');
 await p.locator('#applyButton').tap();const listIds=await p.evaluate(()=>{const s=window.MAOMAOThemeStudio.read();return [s.list.coverImage,s.list.listImage]});assert.ok(listIds.every(x=>/^as_[A-Z2-7]{32}$/.test(x)));
 const prior=assetReq();await list(p);await p.locator('html[data-ts-list-cover="1"][data-ts-list-paper="1"]').waitFor();
 assert.equal(assetReq(),prior+1,'exactly one lazy loader after true opt-in');
 assert.match(await style(p,'#homeCover','backgroundImage'),/blob:/);assert.match(await style(p,'#p-home>.scroll','backgroundImage'),/blob:/);
 await p.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))});await p.waitForFunction(()=>!document.documentElement.hasAttribute('data-ts-list-cover')&&!document.documentElement.hasAttribute('data-ts-list-paper'));
 await p.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))});await p.locator('html[data-ts-list-cover="1"][data-ts-list-paper="1"]').waitFor();
 await p.reload();await p.locator('html[data-ts-list-cover="1"][data-ts-list-paper="1"]').waitFor();console.log('actual list images refresh/hide complete');
 // Account B has no access even if a copied identifier is maliciously inserted.
 await list(q);assert.equal(await q.locator('html[data-ts-list-cover]').count(),0);
 await q.evaluate(ids=>{var s=window.MAOMAOThemeStudio.read();s.list.coverImage=ids[0];s.list.listImage=ids[1];s.liveEnabled.list=true;window.MAOMAOThemeStudio.save(s);window.dispatchEvent(new Event('maomao:chat-theme-change'))},listIds);
 await q.waitForFunction(()=>!!window.MAOMAOThemeStudioAssets);await q.waitForTimeout(500);assert.equal(await q.locator('html[data-ts-list-cover]').count(),0);assert.equal(await q.locator('html[data-ts-list-paper]').count(),0);console.log('account isolation complete');
 await p.goto(server.origin+'/theme-studio/theme-studio.html?workbench=1&panel=detail');await upload(p,0,'chat/chat/assets/r21-forest.jpg');await p.locator('#applyButton').tap();console.log('real detail upload complete');
 await detail(p);await p.locator('html[data-ts-detail-image="1"]').waitFor();assert.match(await style(p,'#chatStream','backgroundImage'),/blob:/);console.log('detail actual image rendered');
 // The role-specific original wallpaper takes precedence, and route hiding releases the lease.
 await p.evaluate(()=>document.querySelector('#p-chat').classList.add('r3-wallpaper-active'));await p.waitForFunction(()=>!document.documentElement.hasAttribute('data-ts-detail-image'));
 await p.evaluate(()=>document.querySelector('#p-chat').classList.remove('r3-wallpaper-active'));await p.locator('html[data-ts-detail-image="1"]').waitFor();
 await p.locator('#p-chat .chat-head button').last().tap();await p.waitForFunction(()=>!document.documentElement.hasAttribute('data-ts-detail-image'));assert.equal(await p.locator('#p-chat.active').count(),0);
 await p.evaluate(()=>backPage());await p.locator('html[data-ts-detail-image="1"]').waitFor();assert.match(await p.locator('#chatStream').innerText(),/真实测试原文/);
 await p.goto(server.origin+'/theme-studio/theme-studio.html?workbench=1&panel=detail');await p.locator('#disableButton').tap();await detail(p);assert.equal(await p.locator('html[data-ts-detail-image]').count(),0);
 await p.goto(server.origin+'/theme-studio/theme-studio.html?workbench=1&panel=list');await p.locator('#disableButton').tap();await list(p);assert.equal(await p.locator('html[data-ts-list-cover]').count(),0);
 console.log('PASS actual photo upload/apply R34/R21, visibility lifecycle, role wallpaper precedence, same ID foreign account isolation, refresh and stop',apple?'WebKit':'Chromium');await ctx.close();
}finally{await browser.close();await server.close()}
