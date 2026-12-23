import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer(),browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
 const A='MAO-AAAAAAAAAAAA',B='MAO-BBBBBBBBBBBB',seed={ai_custom_characters:JSON.stringify([{id:'role-alpha',name:'角色甲',persona:'alpha'}]),'chat_history_role-alpha':JSON.stringify([{mid:'role-alpha-1',role:'assistant',senderId:'role-alpha',senderName:'角色甲',type:'text',text:'真实测试原文',time:1700000000000},{mid:'role-alpha-2',role:'user',senderId:'me',type:'text',text:'原文不改',time:1700000000001}]),maomao_theme_studio_v1:JSON.stringify({v:1,enabled:{list:true,detail:true},list:{itemBg:'#ffeecc',headerBg:'#1d2d3d'},detail:{chatBg:'#abcdef'},presets:[]})};
 async function account(id){const p=await ctx.newPage();p.setDefaultTimeout(30000);await p.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id,role:'user',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();const res=await r.fetch(),html=await res.text(),tags='<meta name="mao-account-id" content="'+id+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script><script>(function(){var seed='+JSON.stringify(seed)+';for(var k in seed)if(localStorage.getItem(k)===null)localStorage.setItem(k,seed[k]);})();</script>';return r.fulfill({response:res,body:html.replace(/<head\b[^>]*>/i,h=>h+tags)});});return p;}
 async function list(p){await p.goto(server.origin+'/chat/v21/home.html');await p.locator('#conversationList .conversation').first().waitFor();}
 async function detail(p){await p.goto(server.origin+'/chat/v21/r21.html?chat=role-alpha&name='+encodeURIComponent('角色甲')+'&type=role');await p.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='role-alpha'&&document.querySelector('#chatStream .msg.me'));}
 async function style(p,q,prop){return p.locator(q).first().evaluate((el,k)=>getComputedStyle(el)[k],prop);}
 async function edit(p,id,value){const el=p.locator('#edit-'+id),d=p.locator('details.field-folder:has(#edit-'+id+')');if(await d.getAttribute('open')===null)await d.locator('summary').tap();await el.fill(String(value));}

 const p=await account(A);p.on('dialog',d=>d.accept());await p.goto(server.origin+'/theme-studio/theme-studio.html?workbench=1&panel=list');
 const ch=p.waitForEvent('filechooser');await p.locator('.image-slot').first().locator('.image-actions button').first().tap();await (await ch).setFiles('chat/chat/assets/r21-ridge.jpg');
 await p.waitForFunction(()=>document.querySelector('.image-slot .image-copy small')?.textContent==='已选择本机图片');
 await p.locator('#applyButton').tap();const id=await p.evaluate(()=>MAOMAOThemeStudio.read().list.coverImage);
 const before=await p.evaluate(async id=>{const r=await new PhoneStorage.MediaRepository().getAsset(id);return Array.from(new Uint8Array(await r.value.blob.arrayBuffer()))},id);
 assert.ok(before.length>100);
 await p.addScriptTag({url:server.origin+'/settings/js/backup-modules.js'});await p.addScriptTag({url:server.origin+'/settings/js/backup.js'});
 await p.evaluate(()=>{const toast=document.createElement('div');toast.id='toastBox';document.body.append(toast);const create=URL.createObjectURL;URL.createObjectURL=function(blob){if(blob.type==='application/json')window.__exportJSON=blob.text();return create.call(URL,blob)};const click=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(this.download)return;return click.call(this)}});
 await p.evaluate(()=>MAOMAOBackupEngine.exportScope('themes'));
 const backup=await p.evaluate(async()=>JSON.parse(await window.__exportJSON));assert.equal(backup.__backup.complete,true);
 const item=backup.indexedDB['maomao-assets'].blobs.find(x=>x.assetId===id);assert.equal(item.blobStorage,'bytes-v1');assert.deepEqual([...Buffer.from(item.blob,'base64')],before);
 await p.evaluate(async id=>{const db=await new Promise((res,rej)=>{const r=indexedDB.open('maomao-assets',2);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});await new Promise((res,rej)=>{const t=db.transaction('blobs','readwrite'),s=t.objectStore('blobs'),r=s.get(id);r.onsuccess=()=>{const v=r.result;v.blob=new Uint8Array(v.blob.byteLength).buffer;s.put(v)};t.oncomplete=res;t.onerror=()=>rej(t.error)});db.close()},id);
 const altered=await p.evaluate(async id=>Array.from(new Uint8Array(await (await new PhoneStorage.MediaRepository().getAsset(id)).value.blob.arrayBuffer())),id);assert.notDeepEqual(altered,before);
 await p.evaluate(obj=>MAOMAOBackupEngine.importFile(new File([JSON.stringify(obj)],'theme-test.json',{type:'application/json'}),'themes'),backup);
 await p.waitForFunction(()=>document.getElementById('toastBox')?.textContent.includes('导入成功'),null,{timeout:45000});
 const restored=await p.evaluate(async id=>Array.from(new Uint8Array(await (await new PhoneStorage.MediaRepository().getAsset(id)).value.blob.arrayBuffer())),id);assert.deepEqual(restored,before);
 console.log('PASS real Theme Studio image upload, actual theme backup/export base64 and full byte-equivalent restore through formal engine',apple?'WebKit':'Chromium');await ctx.close();
}finally{await browser.close();await server.close()}
