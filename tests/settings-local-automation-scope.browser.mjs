import assert from 'node:assert/strict';import {chromium,webkit,devices} from 'playwright';import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer(),browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
try {
const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce',timezoneId:'Asia/Shanghai'});
await ctx.route('**/*',r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
const p=await ctx.newPage();p.setDefaultTimeout(15000);
await ctx.addInitScript(()=>{if(!localStorage.getItem('cloud_devices'))localStorage.setItem('cloud_devices',JSON.stringify({contact:true,autonomous:true,push:false,start:'00:01',end:'23:59',permissions:[true,false,true,false,false]}));});
await p.goto(server.origin+'/settings/settings.html');await p.locator('.lp-item[data-idx="3"]').tap();
const root=p.locator('.v9-shadow-host[data-v9-page="04"]'),el=s=>root.locator(s);await el('#openPermissions').tap();const switches=el('#permissionsPage .permission-switch');assert.equal(await switches.nth(1).getAttribute('aria-pressed'),'false');assert.ok(await switches.nth(4).isDisabled());
// Existing saved OFF must toggle ON on the FIRST click, not the archived default closure.
await switches.nth(1).tap();assert.equal(await switches.nth(1).getAttribute('aria-pressed'),'true');await switches.nth(1).tap();assert.equal(await switches.nth(1).getAttribute('aria-pressed'),'false');
await switches.nth(2).tap();await el('#savePermissions').tap();
const read=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('cloud_devices')));
assert.equal((await read()).permissions[2],false);assert.equal((await read()).contact,true);
await p.evaluate(()=>{const old=window.setInterval;window.__sched={requests:[],tick:null};window.setInterval=function(fn,ms,...args){if(fn.name==='checkProactiveContacts'){window.__sched.tick=fn;return 0;}return old(fn,ms,...args);};});
await p.addScriptTag({url:server.origin+'/shared/js/phone/phone_storage.js'});
await p.addScriptTag({url:server.origin+'/shared/js/phone/chat-presence-policy.js'});
await p.evaluate(()=>{window.PhoneAPI={completeJSON:async({messages})=>{window.__sched.requests.push(messages);return await new Promise(resolve=>window.__sched.resolve=resolve);}};let now=Date.now()-10*3600000;
const role={id:'fixture',name:'小岚',persona:'小岚独立经营修书铺，平时惜字如金。',memory:'PRIVATE_LONG_MARK',worldBookIds:['wb-fixture']};
localStorage.ai_custom_characters=JSON.stringify([role]);localStorage.chat_proactive_contact_fixture='true';localStorage.chat_history_fixture=JSON.stringify([{role:'user',text:'今天去书店',time:now-3},{role:'assistant',text:'好，路上慢点',time:now-2},{role:'user',text:'已经回家了',time:now-1},{role:'assistant',text:'好好休息',time:now}]);
localStorage.api_settings=JSON.stringify({apiKey:'fixture-only',baseUrl:'https://unused.example.test/v1',model:'fixture'});localStorage.phone_worldbooks=JSON.stringify([{id:'wb-fixture',scope:'local',title:'私有世界书',entries:[{name:'秘密',content:'PRIVATE_WORLD_MARK',injectMode:'always'}]}]);localStorage.chat_worldbooks_fixture=JSON.stringify(['wb-fixture']);});
await p.addScriptTag({url:server.origin+'/shared/js/chat-notifier.js'});await p.waitForFunction(()=>!!window.__sched.tick);
await p.evaluate(()=>window.__sched.tick());assert.equal(await p.evaluate(()=>__sched.requests.length),0);
// Opening access allows actual scheduler to prepare a synthetic model call while both optional sources stay off.
await switches.nth(2).tap();await el('#savePermissions').tap();assert.equal((await read()).permissions[2],true);
const policy=await p.evaluate(()=>ChatNotifier.scheduledPolicy(new Date(2026,11,23,12,0).getTime()));assert.equal(policy.allowed,true);assert.equal(policy.worldbook,false);assert.equal(policy.memory,false);
await p.evaluate(()=>{void __sched.tick()});await p.waitForFunction(()=>__sched.requests.length===1);
const request=await p.evaluate(()=>JSON.stringify(__sched.requests[0]));assert.ok(request.includes('独立经营修书铺'));assert.ok(!request.includes('PRIVATE_LONG_MARK'));assert.ok(!request.includes('PRIVATE_WORLD_MARK'));
// Changing permission while provider response is in flight invalidates the reply, never writes it.
const beforeRevision=(await read()).policyRevision;await switches.nth(3).tap();await el('#savePermissions').tap();assert.equal((await read()).permissions[3],true);await switches.nth(3).tap();await el('#savePermissions').tap();assert.equal((await read()).permissions[3],false);assert.notEqual((await read()).policyRevision,beforeRevision);await p.evaluate(()=>__sched.resolve({ok:true,data:{send:true,text:'刚整理好几本旧书。'}}));await p.waitForTimeout(100);assert.equal(await p.evaluate(()=>JSON.parse(localStorage.chat_history_fixture).length),4);
// Two simultaneous authorization pages edit different controls; neither may restore the other's revoked permission.
const b=await ctx.newPage();await b.goto(server.origin+'/settings/settings.html');await b.locator('.lp-item[data-idx="3"]').tap();const br=b.locator('.v9-shadow-host[data-v9-page="04"]');await br.locator('#openPermissions').tap();const bs=br.locator('#permissionsPage .permission-switch');
await switches.nth(1).tap();await el('#savePermissions').tap();assert.equal((await read()).permissions[1],true);
await bs.nth(3).tap();await br.locator('#savePermissions').tap();assert.deepEqual((await read()).permissions,[true,true,true,true,false]);
await switches.nth(1).tap();await el('#savePermissions').tap();assert.deepEqual((await read()).permissions,[true,false,true,true,false]);await b.close();
await el('#permissionsPage [data-close-sub]').tap();
await el('#hoursToggle').tap();
await el('#activeStart').fill('12:30');await el('#activeEnd').fill('13:00');await el('#saveSettings').tap();let stored=await read();assert.equal(stored.start,'12:30');assert.equal(stored.end,'13:00');assert.equal(stored.permissions[3],true);
const verdict=await p.evaluate(()=>[12,12.5,13].map(h=>ChatNotifier.scheduledPolicy(new Date(2026,11,23,Math.floor(h),(h%1)*60).getTime()).allowed));assert.deepEqual(verdict,[false,true,false]);
await el('#activeEnd').fill('12:30');await el('#saveSettings').tap();assert.deepEqual(await read(),stored);assert.match(await el('#toast').textContent(),/起止时间/);
await el('#activeStart').fill('22:00');await el('#activeEnd').fill('06:00');await el('#saveSettings').tap();const overnight=await p.evaluate(()=>[23,2,12].map(h=>ChatNotifier.scheduledPolicy(new Date(2026,11,23,h,0).getTime()).allowed));assert.deepEqual(overnight,[true,true,false]);
console.log(apple?'webkit':'chromium','04 real settings save -> scheduler gate, zero request with history OFF, real source omission and in-flight invalidation, minute/overnight/invalid schedule PASS');await ctx.close();
}finally{await browser.close();await server.close();}
