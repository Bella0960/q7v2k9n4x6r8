import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const ROLE='date_pending_role',OTHER='date_other_role';
for (const [name,engine] of [['chromium',chromium],['webkit',webkit]])test('date: no fictional arrival before the user starts a meeting, verified arrival only - '+name,{timeout:110000},async()=>{
 const server=await startPwaBuiltServer();let browser;
 try{
   browser=await engine.launch(name==='chromium'?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}:{});
   const ctx=await browser.newContext({...devices[name==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
   await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.protocol==='data:'||u.protocol==='blob:')return r.continue();if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-DATEPENDING01',role:'super_admin',status:'active'}}});return u.pathname.startsWith('/api/')?r.fulfill({json:{ok:false}}):r.continue()});
   await ctx.addInitScript(({role,other})=>{if(localStorage.getItem('date-pending-fixture'))return;
     localStorage.setItem('date-pending-fixture','1');localStorage.setItem('ai_custom_characters',JSON.stringify([{id:role,name:'测试角色',persona:'日常自然'},{id:other,name:'另一角色'}]));
     localStorage.setItem('chat_history_'+role,JSON.stringify([{role:'user',text:'我们改天约咖啡馆',time:1},{role:'assistant',text:'好呀，改天见',time:2}]));
     localStorage.setItem('chat_history_'+other,JSON.stringify([{role:'user',text:'另一角色的过去',time:3,mode:'date',scene:'书店'}]));
   },{role:ROLE,other:OTHER});
   const page=await ctx.newPage();page.setDefaultTimeout(12000);
   const url=server.origin+'/chat/date/date.html?id='+ROLE;
   const story=page.locator('#story'),input=page.locator('#dateInput');
   const raw=()=>page.evaluate(id=>JSON.parse(localStorage.getItem('chat_history_'+id)),ROLE);
   const state=()=>page.evaluate(id=>JSON.parse(localStorage.getItem('chat_journey_state_'+id)||'null'),ROLE);
   const open=async(suffix,phase)=>{await page.goto(url+suffix);await page.waitForFunction(p=>document.documentElement.dataset.dateVisitPhase===p,phase)};
   const original=await (async()=>{await open('','not-started');return raw()})();
   assert.equal(await input.inputValue(),'');assert.match(await story.locator('.story-hint').innerText(),/还未赴约/);
   assert.match(await page.locator('#byMeta').innerText(),/NOT STARTED|未赴约/);
   await open('&scene='+encodeURIComponent('咖啡馆'),'not-started');
   assert.equal(await input.inputValue(),'');assert.match(await story.locator('.story-hint').innerText(),/还未赴约/);
   assert.deepEqual(await raw(),original);assert.ok(!await input.evaluate(e=>e===document.activeElement));
   const start=Date.now();
   await page.evaluate(({id,start})=>localStorage.setItem('chat_journey_state_'+id,JSON.stringify({status:'travelling',startedAt:start,scene:'咖啡馆'})),{id:ROLE,start});
   await open('&scene='+encodeURIComponent('咖啡馆')+'&arrived=1&journey='+start,'travelling');
   assert.match(await story.locator('.story-hint').innerText(),/赴约途中/);assert.equal(await input.inputValue(),'');assert.deepEqual(await raw(),original);assert.equal((await state()).status,'travelling');
   assert.match(await story.locator('.story-hint a').getAttribute('href'),/journey\.html\?id=date_pending_role/);
   // Selecting the long story view while a short journey is in progress does not start a meeting.
   await input.fill('不要提前写入的合成动作');await page.locator('#dateSend').click();
   assert.deepEqual(await raw(),original);assert.equal(await input.inputValue(),'不要提前写入的合成动作');
   await page.evaluate(({id,start})=>localStorage.setItem('chat_journey_state_'+id,JSON.stringify({status:'arrived',startedAt:start,scene:'咖啡馆'})),{id:ROLE,start});
   await open('&scene='+encodeURIComponent('咖啡馆')+'&arrived=1&journey='+String(start+1),'not-started');
   assert.deepEqual(await raw(),original);assert.equal((await state()).startedAt,start);
   await open('&scene='+encodeURIComponent('咖啡馆')+'&arrived=1&journey='+start,'story');
   await page.waitForFunction(id=>JSON.parse(localStorage.getItem('chat_history_'+id)).some(m=>m.arrivalStart===true),ROLE);
   const now=await raw();assert.equal(now.filter(m=>m.arrivalStart===true).length,1);
   assert.equal(now.find(m=>m.arrivalStart===true).arrivalJourneyId,String(start));
   assert.equal(await state(),null);
   await open('&scene='+encodeURIComponent('咖啡馆')+'&arrived=1&journey='+start,'story');
   assert.equal((await raw()).filter(m=>m.arrivalStart===true).length,1);
   assert.equal((await raw()).filter(m=>m.mode!=='date').length,2);
   // A new trip to the same venue is not already met solely because the old story exists.
   const nextStart=Date.now()+1;
   await page.evaluate(({id,nextStart})=>{localStorage.setItem('chat_journey_state_'+id,JSON.stringify({status:'travelling',startedAt:nextStart-1,scene:'咖啡馆'}));localStorage.setItem('chat_mode_'+id,'offline-short')},{id:ROLE,nextStart});
   await open('&scene='+encodeURIComponent('咖啡馆'),'travelling');
   assert.match(await story.locator('.story-hint').innerText(),/赴约途中/);
   assert.equal(await page.evaluate(id=>localStorage.getItem('chat_mode_'+id),ROLE),'offline-short');
   assert.equal((await raw()).filter(m=>m.arrivalStart===true).length,1);
   // A previous verified visit may still be reviewed while a new journey is underway.
   await open('&scene='+encodeURIComponent('咖啡馆')+'&arrived=1&journey='+start,'story');
   assert.equal((await state()).status,'travelling');
   // The short-journey resume cutoff is 90 seconds. An expired trip must not claim arrival.
   const expired=Date.now()-100000;
   await page.evaluate(({id,expired})=>localStorage.setItem('chat_journey_state_'+id,JSON.stringify({status:'travelling',startedAt:expired,scene:'车站'})),{id:ROLE,expired});
   await open('&scene='+encodeURIComponent('车站')+'&arrived=1&journey='+expired,'not-started');
   assert.match(await story.locator('.story-hint').innerText(),/还未赴约/);assert.equal(await input.inputValue(),'');
   assert.equal((await raw()).filter(m=>m.arrivalStart===true).length,1);
   for(const width of [360,375,390,393,412,430,600,768]){
     await page.setViewportSize({width,height:width>=600?960:844});
     const bounds=await page.evaluate(()=>{const page=document.querySelector('.page.v5-scene'),f=document.querySelector('#dateForm'),p=page.getBoundingClientRect(),q=f.getBoundingClientRect();return{doc:document.documentElement.scrollWidth,w:innerWidth,left:p.left,right:p.right,formBottom:q.bottom}});
     assert.ok(bounds.doc<=width+1&&bounds.left>=-1&&bounds.right<=width+1,JSON.stringify(bounds));
     assert.ok(bounds.formBottom<=(width>=600?960:844)+1,JSON.stringify(bounds));
   }
   assert.equal(await page.evaluate(id=>JSON.parse(localStorage.getItem('chat_history_'+id)).length,OTHER),1);
   await ctx.close();
 }finally{if(browser)await browser.close();await server.close()}
});
