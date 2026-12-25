import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer();
const browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
try {
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();
  if(u.pathname.endsWith('/cloud-push-client.js'))return r.fulfill({contentType:'application/javascript',body:`
   window.fixture={reads:[],writes:[],localTests:0,a:false,b:true,hold:false,release:null};
   const f=window.fixture;
   window.MaomaoCloud={
    getStatus:async()=>({deviceRegistered:true,serverReachable:true,permission:'denied'}),
    showLocalTestNotification:async()=>{f.localTests++;return {registered:true,message:'浏览器已登记本机系统通知。请在通知栏核实 MAO 来源，系统展示仍以实际设备为准。'};},
    getGlobalAutonomy:async()=>({enabled:true}),
    getAutonomyReadiness:async()=>({globalAutonomyEnabled:true,qaPilotUsed:true}),
    getCharacterAutonomy:async id=>({enabled:f[id]}),
    getCloudRoleStatus:async id=>{f.reads.push(id);if(id==='a'&&f.hold)await new Promise(r=>f.release=r);return {pendingCloudContact:id==='a'}},
    setCharacterAutonomy:async(id,enabled)=>{f.writes.push([id,enabled]);f[id]=enabled;return {enabled}},
    getCharacterOutboundLifecycle:async()=>({localSavedAt:123})
   };`});
  if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'FIXTURE-A',role:'user',status:'active'}}});
  if(u.pathname.startsWith('/api/'))return r.fulfill({status:404,json:{ok:false}});
  return r.continue();
 });
 await ctx.addInitScript(()=>{if(!localStorage.getItem('__rolepanel_seed')){localStorage.setItem('__rolepanel_seed','1');localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'a',name:'角色 A'},{id:'b',name:'角色 B'},{id:'g',name:'群聊',isGroup:true}]));localStorage.setItem('chat_history_b',JSON.stringify([{source:'cloud_autonomous',serverMessageId:'fixture-msg-0123456789'}]));localStorage.setItem('cloud_device_v1',JSON.stringify({deviceId:'fixture',secret:'synthetic'}));}});
 const p=await ctx.newPage();p.setDefaultTimeout(12000);await p.goto(server.origin+'/settings/settings.html');
 await p.locator('.lp-item[data-idx="3"]').tap();
 const el=s=>p.locator('.v9-shadow-host[data-v9-page="04"]').locator(s);
 await el('#r3CloudRolePanel').waitFor();
 assert.deepEqual(await p.evaluate(()=>fixture.reads),[]);
 assert.equal(await el('#r3CloudRolePanel').getAttribute('open'),null);
 assert.match(await el('#rolePreviewSwitch04').evaluate(button=>button.closest('.row').textContent),/不附网址/);
 await el('#testNotify').tap();
 await p.waitForFunction(()=>fixture.localTests===1&&document.querySelector('[data-v9-page="04"]').shadowRoot.getElementById('notifyHint').textContent.includes('LOCAL REGISTERED'));
 assert.equal(await p.evaluate(()=>fixture.localTests),1);
 await el('#r3CloudRolePanel summary').tap();
 assert.match(await el('#r3CloudRolePanel').textContent(),/非快捷方式.*主屏幕 Web App.*系统来源由浏览器管理/s);
 assert.equal(await el('#r3CloudRoleSelect option').count(),3);
 await p.evaluate(()=>fixture.hold=true);
 await el('#r3CloudRoleSelect').selectOption('a');
 await p.waitForFunction(()=>!!fixture.release);
 await el('#r3CloudRoleSelect').selectOption('b');
 await p.waitForFunction(()=>document.querySelector('[data-v9-page="04"]').shadowRoot.getElementById('r3CloudRoleState').textContent.includes('服务端已确认入库'));
 await p.evaluate(()=>fixture.release());await p.waitForTimeout(100);
 assert.match(await el('#r3CloudRoleState').textContent(),/已授权主动联系.*单次真实试验已使用.*已确认入库/);
 assert.deepEqual(await p.evaluate(()=>fixture.writes),[]);
 await el('#r3CloudRoleRevoke').tap();
 await p.waitForFunction(()=>fixture.writes.length===1&&document.querySelector('[data-v9-page="04"]').shadowRoot.getElementById('r3CloudRoleState').textContent.includes('此角色未授权'));
 await el('#r3CloudRoleGrant').tap();
 await p.waitForFunction(()=>fixture.writes.length===2&&document.querySelector('[data-v9-page="04"]').shadowRoot.getElementById('r3CloudRoleState').textContent.includes('此角色已授权'));
 assert.deepEqual(await p.evaluate(()=>fixture.writes),[['b',false],['b',true]]);
 await Promise.all([p.waitForURL('**/chat/chat/cloud-inbox.html?id=b&from=settings04'),el('#r3CloudRoleInbox').tap()]);
 console.log(apple?'webkit':'chromium','R3 04 actual role fold, read-only until selected, stale request ignored, scoped consent, receipt, deep link PASS');
 await ctx.close();
}finally{await browser.close();await server.close();}
