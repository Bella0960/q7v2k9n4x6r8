import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer();
const browser=await (apple?webkit.launch({executablePath:process.env.WEBKIT_PATH}):chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
try{
 const context=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
 await context.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();const res=await r.fetch({maxRetries:2}),html=await res.text();return r.fulfill({response:res,body:html.replace(/<head\b[^>]*>/i,h=>h+'<meta name="mao-account-id" content="MAO-FOUNDER000001"><meta name="mao-account-role" content="super_admin"><script src="/shared/js/mao-account-scope.js"></script>')});});
 await context.addInitScript(()=>{if(localStorage.getItem('__blocked_state_seed'))return;localStorage.setItem('__blocked_state_seed','1');localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'a',name:'甲'},{id:'b',name:'乙'}]));localStorage.setItem('chat_blocked_ids','["b"]');localStorage.setItem('v21_chat_settings_a','{"blocked":true,"mute":true}');localStorage.setItem('chat_history_a','[{"mid":"old","role":"user","type":"text","text":"原记录","time":1}]');});
 const page=await context.newPage();page.setDefaultTimeout(15000);
 const rows=page.locator('#blockedRows button');
 async function profile(){await page.goto(server.origin+'/profile/profile.html');await page.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready);await page.tap('#archiveMeBlocked');}
 async function chat(id){await page.goto(server.origin+'/chat/v21/r21.html?chat='+id+'&name='+encodeURIComponent(id==='a'?'甲':'乙'));await page.locator('#p-chat.active').waitFor();await page.waitForFunction(id=>MaoV21Chat.current()?.id===id&&window.__MAO_ACCOUNT_SCOPE__?.ready,id);}
 await profile();assert.equal(await rows.count(),2);assert.match(await rows.filter({hasText:'甲'}).innerText(),/甲/);
 page.once('dialog',d=>d.accept());await rows.filter({hasText:'甲'}).tap();assert.equal(await rows.count(),1);
 assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('v21_chat_settings_a'))),{blocked:false,mute:true});
 await chat('b');assert.equal(await page.evaluate(()=>MaoV21Chat.chatSettings('b').blocked),true);
 await chat('a');assert.equal(await page.evaluate(()=>MaoV21Chat.chatSettings('a').blocked),false);
 // The original danger sheet uses the existing confirmation action, no new UI.
 await page.evaluate(()=>v21R4Danger());await page.locator('#overlay .setting-row').filter({hasText:'拉黑 TA'}).tap();await page.locator('#overlay .actions .primary').tap();assert.equal(await page.evaluate(()=>MaoV21Chat.chatSettings('a').blocked),true);
 await profile();assert.equal(await rows.count(),2);
 page.once('dialog',d=>d.accept());await rows.filter({hasText:'甲'}).tap();assert.equal(await rows.count(),1);
 await chat('a');assert.equal(await page.evaluate(()=>MaoV21Chat.chatSettings('a').blocked),false);
 assert.match(await page.evaluate(()=>localStorage.getItem('chat_history_a')),/原记录/);
 // Corrupt legacy data is not silently replaced by a new block.
 assert.deepEqual(await page.evaluate(()=>{localStorage.setItem('chat_blocked_ids','{');const result=PhoneStorage.BlockedRoles.set('a',true);return [result,localStorage.getItem('chat_blocked_ids'),MaoV21Chat.chatSettings('a').blocked];}),[false,'{',false]);
 console.log('PASS legacy and canonical blacklist, chat/profile roundtrip, preserved conversation and corrupt storage',apple?'WebKit':'Chromium');
 await context.close();
}finally{await browser.close();await server.close();}
