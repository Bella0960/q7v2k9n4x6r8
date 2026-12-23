import assert from 'node:assert/strict';import {chromium,webkit,devices} from 'playwright';import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer(),browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
const A='MAO-ABCDEFGHIJKL',B='MAO-MNOPQRSTUVWX';
try{
const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
let active=A;
await ctx.route('**/*',async r=>{const url=r.request().url();if(url.endsWith('/api/accounts/me'))return r.fulfill({json:{ok:true,account:{id:active,status:'active',role:'user'}}});if(!url.startsWith(server.origin+'/'))return r.abort();if(r.request().isNavigationRequest()&&url.endsWith('.html')){const res=await r.fetch();const html=await res.text();return r.fulfill({response:res,body:html.replace(/<head[^>]*>/i,m=>m+'<meta name="mao-account-id" content="'+active+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>')});}return r.continue();});
await ctx.addInitScript(()=>{window.fixtureNativeIDB=indexedDB;});
const p=await ctx.newPage();p.setDefaultTimeout(15000);await p.goto(server.origin+'/settings/cloud-push.html');await p.waitForFunction(()=>!!window.MaomaoCloud?.getRolePreview&&window.__MAO_ACCOUNT_SCOPE__?.ready);
await p.evaluate(()=>localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'role-a',name:'本机小狐狸',persona:'PRIVATE_PERSONA_NOT_IN_PREVIEW',memory:'PRIVATE_MEMORY_NOT_IN_PREVIEW'}])));
const read=async id=>p.evaluate(id=>new Promise((resolve,reject)=>{const r=fixtureNativeIDB.open('__mao_account_v1__'+encodeURIComponent(id)+'__mao-local-role-preview-v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('preferences',{keyPath:'accountId'});r.onerror=()=>reject(r.error);r.onsuccess=()=>{const db=r.result,tx=db.transaction('preferences'),q=tx.objectStore('preferences').get(id);tx.oncomplete=()=>{db.close();resolve(q.result||null)};tx.onerror=()=>reject(tx.error);};}),id);
const control=p.locator('#cloudRolePreviewToggle');await p.waitForFunction(()=>!document.getElementById('cloudRolePreviewToggle').disabled);assert.ok(!(await control.isChecked()));assert.equal(await read(A),null);
await p.locator('label[aria-label="云端角色消息预览"]').tap();await p.waitForFunction(()=>document.getElementById('cloudRolePreviewToggle').checked&&!document.getElementById('cloudRolePreviewToggle').disabled);
const saved=await read(A);assert.deepEqual(saved,{version:1,accountId:A,enabled:true,roles:[['role-a','本机小狐狸']]});
assert.doesNotMatch(JSON.stringify(saved),/PRIVATE_PERSONA|PRIVATE_MEMORY/);
// Visible role rename updates only the tiny map, not private content.
await p.evaluate(({A})=>{localStorage.ai_custom_characters=JSON.stringify([{id:'role-a',name:'改名后的小狐狸',persona:'PRIVATE_PERSONA_NOT_IN_PREVIEW'}]);window.dispatchEvent(new CustomEvent('mao:local-notifier-dirty',{detail:{accountId:A,keys:['ai_custom_characters']}}))},{A});
for(let n=0;n<100&&(await read(A))?.roles[0][1]!=='改名后的小狐狸';n++)await p.waitForTimeout(30);assert.equal((await read(A)).roles[0][1],'改名后的小狐狸');
const another=await ctx.newPage();await another.goto(server.origin+'/settings/cloud-push.html');await another.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready);await p.bringToFront();await another.evaluate(()=>localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'role-a',name:'跨页改名',persona:'PRIVATE_PERSONA_NOT_IN_PREVIEW'}])));for(let n=0;n<100&&(await read(A))?.roles[0][1]!=='跨页改名';n++)await p.waitForTimeout(30);assert.equal((await read(A)).roles[0][1],'跨页改名');await another.close();
active=B;await p.goto(server.origin+'/settings/cloud-push.html');await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready&&!!window.MaomaoCloud?.getRolePreview);assert.equal((await p.evaluate(()=>MaomaoCloud.getRolePreview())).enabled,false);assert.equal(await read(B),null);
active=A;
await p.goto(server.origin+'/settings/settings.html');await p.locator('.lp-item[data-idx="3"]').tap();const root=p.locator('.v9-shadow-host[data-v9-page="04"]'),toggle=root.locator('#rolePreviewSwitch04');
await toggle.waitFor();await p.waitForFunction(()=>{const b=document.querySelector('[data-v9-page="04"]')?.shadowRoot?.getElementById('rolePreviewSwitch04');return b&&!b.disabled&&b.getAttribute('aria-pressed')==='true'});
await toggle.tap();await p.waitForFunction(()=>{const b=document.querySelector('[data-v9-page="04"]')?.shadowRoot?.getElementById('rolePreviewSwitch04');return b&&!b.disabled&&b.getAttribute('aria-pressed')==='false'});assert.equal(await read(A),null);
console.log(apple?'webkit':'chromium','actual browser local IndexedDB opt-in, role rename, account isolation, off via Settings04 PASS');await ctx.close();
}finally{await browser.close();await server.close();}
