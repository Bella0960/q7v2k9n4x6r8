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
let state='valid';const extraction=[], chatPrompts=[];
try {
 const context=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
 await context.route(u=>u.origin!==server.origin&&u.origin!==modelURL,r=>r.abort());
 await context.route(u=>u.origin===server.origin && ['/chat/v21/r21.html','/memory-space/memory-original-plus-v5.html'].includes(u.pathname),async r=>{
   const response=await r.fetch(); const html=await response.text();
   return r.fulfill({response,body:html.replace(/<head[^>]*>/i,h=>h+'<meta name="mao-account-id" content="'+account+'">')});
 });
 await context.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:account,role:'super_admin',status:'active'}}}));
 await context.route(modelURL+'/**',async r=>{
   const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'POST,OPTIONS'};
   if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});
   const payload=r.request().postDataJSON();
   if(payload.stream===true){
     chatPrompts.push(payload.messages.filter(x=>x.role==='system').map(x=>x.content).join('\n'));
     return r.fulfill({headers:{...headers,'content-type':'text/event-stream'},body:'data: '+JSON.stringify({choices:[{delta:{content:reply}}]})+'\n\ndata: [DONE]\n\n'});
   }
   extraction.push(JSON.parse(payload.messages.findLast(x=>x.role==='user').content));
   if(state==='stale')await page.evaluate(()=>{document.querySelector('meta[name="mao-account-id"]').content='MAO-OTHER000001'});
   const content=state==='false'?JSON.stringify({has_memory:false,memories:[]}):state==='bad'?'not-json':
     state==='echo'?JSON.stringify({has_memory:true,memories:[{...memory,content:extraction.at(-1).user_message}]}):result;
   return r.fulfill({headers,json:{choices:[{message:{content}}]}});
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
 const drafts=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('chat_memories_A')||'[]').filter(x=>x.source==='daily-summary'));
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
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('chat_memories_A')||'[]').some(x=>x.source==='daily-summary'));
 assert.deepEqual(extraction[0],{user_message:'下次一起看电影吗？',assistant_reply:reply,existing_memories:['valid-memory']});
 assert.equal((await drafts())[0].status,'pending');
 assert.equal((await drafts())[0].episode,true);
 assert.ok((await drafts())[0].episodeAt);
 // Reproduce already persisted drafts from the previous writer, plus scoped
 // history and hidden rows. Merely opening the view must not rewrite them.
 const archivedRaw=await page.evaluate(()=>{
   const memories=JSON.parse(localStorage.chat_memories_A);
   var current=memories.find(m=>m.source==='daily-summary');
   memories.push({id:'old-extracted-evidence',source:'turn-extraction',sourceTurnId:'legacy-u',sourceReplyIds:['legacy-r'],sourceRoleId:'A',accountId:current.accountId,episodeAt:current.episodeAt,content:'过去曾讨论周末一起散步，双方尚未约定具体地点和时间，这是一项未完成的安排。',status:'pending',importance:3});
   localStorage.chat_memories_A=JSON.stringify(memories);
   const rows=JSON.parse(localStorage.chat_history_A);
   rows.push({role:'assistant',type:'text',mid:'hidden-chat-row',hiddenInV21:true,text:'hidden-chat-not-in-index'});
   localStorage.chat_history_A=JSON.stringify(rows);
   return localStorage.chat_memories_A;
 });
 // Open the same built Memory Space reached from the chat app. The earlier
 // extractor format already in user storage has provenance but no episode flag.
 const archive=await context.newPage();
 await archive.goto(server.origin+'/memory-space/memory-original-plus-v5.html?id=A');
 await archive.locator('.strip-item[data-role=A]').waitFor();
 assert.match(await archive.innerText('#memList'),/用户提议下次一起看电影/);
 assert.equal(await archive.evaluate(()=>localStorage.chat_memories_A),archivedRaw);
 assert.equal(await archive.locator('#memList .mem-block').count(),1);
 assert.doesNotMatch(await archive.innerText('#memList'),/earlier-turn-not-in-extraction|valid-memory|private-memory|cross-role|cross-account/);
 await archive.locator('.mao-index-trigger').click();
 await archive.locator('#browse > summary').click();
 assert.match(await archive.innerText('#history'),/earlier-turn-not-in-extraction/);
 assert.doesNotMatch(await archive.innerText('#history'),/hidden-chat-not-in-index/);
 await archive.locator('#manage > summary').click();
 assert.match(await archive.innerText('#library'),/PENDING/);
 await archive.goto(server.origin+'/memory-space/memory-original-plus-v5.html?id=B');
 assert.equal(await archive.locator('.strip-item.active').getAttribute('data-role'),'B');
 assert.doesNotMatch(await archive.innerText('#memList'),/用户提议下次一起看电影/);

 state='echo';
 await send('我和朋友约好了下周三一起去图书馆自习然后去附近吃晚饭回家之前还要记得把书还给管理员。');
 await settle();
 assert.equal(extraction.length,2);
 assert.equal((await drafts()).length,1,'refuse verbatim user turn presented as an episode');
 assert.ok(!chatPrompts.at(-1).includes(memory.content),'pending episode must not enter ordinary chat prompt');
 assert.doesNotMatch(chatPrompts.at(-1),/private-memory|cross-role|cross-account/);
 await archive.goto(server.origin+'/memory-space/memory-original-plus-v5.html?id=A');
 await archive.locator('.mao-index-trigger').click();
 await archive.locator('#manage > summary').click();
 await archive.locator('#library article').filter({hasText:memory.content}).locator('[data-act=confirm]').click();
 await archive.close();
 assert.equal((await drafts())[0].status,'confirmed','existing pending draft remains confirmable by the actual UI');

 for(const [i,value] of ['false','bad','valid','stale'].entries()){
   state=value;await send('这是另外一轮话题 '+i);await settle();
   assert.equal(extraction.length,i+3);assert.equal((await drafts()).length,1);
   assert.ok(chatPrompts.at(-1).includes(memory.content),'only the confirmed episode is included in subsequent recall');
 }
 console.log('PASS persisted real R21 day draft, grouped legacy evidence without rewrite, transcript separation, consent, no raw-echo/no pending recall, account isolation',apple?'WebKit':'Chromium');
} finally{await browser.close();await server.close()}
