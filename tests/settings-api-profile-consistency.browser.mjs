import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer(),browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
const A={id:'A',name:'Fixture A',baseUrl:'https://a.example.test/v1',apiKey:'fixture-a',model:'model-a',temperature:.7,maxTokens:4096};
const B={...A,id:'B',name:'Fixture B',baseUrl:'https://b.example.test/v1',apiKey:'fixture-b',model:'model-b'};
try {
const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
let outside=0;const requests=[];await ctx.route('**/*',r=>{const req=r.request();if(req.url().startsWith(server.origin+'/'))return r.continue();
if(req.url().startsWith('https://a.example.test/')){const headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST,OPTIONS','access-control-allow-headers':'authorization, content-type'};if(req.method()==='OPTIONS')return r.fulfill({status:204,headers});requests.push({url:req.url(),auth:req.headers().authorization,body:req.postDataJSON()});return r.fulfill({headers,json:{choices:[{message:{content:'fixture'}}]}});}
outside++;return r.abort();});
const p=await ctx.newPage();p.setDefaultTimeout(12000);
await p.goto(server.origin+'/settings/settings.html');
const root=p.locator('.v9-shadow-host[data-v9-page="02"]'),el=s=>root.locator(s);
const snapshot=()=>p.evaluate(()=>['api_profiles_v1','api_active_profile','api_settings'].map(k=>localStorage.getItem(k)));
async function setup(rows,active,mirror) {
await p.evaluate(x=>{['api_profiles_v1','api_active_profile','api_settings'].forEach((k,i)=>x[i]===null?localStorage.removeItem(k):localStorage.setItem(k,x[i]));},[rows,active,mirror]);
await p.reload();await p.locator('.lp-item[data-idx="1"]').tap();await el('#providerTrigger').waitFor();
}
async function ensureRuntime(){if(!await p.evaluate(()=>!!window.PhoneStorage))await p.addScriptTag({url:server.origin+'/shared/js/phone/phone_storage.js'});if(!await p.evaluate(()=>!!window.PhoneAPI))await p.addScriptTag({url:server.origin+'/shared/js/phone/phone_api.js'});}
const rows=JSON.stringify([A,B]), mb=JSON.stringify(B);
await setup('{broken','A',mb);assert.deepEqual(await snapshot(),['{broken','A',mb]);assert.match(await el('#pingStatus').textContent(),/异常/);
await el('#pingButton').tap();assert.equal(outside,0);assert.deepEqual(await snapshot(),['{broken','A',mb]);
await setup(rows,'gone',mb);assert.deepEqual(await snapshot(),[rows,'gone',mb]);assert.equal(await el('#modelName').inputValue(),'model-b');assert.match(await el('#pingStatus').textContent(),/请选择/);
await el('#pingButton').tap();assert.equal(outside,0);
await ensureRuntime();assert.equal(await p.evaluate(()=>PhoneStorage.getApiConfig().apiKey),'');
const failure=await p.evaluate(async()=>{try{await PhoneAPI.complete({user:'fixture'});return 'unexpected';}catch(e){return e.message;}});assert.match(failure,/预设待确认/);assert.equal(requests.length,0);assert.equal(outside,0);
await el('#providerTrigger').tap();await el('.holo-option[data-provider="A"]').tap();assert.deepEqual(await snapshot(),[rows,'A',JSON.stringify(A)]);assert.equal(await el('#modelName').inputValue(),'model-a');
await setup(rows,'A',mb);assert.deepEqual(await snapshot(),[rows,'A',mb]);assert.match(await el('#pingStatus').textContent(),/请选择/);
await ensureRuntime();assert.equal(await p.evaluate(()=>PhoneStorage.getApiConfig().apiKey),'fixture-a');assert.equal(await p.evaluate(()=>PhoneAPI.resolveChatConfig().apiKey),'fixture-a');
assert.equal(await p.evaluate(()=>PhoneAPI.complete({user:'fixture'})),'fixture');assert.equal(requests.length,1);assert.equal(requests[0].auth,'Bearer fixture-a');assert.equal(requests[0].body.model,'model-a');assert.equal(outside,0);

await el('#providerTrigger').tap();await el('.holo-option[data-provider="B"]').tap();assert.deepEqual(await snapshot(),[rows,'B',mb]);assert.equal(await el('#modelName').inputValue(),'model-b');
await setup(null,null,mb);const migrated=await snapshot();assert.equal(JSON.parse(migrated[0]).length,1);assert.equal(migrated[1],'B');assert.equal(JSON.parse(migrated[2]).apiKey,'fixture-b');assert.equal(await el('#modelName').inputValue(),'model-b');
assert.equal(outside,0);console.log(apple?'webkit':'chromium','corrupt raw preserved, stale/mismatch no writes or probe, explicit selection and legacy migration PASS');
await ctx.close();
}finally{await browser.close();await server.close();}
