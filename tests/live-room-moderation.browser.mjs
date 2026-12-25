import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit';
const browser=await(apple?webkit:chromium).launch({executablePath:apple?undefined:process.env.CHROMIUM_PATH,args:apple?[]:['--no-sandbox']});
const server=await startPwaBuiltServer();
try{
 const context=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
 const requests=[];
 await context.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/companion/live.html'){const response=await r.fetch();return r.fulfill({response,body:(await response.text()).replace('<head>','<head><meta name="mao-account-id" content="MAO-LIVEHOSTTEST01"><script>window.__MAO_ACCOUNT_SCOPE__={accountId:"MAO-LIVEHOSTTEST01",ready:true}</script>')});}return r.continue();});
 await context.route('**/fixture-provider/chat/completions',async r=>{requests.push(r.request().postDataJSON());return r.fulfill({json:{choices:[{message:{content:'只属于我们的回复'}}],usage:{prompt_tokens:4,completion_tokens:3}}});});
 await context.addInitScript(origin=>{if(!location.pathname.endsWith('/companion/live.html')||localStorage.getItem('fixture-live-mod'))return;localStorage.setItem('fixture-live-mod','1');localStorage.ai_custom_characters=JSON.stringify([{id:'role-a',name:'主播甲',persona:'PERSONA_A 甲的性格'},{id:'role-b',name:'主播乙',persona:'PERSONA_B 乙的性格'}]);localStorage.api_profiles_v1=JSON.stringify([{id:'fixture-profile',apiKey:'synthetic-only',baseUrl:origin+'/fixture-provider',model:'fixture-model'}]);localStorage.api_active_profile='fixture-profile';},server.origin);
 const p=await context.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));
 const go=async id=>{await p.goto(server.origin+'/companion/live.html?roleId='+id);await p.waitForFunction(()=>document.querySelector('#hostNameTop').textContent.includes('的直播间'));};
 const tap=async sel=>{const point=await p.waitForFunction(sel=>{const e=document.querySelector(sel);if(!e||e.disabled)return null;const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,h=document.elementFromPoint(x,y);return r.width&&r.height&&(h===e||e.contains(h))?{x,y}:null},sel,{polling:100});const {x,y}=await point.jsonValue();await p.touchscreen.tap(x,y)};
 const open=async()=>{await tap('#roomSettingsBtn');await p.locator('#roomSettings.open').waitFor()};
 const state=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('maomao_live_room_state_v1')||'{}')['MAO-LIVEHOSTTEST01::role-a']?.moderation);
 await go('role-a');await p.waitForTimeout(4000);assert.equal(await p.locator('[data-audience]').count(),0);assert.equal(requests.length,0);
 await open();assert.equal(await p.locator('#audienceMode').inputValue(),'quiet');
 await p.locator('#audienceMode').selectOption('private');await p.locator('#entryNotices').check();await p.locator('#audienceHearts').check();await p.locator('#showViewerCount').uncheck();await p.locator('#liveTopic').fill('聊聊今天');await p.locator('#saveLiveTopic').click();
 const muted=await p.locator('#muteViewer').inputValue();await p.locator('#muteViewerBtn').click();assert.ok((await state()).muted.includes(muted));assert.equal((await state()).topic,'聊聊今天');assert.equal((await state()).audienceMode,'private');await tap('#roomSettingsClose');
 assert.equal(await p.locator('#viewerNum').isVisible(),false);assert.equal(await p.locator('#roomTitle').textContent(),'聊聊今天');
 await p.locator('#messageInput').fill('你好');await p.locator('#messageInput').press('Enter');await p.getByText('只属于我们的回复',{exact:true}).waitFor({timeout:10000});assert.equal(requests.length,1);assert.ok(requests[0].messages[0].content.includes('PERSONA_A'));assert.ok(!requests[0].messages[0].content.includes('PERSONA_B'));assert.ok(requests[0].messages[1].content.includes('用户本人'));assert.ok(requests[0].messages[1].content.includes('你好'));
 await p.reload();await open();assert.equal(await p.locator('#audienceMode').inputValue(),'private');assert.ok(await p.locator('#mutedViewers').textContent().then(x=>x.includes(muted)));await p.locator('#mutedViewers button').click();assert.deepEqual((await state()).muted,[]);await tap('#roomSettingsClose');
 await go('role-b');await open();assert.equal(await p.locator('#audienceMode').inputValue(),'quiet');assert.equal(await p.locator('#liveTopic').inputValue(),'');await tap('#roomSettingsClose');
 await go('role-a');await open();assert.equal(await p.locator('#audienceMode').inputValue(),'private');await tap('#roomSettingsClose');await p.waitForTimeout(14000);assert.equal(await p.locator('[data-audience]').count(),0);assert.equal(requests.length,1);
 assert.deepEqual(errors,[]);console.log('PASS '+(apple?'WebKit':'Chromium')+' live moderation: no intro flood, private room, mute/unmute, persistent role-specific settings and actual persona-provider request; no automatic requests');
}finally{await browser.close();await server.close()}
