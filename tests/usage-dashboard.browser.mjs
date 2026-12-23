import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit';const server=await startPwaBuiltServer();
const browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
try{
 for(const width of (process.env.WIDS||'360,375,390,393,412,430,600,768').split(',').map(Number)){
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
 await ctx.route('**/*',r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
 const p=await ctx.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));await p.goto(server.origin+'/tools/api-logs.html');await p.waitForFunction(()=>!!window.PhoneUsageLedger&&!document.getElementById('usageRefresh').disabled);
 assert.match(await p.locator('#usageStatus').innerText(),/没有本机用量记录/);assert.equal(await p.locator('#usageTotal').innerText(),'—');
 await p.evaluate(async()=>{
   PhoneStorage.saveCharacters([{id:'role-fixture',name:'角色甲'}]);PhoneStorage.saveApiProfiles([{id:'profile-fixture',name:'预设甲'}]);
   async function record(id,feature,usage,state='success',day=0){const now=Date.now;Date.now=()=>now()-day*86400000;const token=PhoneUsageLedger.begin({requestId:id,attemptId:id+':1',feature,kind:'chat',model:'model-fixture',roleId:'role-fixture',profileId:'profile-fixture'});try{if(!await token.ready)throw new Error('seed failed');if(!await PhoneUsageLedger.finish(token,{state,usage}))throw new Error('finish failed');}finally{Date.now=now;}}
   await record('chat-one','chat',{prompt_tokens:90,completion_tokens:10,total_tokens:100});await record('chat-two','chat',{prompt_tokens:35,completion_tokens:15});await record('date-one','date',{input_tokens:12,output_tokens:7});await record('group-zero','group-chat',{prompt_tokens:0,completion_tokens:0,total_tokens:0});await record('unknown-one','chat',undefined,'error');await record('old-one','memory',{total_tokens:70},'success',10);
   const pending=PhoneUsageLedger.begin({requestId:'pending-one',attemptId:'pending-one:1',feature:'notification'});await pending.ready;
 });
 await p.locator('#usageRefresh').click();await p.waitForFunction(()=>document.getElementById('usageTotal').textContent==='169');assert.equal(await p.locator('#usageCalls').innerText(),'6');assert.equal(await p.locator('#usageKnown').innerText(),'4');assert.equal(await p.locator('#usageUnknown').innerText(),'1');assert.equal(await p.locator('#usagePending').innerText(),'1');
 const ranked=p.locator('#usageGroups .usage-group');assert.equal(await ranked.first().getAttribute('data-key'),'chat');assert.match(await ranked.first().innerText(),/150 · 88\.8%/);assert.match(await p.locator('#usageGroups [data-key="group-chat"]').innerText(),/0 · 0\.0%/);
 if(process.env.SCREENSHOT&&width===390)await p.screenshot({path:process.env.SCREENSHOT});
 await ranked.first().click();await p.waitForFunction(()=>document.getElementById('usageDetailCount').textContent==='3 次');assert.match(await p.locator('#usageRows').innerText(),/失败/);assert.equal(await p.locator('#usageRows .usage-row').count(),3);
 await p.locator('#usageReset').click();await p.waitForFunction(()=>document.getElementById('usageDetailCount').textContent==='6 次');
 await p.locator('[data-range="month"]').click();await p.waitForFunction(()=>document.getElementById('usageTotal').textContent==='239');
 await p.locator('[data-group="roleId"]').click();await p.waitForFunction(()=>document.querySelector('#usageGroups .usage-label')?.textContent==='角色甲');
 await p.locator('[data-group="profileId"]').click();await p.waitForFunction(()=>document.querySelector('#usageGroups .usage-label')?.textContent==='预设甲');
 await p.locator('[data-group="model"]').click();await p.waitForFunction(()=>document.querySelector('#usageGroups .usage-label')?.textContent==='model-fixture');
 const geom=await p.evaluate(()=>({w:document.documentElement.scrollWidth,inner:innerWidth,h:document.querySelector('.phone-mockup').getBoundingClientRect().height,footer:document.querySelector('.al-footer').getBoundingClientRect().bottom}));assert.ok(geom.w<=width+1);assert.ok(geom.h<=844+1);assert.ok(geom.footer<=844+1);
 assert.deepEqual(errors,[]);await ctx.close();console.log(apple?'webkit':'chromium',width,'dashboard counts, ranking, unknown, actual local IDB, time range, group detail and viewport PASS');
 }
 // High volume coverage uses a fresh origin/account fixture and one native IDB
 // transaction, not artificial API calls or an actual user's records.
 const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});await ctx.route('**/*',r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());const p=await ctx.newPage();await p.goto(server.origin+'/tools/api-logs.html');await p.waitForFunction(()=>!!window.PhoneUsageLedger&&!document.getElementById('usageRefresh').disabled);
 await p.evaluate(async()=>{const req=indexedDB.open('maomao-api-usage-v1',1);const db=await new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=reject;});await new Promise((resolve,reject)=>{const tx=db.transaction('attempts','readwrite'),store=tx.objectStore('attempts');let now=Date.now()-86400000;for(let i=0;i<10000;i++)store.put({scope:'local:',attemptId:'bulk-'+i,requestId:'r-'+i,time:now-i,feature:'chat',kind:'chat',model:'fixture',profileId:null,roleId:null,conversationId:null,state:'success',totalTokens:1,inputTokens:0,outputTokens:1,cachedInputTokens:null});tx.oncomplete=resolve;tx.onerror=reject;});db.close();});
 await p.locator('#usageRefresh').click();await p.waitForFunction(()=>document.getElementById('usageTotal').textContent==='10,000');assert.match(await p.locator('#usageStatus').innerText(),/可能已裁剪/);assert.equal(await p.locator('#usageRows .usage-row').count(),20);assert.equal(await p.locator('#usageNext').isEnabled(),true);assert.deepEqual(await p.evaluate(async()=>{const d=await PhoneUsageLedger.query({limit:20});return {count:d.count,cap:d.coverage.capacityReached,retained:d.coverage.retainedCount,rows:d.rows.length}}),{count:10000,cap:true,retained:10000,rows:20});await ctx.close();console.log(apple?'webkit':'chromium','10000 actual IDB rows: visible cap/retention warning/page limit PASS');
}finally{await browser.close();await server.close();}
