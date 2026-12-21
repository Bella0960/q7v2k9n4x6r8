import assert from 'node:assert/strict';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const {chromium,webkit,devices}=await import(process.env.PLAYWRIGHT_PACKAGE||'playwright');
const apple=process.env.ENGINE==='webkit';
const server=await startPwaBuiltServer();
const browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined}));
const account='MAO-FOUNDER000001', modelURL='https://mock-mao-memory.test';
const reply='好的，下次我们一起去看电影。';
const memory={type:'relationship',importance:'normal',content:'用户提议下次一起看电影，角色回应愿意同去。双方还没有选好影片或确定见面时间。'};
const result=JSON.stringify({has_memory:true,memories:[memory]});
let state='valid';const extraction=[];
try {
 const context=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
 await context.route(u=>u.origin!==server.origin&&u.origin!==modelURL,r=>r.abort());
 await context.route(server.origin+'/chat/v21/r21.html?**',async r=>{
   const response=await r.fetch(); const html=await response.text();
   return r.fulfill({response,body:html.replace(/<head[^>]*>/i,h=>h+'<meta name="mao-account-id" content="'+account+'">')});
 });
 await context.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:account,role:'super_admin',status:'active'}}}));
 await context.route(modelURL+'/**',async r=>{
   const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'POST,OPTIONS'};
   if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});
   const payload=r.request().postDataJSON();
   if(payload.stream===true)return r.fulfill({headers:{...headers,'content-type':'text/event-stream'},body:'data: '+JSON.stringify({choices:[{delta:{content:reply}}]})+'\n\ndata: [DONE]\n\n'});
   extraction.push(JSON.parse(payload.messages.findLast(x=>x.role==='user').content));
   if(state==='stale')await page.evaluate(()=>{document.querySelector('meta[name="mao-account-id"]').content='MAO-OTHER000001'});
   return r.fulfill({headers,json:{choices:[{message:{content:state==='false'?JSON.stringify({has_memory:false,memories:[]}):state==='bad'?'not-json':result}}]}});
 });
 await context.addInitScript(({account,modelURL})=>{
   window.__MAO_ACCOUNT_SCOPE__={ready:true,accountId:account};
   if(localStorage.getItem('fixture_seed'))return;
   const put=(key,v)=>localStorage.setItem(key,JSON.stringify(v));
   localStorage.setItem('fixture_seed','1');
   put('ai_custom_characters',[{id:'A',name:'小测',createdAt:1,persona:'测试角色'},{id:'B',name:'另一角色',createdAt:2}]);
   const profile={id:'p1',name:'mock',provider:'custom',baseUrl:modelURL+'/v1',apiKey:'mock-key-only',model:'test'};
   put('api_profiles_v1',[profile]);localStorage.setItem('api_active_profile','p1');put('api_settings',profile);
   put('chat_history_A',[{role:'user',type:'text',mid:'old',text:'earlier-turn-not-in-extraction'}]);
   put('chat_memories_A',[{content:'valid-memory',sourceRoleId:'A',accountId:account},{content:'private-memory',hiddenInV21:true},{content:'cross-role',sourceRoleId:'B'},{content:'cross-account',accountId:'B'}]);
 },{account,modelURL});
 const page=await context.newPage();
 await page.goto(server.origin+'/chat/v21/r21.html?chat=A&name='+encodeURIComponent('小测')+'&type=role');
 await page.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='A');
 const history=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_A')||'[]'));
 const drafts=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('chat_memories_A')||'[]').filter(x=>x.source==='turn-extraction'));
 async function send(text){
   const count=(await history()).filter(x=>x.role==='assistant').length;
   await page.locator('#messageInput').fill(text);
   await page.evaluate(()=>window.sendMsg());
   await page.waitForFunction(n=>JSON.parse(localStorage.getItem('chat_history_A')||'[]').filter(x=>x.role==='assistant').length>n,count);
 }
 const settle=()=>page.waitForTimeout(600);
 await send('未授权时不提取');await settle();assert.equal(extraction.length,0);
 await page.evaluate(()=>localStorage.setItem('chat_turn_memory_optin_v1_A','1'));
 await page.reload();await page.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='A');
 assert.equal(await page.evaluate(()=>localStorage.getItem('chat_turn_memory_optin_v1_B')),null);
 await send('下次一起看电影吗？');
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('chat_memories_A')||'[]').some(x=>x.source==='turn-extraction'));
 assert.deepEqual(extraction[0],{user_message:'下次一起看电影吗？',assistant_reply:reply,existing_memories:['valid-memory']});
 assert.equal((await drafts())[0].status,'pending');
 for(const [i,value] of ['false','bad','valid','stale'].entries()){
   state=value;await send('这是另外一轮话题 '+i);await settle();
   assert.equal(extraction.length,i+2);assert.equal((await drafts()).length,1);
 }
 console.log('PASS persisted real R21 turn, consent reload, exact scoped input, malformed/no-memory/dedup and account switch',apple?'WebKit':'Chromium');
} finally{await browser.close();await server.close()}
