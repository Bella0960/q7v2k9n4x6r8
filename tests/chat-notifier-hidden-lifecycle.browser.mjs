// Synthetic visibility policy on a real built desktop; this is not an OS backgrounding test.
// Actual second local tab dispatches storage events. A fixture-only badge host exercises
// the same production badge code; the notification popups are the real desktop UI.
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit';
const browser=await (apple?webkit:chromium).launch(apple?{}:{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
const server=await startPwaBuiltServer();
const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
const account={id:'MAO-LIFEACCOUNT0001',username:'Synthetic',role:'user',status:'active'};
try{
 await ctx.route('**/*',r=>{
   const url=new URL(r.request().url());
   if(url.origin!==server.origin) return r.abort();
   if(url.pathname==='/api/accounts/me') return r.fulfill({json:{ok:true,account}});
   if(url.pathname==='/__local_writer.html')return r.fulfill({body:'<!doctype html><title>Synthetic writer</title>',contentType:'text/html'});
   return r.continue();
 });
 await ctx.addInitScript(account=>{
   window.__MAO_ACCOUNT_SCOPE__={ready:true,accountId:account.id,role:account.role};
   const state=window.__noticeProbe={read:0,parse:0,cpuMs:0,active:[],dispatch:0};
   let synthetic=null;
   const vis=Object.getOwnPropertyDescriptor(Document.prototype,'visibilityState').get;
   const hid=Object.getOwnPropertyDescriptor(Document.prototype,'hidden').get;
   Object.defineProperty(document,'visibilityState',{get(){return synthetic??vis.call(document)}});
   Object.defineProperty(document,'hidden',{get(){return synthetic===null?hid.call(document):synthetic==='hidden'}});
   window.__setSyntheticVisibility=(s)=>{
     synthetic=s;document.dispatchEvent(new Event('visibilitychange',{bubbles:true}));
   };
   const si=setInterval,ci=clearInterval;
   window.setInterval=(fn,time,...params)=>{
     const watched=fn.name==='tick'&&time===1500;
     const id=si.call(window,(...a)=>{if(watched)state.dispatch++;return fn(...a)},time,...params);
     if(watched)state.active.push(id);
     return id;
   };
   window.clearInterval=(id)=>{state.active=state.active.filter(x=>x!==id);return ci.call(window,id)};
   const get=Storage.prototype.getItem;
   Storage.prototype.getItem=function(key){if(this===localStorage&&String(key).startsWith('chat_history_life_'))state.read++;return get.call(this,key)};
   const parse=JSON.parse;
   JSON.parse=function(x,...a){if(typeof x!=='string'||!x.includes('LIFECYCLE_MARK'))return parse.call(this,x,...a);
     const t=performance.now(); try{return parse.call(this,x,...a)} finally{state.parse++;state.cpuMs+=performance.now()-t}
   };
 },account);
 const page=await ctx.newPage();const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto(server.origin+'/index.html',{waitUntil:'load'});
 await page.waitForFunction(()=>window.ChatNotifier&&window.__noticeProbe.active.length===1);
 await page.evaluate(()=>{
   const historicTime=Date.now()-600000;
   const roles=Array.from({length:20},(_,i)=>({id:'life_'+i,name:'Synthetic '+i,persona:'Synthetic'}));
   localStorage.setItem('ai_custom_characters',JSON.stringify(roles));
   for(const r of roles){
     localStorage.setItem('chat_history_'+r.id,JSON.stringify(Array.from({length:800},(_,i)=>({role:i%2?'assistant':'user',text:'LIFECYCLE_MARK old fixture',time:historicTime+i}))));
     localStorage.setItem('chat_lastread_'+r.id,String(historicTime+799));
   }
   const shell=document.createElement('div');shell.className='archive-v19-rootnav';
   const visibleBadgeAnchor=document.createElement('button');visibleBadgeAnchor.dataset.archiveNavKey='chat';visibleBadgeAnchor.textContent='Fixture badge anchor';
   shell.appendChild(visibleBadgeAnchor);document.body.appendChild(shell);
 });
 const snap=()=>page.evaluate(()=>({...window.__noticeProbe,active:window.__noticeProbe.active.length}));
 const hide=()=>page.evaluate(()=>window.__setSyntheticVisibility('hidden'));
 const show=()=>page.evaluate(()=>window.__setSyntheticVisibility('visible'));
 await page.waitForTimeout(1800);
 const open0=await snap();
 await page.waitForTimeout(4800);
 const open1=await snap();
 assert.ok(open1.read-open0.read>=40);
 assert.equal(open1.parse-open0.parse,0,'visible warm scopes keep all existing cache behavior');
 const writer=await ctx.newPage();
 await writer.goto(server.origin+'/__local_writer.html');
 const append=(i,text,muted=false)=>writer.evaluate(({i,text,muted})=>{
   const key='chat_history_life_'+i, rows=JSON.parse(localStorage.getItem(key));
   if(muted)localStorage.setItem('chat_mute_life_'+i,'true');
   rows.push({role:'assistant',text,time:Date.now()});localStorage.setItem(key,JSON.stringify(rows));
 },{i,text,muted});
 await hide();
 const bg0=await snap();
 assert.equal(bg0.active,0);
 await append(0,'Fixture muted hidden',true);
 await page.waitForTimeout(4800);
 const bg1=await snap();
 assert.equal(bg1.read-bg0.read,0);assert.equal(bg1.parse-bg0.parse,0);assert.equal(bg1.dispatch-bg0.dispatch,0);
 assert.equal(await page.locator('.cn-popup').count(),0);
 const t0=await page.evaluate(()=>performance.now());
 await show();
 const resume=await snap();
 assert.equal(resume.active,1);
 assert.equal(await page.locator('#navChatBadge').textContent(),'1');
 assert.equal(await page.locator('.cn-popup').count(),0);
 const resumeMs=await page.evaluate(t=>performance.now()-t,t0);
 await hide(); await append(1,'Fixture visible after resume');
 await page.waitForTimeout(50);
 assert.equal(await page.locator('.cn-popup').count(),0);
 await show();
 await page.locator('.cn-popup.show').waitFor({timeout:6000});
 assert.equal(await page.locator('#navChatBadge').textContent(),'2');
 assert.equal(await page.locator('.cn-popup .cn-name').textContent(),'Synthetic 1');
 assert.equal(await page.locator('.cn-popup .cn-text').textContent(),'Fixture visible after resume');
 for(let i=0;i<3;i++){await hide();assert.equal((await snap()).active,0);await show();assert.equal((await snap()).active,1);}
 await page.evaluate(()=>{window.ChatNotifier.start();window.ChatNotifier.start();});
 assert.equal((await snap()).active,1,'start / restore cannot duplicate the timer');
 await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
 assert.equal((await snap()).active,0);
 await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
 assert.equal((await snap()).active,1);
 await hide();
 await page.evaluate(()=>{
  // Stand-in for real account bridge switching its storage proxy. Same role ID; content changes owners.
  window.__MAO_ACCOUNT_SCOPE__={ready:true,accountId:'MAO-LIFEACCOUNT0002',role:'user'};
  for(let i=0;i<20;i++){localStorage.removeItem('chat_history_life_'+i); localStorage.removeItem('chat_lastread_life_'+i);}
  localStorage.setItem('chat_history_life_1',JSON.stringify([{role:'assistant',text:'Fixture new-account message',time:Date.now()+1}]));
 });
 await show();
 await page.getByText('Fixture new-account message',{exact:true}).waitFor();
 assert.equal(await page.locator('#navChatBadge').textContent(),'1');
 assert.deepEqual(errors,[]);
 console.log(apple?'WPE':'Chromium',JSON.stringify({
   engine:apple?'WPE':'Chromium', visible:{reads:open1.read-open0.read,parses:open1.parse-open0.parse,runs:open1.dispatch-open0.dispatch},
   hidden:{reads:bg1.read-bg0.read,parses:bg1.parse-bg0.parse,runs:bg1.dispatch-bg0.dispatch},
   resume:{reads:resume.read-bg1.read,parses:resume.parse-bg1.parse,parseMs:+(resume.cpuMs-bg1.cpuMs).toFixed(1),measuredBadgeRoundTripMs:+resumeMs.toFixed(1)},
   crossTab:true, muted:true, lifecycle:true, actualSystemPushUnaffected:'static + worker suite'
 }));
}finally{await browser.close();await server.close();}
