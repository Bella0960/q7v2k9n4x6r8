import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const account='MAO-LIVEHOSTTEST01';
const roles=[{id:'role-a',name:'主播甲',persona:'PERSONA_A',accountId:account,lifeEvents:[null,{title:'REAL_LIFE',status:'planned'},{title:'FOREIGN_LIFE',ownerAccountId:'MAO-FOREIGN01'}]},
{id:'role-b',name:'主播乙',persona:'PERSONA_B'}, {id:'foreign',name:'FOREIGN_ROLE',ownerAccountId:'MAO-FOREIGN01'}, {id:'dupe',name:'DUP_A'},{id:'dupe',name:'DUP_B'}];
for(const [name,engine] of [['chromium',chromium],['webkit',webkit]])test('live true role ownership and prompt privacy on the real page: '+name,{timeout:100000},async()=>{
 const server=await startPwaBuiltServer();let browser,releaseHeld;
 try{
   browser=await engine.launch(name==='chromium'?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}:{});const ctx=await browser.newContext({...devices[name==='webkit'?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
   const requests=[];
   await ctx.route('**/*',async r=>{const u=new URL(r.request().url());if(['blob:','data:'].includes(u.protocol))return r.continue();if(u.origin!==server.origin)return r.abort();if(u.pathname==='/companion/live.html'){const response=await r.fetch(),html=await response.text(),body=html.replace('<head>','<head><meta name="mao-account-id" content="'+account+'"><script>window.__MAO_ACCOUNT_SCOPE__={accountId:"'+account+'",ready:true}</script>');assert.notEqual(body,html);return r.fulfill({response,body});}return r.continue();});
   await ctx.route('**/fixture-provider/chat/completions',async r=>{
     const data=r.request().postDataJSON();requests.push(data);
     const hold=data.messages.some(m=>m.role==='user'&&m.content.includes('等待角色离开'));
     if(hold)await new Promise(resolve=>{releaseHeld=resolve;});
     try{await r.fulfill({json:{choices:[{message:{content:hold?'旧房延迟回复':'真实角色回复'}}],usage:{prompt_tokens:4,completion_tokens:3}}});}catch(e){}
   });
   await ctx.addInitScript(({origin,roles})=>{if(!location.pathname.endsWith('/companion/live.html')||localStorage.getItem('fixture-live-scope'))return;localStorage.setItem('fixture-live-scope','1');localStorage.setItem('ai_custom_characters',JSON.stringify(roles));localStorage.setItem('phone_current_contact','role-a');
      localStorage.setItem('chat_history_role-a',JSON.stringify([{role:'assistant',text:'REAL_CHAT'},{role:'user',text:'FOREIGN_CHAT',ownerAccountId:'MAO-FOREIGN01'},{role:'assistant',text:'HIDDEN_CHAT',hiddenInV21:true},{role:'assistant',text:'OTHER_CHAT',sourceRoleId:'role-b'}]));
      localStorage.setItem('chat_memories_role-a',JSON.stringify([{sourceRoleId:'role-a',content:'REAL_MEMORY',status:'confirmed'},{sourceRoleId:'role-a',content:'PENDING_MEMORY',status:'pending'},{sourceRoleId:'role-a',content:'FOREIGN_MEMORY',ownerAccountId:'MAO-FOREIGN01'}]));
      localStorage.setItem('api_profiles_v1',JSON.stringify([{id:'fixture',apiKey:'synthetic-only',baseUrl:origin+'/fixture-provider',model:'fixture-model'}]));localStorage.setItem('api_active_profile','fixture');
   },{origin:server.origin,roles});
   const p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(15000);
   const url=server.origin+'/companion/live.html',send=async text=>{await p.locator('#messageInput').fill(text);await p.locator('#messageInput').press('Enter')};
   await p.goto(url);await p.getByText('主播甲 的直播间',{exact:true}).first().waitFor();
   const tap=async sel=>{const point=await p.waitForFunction(sel=>{const e=document.querySelector(sel);if(!e||e.disabled)return null;const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,h=document.elementFromPoint(x,y);return r.width&&r.height&&(h===e||e.contains(h))?{x,y}:null},sel);const {x,y}=await point.jsonValue();await p.touchscreen.tap(x,y)};
   await send('你好，主播');await p.getByText('真实角色回复',{exact:true}).waitFor();assert.equal(requests.length,1);
   const prompt=requests[0].messages[0].content;
   for(const marker of ['PERSONA_A','REAL_CHAT','REAL_MEMORY','REAL_LIFE'])assert.ok(prompt.includes(marker),marker);
   assert.doesNotMatch(prompt,/PERSONA_B|FOREIGN_|HIDDEN_CHAT|PENDING_MEMORY|OTHER_CHAT/);
   await tap('#likeBtn');const before=await p.evaluate(()=>localStorage.getItem('maomao_live_room_state_v1'));assert.equal(JSON.parse(before)[account+'::role-a'].likes,1);
   // Same-document switch with no storage event: the next real UI action must fail closed.
   await p.evaluate(()=>{localStorage.setItem('phone_current_contact','role-b');document.querySelector('#followBtn').click()});
   await p.getByText('角色或登录状态已变化，请返回重新进入').waitFor();assert.equal(await p.locator('#messageInput').isDisabled(),true);assert.equal(await p.locator('#hostPortrait').evaluate(e=>e.style.backgroundImage),'none');
   assert.equal(await p.evaluate(()=>localStorage.getItem('maomao_live_room_state_v1')),before);assert.equal(await p.locator('#chatStream > *').count(),0);
   // Explicit role room remains on that role, independent of the selected chat.
   await p.goto(url+'?roleId=role-a');await p.getByText('主播甲 的直播间',{exact:true}).first().waitFor();assert.equal(await p.locator('#likeCount').textContent(),'1');await tap('#likeBtn');
   const beforeDelete=await p.evaluate(()=>localStorage.getItem('maomao_live_room_state_v1'));assert.equal(JSON.parse(beforeDelete)[account+'::role-a'].likes,2);
   await send('等待角色离开');for(let i=0;i<100&&!releaseHeld;i++)await new Promise(r=>setTimeout(r,100));assert.ok(releaseHeld,'provider fixture did not start');
   await p.evaluate(()=>{localStorage.setItem('ai_custom_characters',JSON.stringify(JSON.parse(localStorage.getItem('ai_custom_characters')).filter(x=>x.id!=='role-a')));window.dispatchEvent(new StorageEvent('storage',{key:'ai_custom_characters'}))});
   await p.getByText('角色或登录状态已变化，请返回重新进入').waitFor();releaseHeld();await p.waitForTimeout(400);
   assert.equal(await p.getByText('旧房延迟回复').count(),0);assert.equal(await p.evaluate(()=>localStorage.getItem('maomao_live_room_state_v1')),beforeDelete);assert.equal(await p.locator('#roomSettingsBtn').isDisabled(),true);assert.equal(requests.length,2);
   // Removed, foreign and duplicate imports must not appear in the host chooser.
   await p.goto(url+'?roleId=foreign');await p.locator('#chooseHost').waitFor({state:'visible'});assert.deepEqual(await p.locator('#chooseHost option').evaluateAll(es=>es.map(e=>e.value)),['','role-b']);assert.equal(await p.locator('#messageInput').isDisabled(),true);
   await p.locator('#chooseHost').selectOption('role-b');await p.getByText('主播乙 的直播间',{exact:true}).first().waitFor();assert.equal(await p.locator('#likeCount').textContent(),'0');
   // Even an unchanged role ID must stop if account identity changes.
   await p.evaluate(()=>{window.__MAO_ACCOUNT_SCOPE__={accountId:'MAO-FOREIGN01',ready:true};document.querySelector('#likeBtn').click()});
   await p.getByText('角色或登录状态已变化，请返回重新进入').waitFor();assert.equal(await p.evaluate(()=>localStorage.getItem('maomao_live_room_state_v1')),beforeDelete);
   assert.equal(requests.length,2);assert.deepEqual(errors,[]);await ctx.close();
 }finally{if(releaseHeld)releaseHeld();if(browser)await browser.close();await server.close()}
});
