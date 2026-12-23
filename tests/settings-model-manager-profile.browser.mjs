import assert from 'node:assert/strict';import {chromium,webkit,devices} from 'playwright';import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer(),browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
try {
const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
const A={id:'a',name:'A',apiKey:'fixture-a',model:'a-current',baseUrl:'https://model-a.example.test/v1',temperature:.7,maxTokens:4096},B={...A,id:'b',name:'B',apiKey:'fixture-b',model:'b-current',baseUrl:'https://model-b.example.test/v1'};
let requests=[],release;await ctx.route('**/*',async r=>{const req=r.request();if(req.url().startsWith(server.origin+'/'))return r.continue();if(req.url().includes('model-a.example.test')||req.url().includes('model-b.example.test')){const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,OPTIONS','access-control-allow-headers':'authorization, content-type'};if(req.method()==='OPTIONS')return r.fulfill({status:204,headers});requests.push({url:req.url(),auth:req.headers().authorization});await new Promise(res=>release=res);return r.fulfill({headers,json:{data:[{id:'a-result'}]}});}return r.abort();});
const p=await ctx.newPage();p.setDefaultTimeout(12000);await p.goto(server.origin+'/settings/settings.html');
async function setup(id,mirror){await p.evaluate(([a,b,id,mirror])=>{localStorage.api_profiles_v1=JSON.stringify([a,b]);localStorage.api_active_profile=id;localStorage.api_settings=JSON.stringify(mirror);},[A,B,id,mirror]);await p.reload();await p.locator('.lp-item[data-idx="1"]').press('Shift+Enter');await p.locator('#holoOverlay .holo-item').nth(2).tap();await p.locator('#sub-model-manager').waitFor();}
const open=()=>p.locator('#sub-model-manager');
await setup('gone',B);await open().locator('#fetchModelsBtn').tap();await p.waitForTimeout(100);assert.equal(requests.length,0);
await setup('a',B);await open().locator('#fetchModelsBtn').tap();await p.waitForTimeout(100);assert.equal(requests.length,0);
await setup('a',A);await open().locator('#fetchModelsBtn').tap();await p.waitForFunction(()=>!!document.querySelector('#modelFetchStatus'));for(let n=0;!release&&n<300;n++)await new Promise(r=>setTimeout(r,20));assert.ok(release,'actual model request did not dispatch');assert.equal(requests.length,1);assert.equal(requests[0].auth,'Bearer fixture-a');
await p.evaluate(b=>{localStorage.api_active_profile=b.id;localStorage.api_settings=JSON.stringify(b)},B);release();await p.waitForFunction(()=>document.getElementById('modelFetchStatus')?.textContent.includes('无法拉取'));assert.doesNotMatch(await open().locator('#modelList').textContent(),/a-result/);
await open().locator('#newModelId').fill('should-not-write');await open().locator('.sub-save').tap();assert.equal(await p.evaluate(()=>JSON.parse(localStorage.api_settings).model),'b-current');assert.equal(await p.evaluate(()=>JSON.parse(localStorage.api_profiles_v1)[1].model),'b-current');
// Re-enter the same document after earlier valid use; a failed open must clear prior credentials.
await open().locator('[data-sub-back]').tap();await p.evaluate(()=>localStorage.api_active_profile='gone');
await p.locator('.lp-item[data-idx="1"]').press('Shift+Enter');await p.locator('#holoOverlay .holo-item').nth(2).tap();await open().locator('#fetchModelsBtn').tap();await p.waitForTimeout(100);assert.equal(requests.length,1);assert.equal(await open().locator('#modelList').evaluate(el=>el.childElementCount),0);
// A valid model SAVE is owned by the editor rather than the generic closers.
await open().locator('[data-sub-back]').tap();await p.evaluate(b=>{localStorage.api_active_profile=b.id;localStorage.api_settings=JSON.stringify(b)},B);
await p.locator('.lp-item[data-idx="1"]').press('Shift+Enter');await p.locator('#holoOverlay .holo-item').nth(2).tap();await open().locator('#newModelId').fill('b-new');await open().locator('.sub-save').tap();
await p.waitForFunction(()=>JSON.parse(localStorage.api_settings).model==='b-new');
assert.equal(await p.evaluate(()=>JSON.parse(localStorage.api_profiles_v1)[0].model),'a-current');assert.equal(await p.evaluate(()=>JSON.parse(localStorage.api_profiles_v1)[1].model),'b-new');
console.log(apple?'webkit':'chromium','advanced model manager blocks wrong mirror and stale selection/result/save without reusing key PASS');await ctx.close();
}finally{await browser.close();await server.close();}
