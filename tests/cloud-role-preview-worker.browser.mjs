import assert from 'node:assert/strict';
import {readFile,writeFile,unlink} from 'node:fs/promises';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const path='dist/__fixture-role-preview-sw.js';
const source=await readFile('dist/sw.js','utf8');
// Execute the real production read helper in an actual Service Worker realm.
// The additional message hook is test-only and is removed from dist below.
const start=source.indexOf('function visiblePushText('),end=source.search(/self\.addEventListener\([\"']push[\"']/);
assert.ok(start>0&&end>start);
const helperStart=source.search(/\b(?:const|let|var)\s+MASK_PUSH_WIRE\s*=/),helperEnd=source.search(/function\s+pushTargetUrl\s*\(/);assert.ok(helperStart>0&&helperEnd>helperStart);
await writeFile(path,source.slice(helperStart,helperEnd)+source.slice(start,end)+`\nself.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));\nself.addEventListener('message',e=>e.waitUntil(localRolePushPreview(e.data.account,e.data.character,e.data.role).then(result=>e.ports[0].postMessage(result))));`);
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer(),browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
try {
const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844}});
let id='MAO-ABCDEFGHIJKL',role='user';
await ctx.route('**/*',async r=>{const url=r.request().url();if(url.endsWith('/api/accounts/me'))return r.fulfill({json:{ok:true,account:{id,status:'active',role}}});if(!url.startsWith(server.origin+'/'))return r.abort();if(r.request().isNavigationRequest()&&url.endsWith('.html')){const res=await r.fetch();return r.fulfill({response:res,body:(await res.text()).replace(/<head[^>]*>/i,m=>m+'<meta name="mao-account-id" content="'+id+'"><meta name="mao-account-role" content="'+role+'"><meta name="mao-storage-generation" content="dual-v1"><script src="/shared/js/mao-account-scope.js"></script>')});}return r.continue();});
const p=await ctx.newPage();const open=async()=>{await p.goto(server.origin+'/settings/cloud-push.html');await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready&&!!window.MaomaoCloud);};
const lookup=(account,character,role)=>p.evaluate(async data=>{const r=await navigator.serviceWorker.register('/__fixture-role-preview-sw.js',{scope:'/__fixture-preview/'});const w=await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('worker activation timeout')),10000);function ready(){if(r.active?.state==='activated'){clearTimeout(t);resolve(r.active);}else setTimeout(ready,25);}ready();});return new Promise((resolve,reject)=>{const p=new MessageChannel();const t=setTimeout(()=>reject(Error('worker response timeout')),10000);p.port1.onmessage=e=>{clearTimeout(t);p.port1.close();resolve(e.data);};w.postMessage(data,[p.port2]);});},{account,character,role});
const seed=async name=>{await p.evaluate(name=>localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'role-a',name}])),name);await p.evaluate(()=>MaomaoCloud.setRolePreview(true));};
await open();await seed('普通账号角色');assert.equal(await lookup(id,'role-a','user'),'普通账号角色');assert.equal(await lookup(id,'role-a','super_admin'),'');assert.equal(await lookup('MAO-MNOPQRSTUVWX','role-a','user'),'');
const ordinary=id;id='MAO-FOUNDER123456';role='super_admin';await open();await seed('创始账号角色');assert.equal(await lookup(id,'role-a','super_admin'),'创始账号角色');assert.equal(await lookup(id,'role-a','user'),'');assert.equal(await lookup(ordinary,'role-a','user'),'普通账号角色');
await p.evaluate(()=>MaomaoCloud.setRolePreview(false));assert.equal(await lookup(id,'role-a','super_admin'),'');
console.log(apple?'WebKit':'Chromium','real Service Worker physical names for scoped and founder IndexedDB databases PASS');await ctx.close();
}finally{await browser.close();await server.close();await unlink(path).catch(()=>{});}
