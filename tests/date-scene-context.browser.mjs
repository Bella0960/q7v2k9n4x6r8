// Synthetic providers only; actual drawer inputs, GEN and SEND through the real date page.
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit';
const server=await startPwaBuiltServer({root:'dist'});
const browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
const model='https://mock-maomao.test/v1',requests=[];
let held=null, release=null;
try {
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url());
  if(u.origin===server.origin){if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-TESTTESTTEST0001',role:'user',status:'active'}}});return r.continue();}
  if(u.origin!==new URL(model).origin)return r.abort();
  if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}});
  const body=r.request().postDataJSON(),gen=body.messages.some(m=>m.content.includes('用户回复建议器'));requests.push({gen,body});
  if(held && !gen){await held;held=null;}
  const text=gen?JSON.stringify({options:[{action:'我朝图书馆走去。',dialogue:'进去吗？'},{action:'我把伞收起。',dialogue:''},{action:'',dialogue:'走吧。'}]}):'他把伞放好，向着门口点了点头。';
  return r.fulfill({status:200,headers:{'Access-Control-Allow-Origin':'*','Content-Type':'text/event-stream'},body:'data: '+JSON.stringify({choices:[{delta:{content:text},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n'});
 });
 await ctx.addInitScript(({model})=>{
  if(localStorage.getItem('__date_scene_logic_seed'))return;localStorage.setItem('__date_scene_logic_seed','1');
  localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'role_a',name:'角色甲',persona:'最初的甲人设',worldBookIds:['book_a']},{id:'role_b',name:'角色乙',persona:'绝不能混入乙角色'}]));
  localStorage.setItem('phone_worldbooks',JSON.stringify([{id:'book_a',title:'本角色挂载',scope:'local',content:'本角色挂载世界书标记'},{id:'book_b',title:'他人私设',scope:'local',content:'严禁混入他人世界书'}]));
  localStorage.setItem('chat_worldbooks_role_a',JSON.stringify(['book_a']));
  localStorage.setItem('myProfile',JSON.stringify({nickname:'默认身份',about:'默认本人设定'}));
  localStorage.setItem('user_masks',JSON.stringify([{id:'mask_a',name:'已选面具',nickname:'当前面具昵称',persona:'当前面具本人设定'},{id:'mask_b',name:'另一面具',nickname:'其他面具昵称',persona:'其他面具本人设定'}]));localStorage.setItem('active_mask_id','mask_a');
  localStorage.setItem('chat_memories_role_a',JSON.stringify([{id:'confirmed',content:'角色确认记忆标记',status:'confirmed',importance:5},{id:'unconfirmed',content:'不能注入未确认记忆',status:'pending',importance:5}]));
  localStorage.setItem('api_profiles_v1',JSON.stringify([{id:'mock',name:'mock',provider:'custom',baseUrl:model,apiKey:'synthetic-gen-key',model:'mock'}]));localStorage.setItem('api_active_profile','mock');
  localStorage.setItem('api_settings',JSON.stringify({apiKey:'synthetic-gen-key',model:'mock',baseUrl:model}));
  localStorage.setItem('date_writing_opts',JSON.stringify({wordBase:200,replyStyles:[{id:'voice_a',name:'测试文风',prompt:'自然接话',selected:true}]}));
  localStorage.setItem('chat_history_role_a',JSON.stringify([{mid:'old1',role:'assistant',mode:'date',time:1766409300000,text:'他先在门口等候。'}]));
  localStorage.setItem('chat_history_role_b',JSON.stringify([{mid:'other',role:'user',text:'乙的独立记录'}]));
 },{model});
 const page=await ctx.newPage();page.setDefaultTimeout(18000);
 await page.goto(server.origin+'/chat/date/date.html?id=role_a&scene='+encodeURIComponent('约定公园'));
 await page.locator('#dateInput').waitFor();
 await page.waitForFunction(()=>window.PhoneAPI&&window.PhoneStream&&document.querySelector('#story').textContent.includes('等候'));
 await page.keyboard.press('Alt+ArrowRight');const drawer=page.locator('#drawer[aria-hidden=false]');await drawer.waitFor();
 const locationSection=drawer.locator('details.major').filter({hasText:'场景与背景'});await locationSection.locator(':scope>summary').tap();
 const fields=locationSection.locator('details.minor').filter({hasText:'地点与天气'});await fields.locator(':scope>summary').tap();
 await fields.locator('#placeZh').fill('江边图书馆');await fields.locator('#placeZh').press('Tab');
 await fields.locator('#weatherZh').fill('微雨');await fields.locator('#weatherZh').press('Tab');
 await drawer.locator('#closeDrawer').tap();
 await page.evaluate(()=>{const records=JSON.parse(localStorage.getItem('ai_custom_characters'));records[0].persona='刚更新的甲人设'+'甲'.repeat(4200)+'最后的人设细节';localStorage.setItem('ai_custom_characters',JSON.stringify(records));});
 await page.locator('#replyOptionsBtn').tap();const card=page.locator('#replySuggestionsList .reply-suggestion-card').first();await card.waitFor();
 assert.equal(requests.length,1);let gen=requests[0].body.messages.map(m=>m.content).join('\n');assert.match(gen,/江边图书馆/);assert.match(gen,/微雨/);assert.match(gen,/刚更新的甲人设/);assert.match(gen,/最后的人设细节/);assert.match(gen,/本角色挂载世界书标记/);assert.match(gen,/当前面具本人设定/);assert.match(gen,/角色确认记忆标记/);assert.doesNotMatch(gen,/最初的甲人设|绝不能混入乙角色|严禁混入他人世界书|其他面具本人设定|不能注入未确认记忆/);
 await card.tap();await page.waitForFunction(()=>!document.querySelector('#dateSend').disabled);
 assert.equal(requests.filter(r=>!r.gen).length,1);const normal=requests.find(r=>!r.gen).body.messages.map(m=>m.content).join('\n');assert.match(normal,/江边图书馆/);assert.match(normal,/微雨/);assert.match(normal,/刚更新的甲人设/);assert.match(normal,/最后的人设细节/);assert.match(normal,/本角色挂载世界书标记/);assert.match(normal,/当前面具本人设定/);assert.match(normal,/角色确认记忆标记/);assert.doesNotMatch(normal,/最初的甲人设|绝不能混入乙角色|乙的独立记录|严禁混入他人世界书|其他面具本人设定|不能注入未确认记忆/);
 const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_role_a')));assert.equal(saved[0].mid,'old1');assert.equal(saved.filter(m=>m.dateGenCandidate).length,1);assert.equal(saved.at(-1).role,'assistant');
 // A manual SEND has already persisted the user action while the provider is in flight.
 held=new Promise(resolve=>release=resolve);
 await page.locator('#dateInput').fill('并发前输入');await page.locator('#dateSend').tap();
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('chat_history_role_a')).at(-1).text.includes('并发前输入'));
 for(let i=0;i<300&&requests.length<3;i++)await new Promise(r=>setTimeout(r,30));assert.equal(requests.length,3,'manual SEND request arrived');
 await page.evaluate(()=>{const role=JSON.parse(localStorage.getItem('ai_custom_characters'));role[0].persona+='另一个窗口更新的人设';localStorage.setItem('ai_custom_characters',JSON.stringify(role));});
 release(); await page.waitForFunction(()=>!document.querySelector('#dateSend').disabled);
 let after=await page.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_role_a')));assert.equal(after.at(-1).role,'user');assert.match(after.at(-1).text,/并发前输入/);
 // The exact same saved action is retried via continue, not written twice.
 await page.keyboard.press('Alt+ArrowRight');await drawer.waitFor();await drawer.locator('details.major').first().locator(':scope > summary').tap();await drawer.locator('#continueBtn').tap();await drawer.locator('#closeDrawer').tap();await page.waitForFunction(()=>!document.querySelector('#dateSend').disabled);
 assert.equal(requests.length,4);after=await page.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_role_a')));assert.equal(after.filter(x=>x.text.includes('并发前输入')).length,1);assert.equal(after.at(-1).role,'assistant');
 // A mandatory oversized persona is explicitly rejected before dispatch; no truncation and no duplicate send.
 await page.evaluate(()=>{const role=JSON.parse(localStorage.getItem('ai_custom_characters'));role[0].persona='甲'.repeat(25000);localStorage.setItem('ai_custom_characters',JSON.stringify(role));});
 await page.locator('#dateInput').fill('预算超限保留我');await page.locator('#dateSend').tap();await page.waitForFunction(()=>!document.querySelector('#dateSend').disabled);
 assert.equal(requests.length,4);assert.match(await page.locator('#story').innerText(),/超过本地请求容量/);
 after=await page.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_role_a')));assert.equal(after.at(-1).text,'预算超限保留我');
 console.log('PASS stale manual reply rejected, retry without duplicate, oversized mandatory persona no network');
 await page.evaluate(()=>{const role=JSON.parse(localStorage.getItem('ai_custom_characters'));role[0].persona='恢复可用人设';localStorage.setItem('ai_custom_characters',JSON.stringify(role));localStorage.setItem('phone_current_contact','role_a');});
 await page.goto(server.origin+'/chat/date/date.html');await page.locator('#dateInput').waitFor();await page.waitForFunction(()=>window.PhoneAPI&&document.querySelector('#story').textContent.includes('预算超限保留我'));
 await page.locator('#replyOptionsBtn').tap();await card.waitFor();assert.equal(requests.length,5);assert.match(requests[4].body.messages[0].content,/恢复可用人设/);
 console.log('PASS desktop entry with resolved role and actual GEN');
 console.log('PASS actual scene inputs and fresh persona in both GEN and SEND; exactly two synthetic requests; history and role isolation kept',apple?'WebKit':'Chromium');await ctx.close();
}finally{await browser.close();await server.close();}
