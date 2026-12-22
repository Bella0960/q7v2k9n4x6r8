import assert from 'node:assert/strict';
import fs from 'node:fs';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',browser=await(apple?webkit:chromium).launch({executablePath:apple?undefined:process.env.CHROMIUM_PATH});
const server=await startPwaBuiltServer(),A='MAO-NOTIFYTEST0001',B='MAO-NOTIFYTEST0002';
try {
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
 const buf=fs.readFileSync('dist/profile/profile.html','utf8');
 const pages=[];
 async function open(account,role='user'){
   let p=await ctx.newPage();pages.push(p);p.setDefaultTimeout(15000);
   await p.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/profile/profile.html'){
     const tags='<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="'+role+'"><script src="/account/account-scope.js?v=2" data-mao-account-scope></script><script src="/shared/js/mao-account-scope.js?v=4" data-mao-account-scope></script>';
     return r.fulfill({contentType:'text/html',body:buf.replace(/<head\b[^>]*>/i,x=>x+tags)});
   }if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role,status:'active'}}});return r.continue();});
   await p.addInitScript(()=>{
     const originalSet=Storage.prototype.setItem,originalGet=Storage.prototype.getItem;
     window.__physicalHistoryReads=[];window.__unreadPolls=0;let hidden=false;Object.defineProperties(document,{hidden:{configurable:true,get:()=>hidden},visibilityState:{configurable:true,get:()=>hidden?'hidden':'visible'}});window.__notifyHidden=v=>{hidden=v;document.dispatchEvent(new Event('visibilitychange',{bubbles:true}))};
     Storage.prototype.getItem=function(k){const id=String(k).match(/chat_history_([^_]+)$/);if(id)window.__physicalHistoryReads.push(id[1]);return originalGet.call(this,k)};
     window.__observedWrites=[];window.__observedEvents=[];
     Storage.prototype.setItem=function(k,v){if(String(k).endsWith('chat_history_probe'))window.__observedWrites.push(String(k));return originalSet.call(this,k,v)};
     const oldInterval=window.setInterval;window.setInterval=function(fn,ms,...a){if(ms===1500&&fn.name==='tick'){window.__unreadPolls++;return 0}return oldInterval.call(this,fn,ms,...a)};
     window.addEventListener('storage',e=>{if(String(e.key).endsWith('chat_history_probe'))window.__observedEvents.push(e.key)});
   });
   await p.goto(server.origin+'/profile/profile.html');await p.waitForFunction(account=>window.__MAO_ACCOUNT_SCOPE__?.accountId===account&&window.__MAO_ACCOUNT_SCOPE__.ready===true&&window.ChatNotifier,account);
   return p;
 }
 const a1=await open(A);
 await a1.evaluate(()=>{const contacts=[{id:'probe',name:'合成角色'},...Array.from({length:47},(_,i)=>({id:'n'+i,name:'合成角色'+i}))];localStorage.setItem('ai_custom_characters',JSON.stringify(contacts));localStorage.setItem('cloud_devices',JSON.stringify({contact:false}));for(const c of contacts.slice(1)){localStorage.setItem('chat_history_'+c.id,JSON.stringify(Array.from({length:900},(_,i)=>({role:'assistant',time:100+i,text:'x'}))));localStorage.setItem('chat_lastread_'+c.id,'10000');}});
 const a2=await open(A),b=await open(B);
 await b.evaluate(()=>{window.__afterScopeForeignEvents=[];window.addEventListener('storage',e=>{if(String(e.key).endsWith('chat_history_probe'))window.__afterScopeForeignEvents.push(e.key)});localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'probe',name:'合成隔离角色'}]));localStorage.setItem('cloud_devices',JSON.stringify({contact:false}));});
 await a1.waitForTimeout(150);for(const p of [a1,a2])await p.evaluate(()=>{window.__physicalHistoryReads=[]});
 const badge=p=>p.evaluate(()=>{const e=document.getElementById('navChatBadge');return {text:e?.textContent,hidden:!e||getComputedStyle(e).display==='none'||e.hidden}});
 await a1.evaluate(()=>localStorage.setItem('chat_history_probe',JSON.stringify([{mid:'synthetic-1',role:'assistant',time:Date.now()+50,text:'合成未读'}])));
 if(process.env.BASELINE==='1'){
   await a1.waitForTimeout(500);
   console.log('BASELINE',JSON.stringify({a1:await badge(a1),a2:await badge(a2),b:await badge(b),physical:await a1.evaluate(()=>window.__observedWrites),eventsA:await a2.evaluate(()=>window.__observedEvents)}));
   assert.ok((await a1.evaluate(()=>window.__observedWrites)).some(k=>k.includes('MAO-NOTIFYTEST0001')));
   assert.ok((await badge(a2)).hidden);
 }else{
   for(const p of [a1,a2])await p.waitForFunction(()=>document.getElementById('navChatBadge')?.textContent==='1'&&getComputedStyle(document.getElementById('navChatBadge')).display!=='none');
   for(const p of [a1,a2])await p.waitForFunction(()=>document.querySelector('.cn-popup .cn-text')?.textContent==='合成未读');

   assert.ok((await badge(b)).hidden);for(const p of [a1,a2]){const counts=await p.evaluate(()=>({unique:[...new Set(window.__physicalHistoryReads)],polls:window.__unreadPolls}));console.log('dirty role only',counts);assert.deepEqual(counts.unique,['probe']);assert.equal(counts.polls,0);}
   const foreign=await b.evaluate(()=>({early:window.__observedEvents,app:window.__afterScopeForeignEvents}));console.log('foreign storage event delivery',foreign);assert.equal(foreign.app.length,0);
   await a1.evaluate(()=>localStorage.setItem('chat_lastread_probe',String(Date.now()+5000)));
   for(const p of [a1,a2])await p.waitForFunction(()=>getComputedStyle(document.getElementById('navChatBadge')).display==='none'||document.getElementById('navChatBadge').hidden);
   await a1.evaluate(()=>{localStorage.removeItem('chat_lastread_probe');localStorage.chat_history_probe=JSON.stringify([{mid:'synthetic-2',role:'assistant',time:Date.now()+10000,text:'合成第二条'}]);});
   for(const p of [a1,a2])await p.waitForFunction(()=>document.getElementById('navChatBadge')?.textContent==='1'&&getComputedStyle(document.getElementById('navChatBadge')).display!=='none');
   await a2.evaluate(()=>{window.__notifyHidden(true);window.__physicalHistoryReads=[]});await a1.evaluate(()=>localStorage.removeItem('chat_history_probe'));
   await a2.waitForTimeout(250);assert.deepEqual(await a2.evaluate(()=>window.__physicalHistoryReads),[]);await a2.evaluate(()=>window.__notifyHidden(false));
   for(const p of [a1,a2])await p.waitForFunction(()=>getComputedStyle(document.getElementById('navChatBadge')).display==='none'||document.getElementById('navChatBadge').hidden);
   await a1.evaluate(()=>{Object.defineProperty(localStorage,'chat_history_probe',{configurable:true,value:JSON.stringify([{role:'assistant',time:Date.now()+50000,text:'合成 define'}])});});
   for(const p of [a1,a2])await p.waitForFunction(()=>document.getElementById('navChatBadge')?.textContent==='1'&&getComputedStyle(document.getElementById('navChatBadge')).display!=='none');
   await a1.evaluate(()=>{delete localStorage.chat_history_probe});
   for(const p of [a1,a2])await p.waitForFunction(()=>getComputedStyle(document.getElementById('navChatBadge')).display==='none'||document.getElementById('navChatBadge').hidden);
   // A muted group still counts one reply turn even if multiple bubbles are saved.
   await a1.evaluate(()=>{localStorage.setItem('phone_groups',JSON.stringify([{id:'groupProbe',name:'合成群',preferences:{muted:true}}]));localStorage.setItem('chat_history_groupProbe',JSON.stringify([{role:'assistant',turnId:'same',time:Date.now()+90000,name:'角色甲',text:'合成群甲'},{role:'assistant',turnId:'same',time:Date.now()+90001,name:'角色乙',text:'合成群乙'}]));});
   for(const p of [a1,a2]){await p.waitForFunction(()=>document.getElementById('navChatBadge')?.textContent==='1'&&getComputedStyle(document.getElementById('navChatBadge')).display!=='none');assert.ok(!(await p.locator('.cn-popup .cn-text').allTextContents()).some(t=>t.includes('合成群')));}
   await a2.evaluate(()=>{window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));window.__physicalHistoryReads=[];});
   await a1.evaluate(()=>localStorage.removeItem('chat_history_groupProbe'));
   await a2.waitForTimeout(150);assert.deepEqual(await a2.evaluate(()=>window.__physicalHistoryReads),[]);
   await a2.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
   await a2.waitForFunction(()=>getComputedStyle(document.getElementById('navChatBadge')).display==='none'||document.getElementById('navChatBadge').hidden);
   // Founder has an intentionally plain legacy namespace, still event driven.
   const owner='MAO-FOUNDER000001',f1=await open(owner,'super_admin');
   await f1.evaluate(()=>{localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'founderprobe',name:'合成创建者'}]));localStorage.setItem('cloud_devices',JSON.stringify({contact:false}));});
   const f2=await open(owner,'super_admin');
   await f1.evaluate(()=>localStorage.setItem('chat_history_founderprobe',JSON.stringify([{role:'assistant',time:Date.now()+150000,text:'合成创始人消息'}])));
   for(const p of [f1,f2]){await p.waitForFunction(()=>document.getElementById('navChatBadge')?.textContent==='1'&&getComputedStyle(document.getElementById('navChatBadge')).display!=='none');assert.equal(await p.evaluate(()=>window.__unreadPolls),0);}
   assert.ok((await badge(a1)).hidden);assert.ok((await badge(b)).hidden);
   console.log('PASS same-page, real cross-tab, only dirty role history, hidden resume, zero authenticated poll and other account isolated');
 }
 await ctx.close();
}finally{await browser.close();await server.close();}
