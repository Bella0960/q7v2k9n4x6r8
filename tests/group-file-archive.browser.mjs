import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer();
const browser=await (apple?webkit.launch({executablePath:process.env.WEBKIT_PATH}):chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
try{
 const context=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce',acceptDownloads:true});
 await context.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();const res=await r.fetch({maxRetries:2}),html=await res.text();return r.fulfill({response:res,body:html.replace(/<head\b[^>]*>/i,h=>h+'<meta name="mao-account-id" content="MAO-FOUNDER000001"><meta name="mao-account-role" content="super_admin"><script src="/shared/js/mao-account-scope.js"></script>')});});
 await context.addInitScript(()=>{if(localStorage.getItem('__group_file_archive_seed'))return;localStorage.setItem('__group_file_archive_seed','1');
  const r={id:'A',name:'真实成员甲'};localStorage.setItem('ai_custom_characters',JSON.stringify([r]));localStorage.setItem('myProfile',JSON.stringify({nickname:'本人'}));
  localStorage.setItem('phone_groups',JSON.stringify([{id:'group-a',name:'甲群',members:[r],userMembership:'joined',settings:{secretIdentity:true}},{id:'group-b',name:'乙群',members:[r],userMembership:'joined',settings:{}}]));
  const file=(mid,name,more={})=>({mid,type:'file',role:'assistant',memberId:'A',name:r.name,time:1,file:{name,kind:'TXT',size:4,created:true,text:'真实附件',url:'data:text/plain;charset=utf-8,%E7%9C%9F%E5%AE%9E%E9%99%84%E4%BB%B6'},...more});
  localStorage.setItem('chat_history_group-a',JSON.stringify([file('a1','甲群真实.txt'),file('a2','隐藏.txt',{hiddenInV21:true}),file('a3','私密.txt',{privateRoleId:'A'}),file('a4','已撤回.txt',{type:'recalled'}),file('a5','已删除.txt',{deleted:true})]));
  localStorage.setItem('chat_history_group-b',JSON.stringify([file('b1','乙群真实.txt')]));
 });
 const page=await context.newPage();page.setDefaultTimeout(15000);
 async function open(id,name){await page.goto(server.origin+'/chat/v21/r21.html?chat='+id+'&name='+encodeURIComponent(name)+'&type=group');await page.locator('#p-chat.active').waitFor();await page.waitForFunction(()=>MaoV21Chat.current()?.type==='group'&&window.__MAO_ACCOUNT_SCOPE__?.ready);await page.evaluate(()=>go('groupSettings'));await page.locator('#p-groupSettings.active').waitFor();await page.evaluate(()=>go('files'));await page.locator('#p-files.active').waitFor();}
 await open('group-a','甲群');const rows=page.locator('#p-files .file-row');assert.equal(await rows.count(),1);assert.match(await rows.first().innerText(),/甲群真实\.txt/);assert.doesNotMatch(await rows.first().innerText(),/真实成员甲/);assert.match(await rows.first().innerText(),/成员/);
 await rows.first().tap();await page.locator('#overlay.active').waitFor();assert.match(await page.locator('#overlay').innerText(),/真实附件/);const link=page.locator('#overlay .chat-file-download');assert.equal(await link.getAttribute('download'),'甲群真实.txt');assert.match(await link.getAttribute('href'),/^data:text\/plain/);await page.evaluate(()=>closeOverlay());
 // Recalled/removed while an archive is open must not be opened by stale row.
 await page.evaluate(()=>{const a=JSON.parse(localStorage.getItem('chat_history_group-a'));a[0].hiddenInV21=true;localStorage.setItem('chat_history_group-a',JSON.stringify(a));});await rows.first().tap();assert.equal(await page.locator('#overlay.active').count(),0);assert.equal(await rows.count(),0);
 await open('group-b','乙群');assert.equal(await rows.count(),1);assert.match(await rows.first().innerText(),/乙群真实/);assert.doesNotMatch(await page.locator('#p-files').innerText(),/甲群真实|静寂.*视觉参考包/);
 // Use the existing real chat file composer (no new upload path) and verify
 // the attachment appears in the archive and is still present after reload.
 await page.evaluate(()=>{go('chat');v21NewTextFile();});
 await page.locator('#v21FileName').fill('本次发送');await page.locator('#v21FileText').fill('正式文件内容');
 await page.locator('#overlay button').filter({hasText:'SEND'}).tap();
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('chat_history_group-b')).some(m=>m.file?.name==='本次发送.txt'));
 await open('group-b','乙群');assert.equal(await rows.count(),2);assert.match(await rows.last().innerText(),/本次发送.txt/);
 await rows.last().tap();await page.locator('#overlay.active').waitFor();assert.match(await page.locator('#overlay').innerText(),/正式文件内容/);assert.equal(await page.locator('#overlay .chat-file-download').getAttribute('download'),'本次发送.txt');await page.evaluate(()=>closeOverlay());
 await page.evaluate(()=>{const g=JSON.parse(localStorage.getItem('phone_groups'));g[1].userMembership='left';localStorage.setItem('phone_groups',JSON.stringify(g));});await rows.first().tap();assert.equal(await page.locator('#overlay.active').count(),0);assert.equal(await rows.count(),0);
 console.log('PASS real group file archive, hidden/private/removed filtering, secret identity, stale click, membership and group isolation',apple?'WebKit':'Chromium');
 await context.close();
}finally{await browser.close();await server.close();}
