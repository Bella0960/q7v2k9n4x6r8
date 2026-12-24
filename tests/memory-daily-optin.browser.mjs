import assert from 'node:assert/strict';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const {chromium,webkit,devices}=await import(process.env.PLAYWRIGHT_PACKAGE||'playwright');
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer();
const browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined}));
const account='MAO-FOUNDER000001',modelURL='https://mock-mao-optin.test',extract=[];
try{
 const context=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
 await context.route(u=>u.origin!==server.origin&&u.origin!==modelURL,r=>r.abort());
 await context.route(u=>u.origin===server.origin&&['/chat/v21/r21.html','/memory-space/memory-original-plus-v5.html'].includes(u.pathname),async r=>{
  const response=await r.fetch(),html=await response.text();return r.fulfill({response,body:html.replace(/<head[^>]*>/i,h=>h+'<meta name="mao-account-id" content="'+account+'">')});
 });
 await context.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:account,role:'super_admin',status:'active'}}}));
 await context.route(modelURL+'/**',async r=>{
  const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'POST,OPTIONS'};
  if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});
  const payload=r.request().postDataJSON();
  if(payload.stream===true)return r.fulfill({headers:{...headers,'content-type':'text/event-stream'},body:'data: '+JSON.stringify({choices:[{delta:{content:'好，我记住下次一起去书店，具体时间还没确定。'}}]})+'\n\ndata: [DONE]\n\n'});
  const data=JSON.parse(payload.messages.findLast(x=>x.role==='user').content);extract.push(data);
  const user=data.messages.find(x=>x.speaker==='用户');
  const recent={type:'relationship',importance:'high',content:'用户提出下次一起去书店挑选喜欢的读物，角色表示愿意同行，双方仍未确定具体日期。',evidence:[{n:user.n,quote:user.text}]};
  return r.fulfill({headers,json:{choices:[{message:{content:JSON.stringify({has_memory:true,memories:[recent]})}}]}});
 });
 await context.addInitScript(({account,modelURL})=>{
  window.__MAO_ACCOUNT_SCOPE__={ready:true,accountId:account};
  if(localStorage.getItem('fixture_seed'))return;
  localStorage.fixture_seed='1';const put=(k,v)=>localStorage.setItem(k,JSON.stringify(v));
  put('ai_custom_characters',[{id:'A',name:'小测'}]);const profile={id:'p1',name:'mock',provider:'custom',baseUrl:modelURL+'/v1',apiKey:'mock-key-only',model:'test'};
  put('api_profiles_v1',[profile]);localStorage.api_active_profile='p1';put('api_settings',profile);
  put('chat_history_A',[{mid:'old',role:'user',type:'text',text:'BEFORE-CONSENT-PRIVATE',time:Date.now()-10000},
   {mid:'conflicting-owner',role:'user',type:'text',text:'CONFLICTING-OWNER-PRIVATE',time:Date.now()-1000,accountId:account,ownerAccountId:'OTHER'}]);
 },{account,modelURL});
 const page=await context.newPage();
 await page.goto(server.origin+'/memory-space/memory-original-plus-v5.html?id=A');
 await page.locator('#phoneTheme>.top-nav .nav-text:last-child').click();
 await page.locator('#turnMemory').evaluate(e=>e.closest('details').open=true);
 await page.locator('#turnMemory').click();assert.match(await page.locator('#modalText').innerText(),/新产生/);
 assert.equal(await page.evaluate(()=>localStorage.getItem('chat_daily_memory_optin_v1_A')),null);
 await page.locator('#confirm').click();
 assert.equal(await page.locator('#turnMemory').getAttribute('aria-pressed'),'true');
 const consent=await page.evaluate(()=>JSON.parse(localStorage.chat_daily_memory_optin_v1_A));
 assert.equal(consent.role,'A');assert.equal(consent.account,account);
 await page.goto(server.origin+'/chat/v21/r21.html?chat=A&name='+encodeURIComponent('小测')+'&type=role');
 await page.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='A');
 await page.locator('#messageInput').fill('下次一起去书店挑书吧。');await page.evaluate(()=>window.sendMsg());
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('chat_memories_A')||'[]').some(x=>x.source==='daily-summary'));
 assert.equal(extract.length,1);assert.equal(extract[0].messages.length,2);assert.doesNotMatch(JSON.stringify(extract),/BEFORE-CONSENT-PRIVATE|CONFLICTING-OWNER-PRIVATE/);
 const saved=await page.evaluate(()=>JSON.parse(localStorage.chat_memories_A));assert.equal(saved.length,1);assert.equal(saved[0].status,'pending');
 await page.goto(server.origin+'/memory-space/memory-original-plus-v5.html?id=A');
 await page.locator('#phoneTheme>.top-nav .nav-text:last-child').click();await page.locator('#turnMemory').evaluate(e=>e.closest('details').open=true);
 await page.locator('#turnMemory').click();
 assert.equal(await page.evaluate(()=>localStorage.getItem('chat_daily_memory_optin_v1_A')),null);
 console.log('PASS actual separate day-window opt-in, scoped new messages only, pending storage and immediate opt-out',apple?'WebKit':'Chromium');
}finally{await browser.close();await server.close()}
