import assert from 'node:assert/strict';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const {chromium,webkit,devices}=await import(process.env.PLAYWRIGHT_PACKAGE||'playwright');
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer();
const browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined}));
const account='MAO-FOUNDER000001',modelURL='https://mock-mao-daily.test',records=[];
const events=[
 {at:0,user:'我下午想喝奶茶，草莓味的。',assistant:'等你忙完我们一起去买，还没买呢。',content:'下午用户想喝草莓奶茶，角色提议等用户忙完一起去买；两个人尚未真的购买。'},
 {at:94,user:'今天下午老师说我的作业排版太乱，我打算回去改。',assistant:'慢慢改，我可以陪你梳理作业。',content:'用户下午提到老师批评作业排版，准备回去修改；角色主动表示可以陪用户梳理。'},
 {at:296,user:'下次有空一起去看电影吧，想看悬疑片。',assistant:'好，我们下次再选时间，先记住悬疑片。',content:'晚上双方约好改天一起看悬疑电影，影片和时间都还没有最终确定。'},
 {at:338,user:'今天下雪了，我下班忘记带伞。',assistant:'下次下雪我提醒你带伞，回家记得换掉湿衣服。',content:'次日下雪时用户下班忘了带伞，角色叮嘱回家换湿衣服，并答应以后提醒带伞。'}
];
for(let i=0;i<342;i++){
 const pair=events.find(e=>e.at===i||e.at+1===i);
 records.push({mid:'m'+i,role:i%2?'assistant':'user',type:'text',
  text:pair?(i===pair.at?pair.user:pair.assistant):(i%2?'好，听着呢。':'嗯嗯。'),
  time:new Date(2026,11,i<300?22:23,i>=296&&i<300?20:14,0,i%60).getTime()});
}
let summaries=0,chatPrompts=[];
try{
 const context=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block'});
 await context.route(u=>u.origin!==server.origin&&u.origin!==modelURL,r=>r.abort());
 await context.route(u=>u.origin===server.origin&&['/chat/v21/r21.html','/memory-space/memory-original-plus-v5.html'].includes(u.pathname),async r=>{
  const response=await r.fetch(),html=await response.text();return r.fulfill({response,body:html.replace(/<head[^>]*>/i,h=>h+'<meta name="mao-account-id" content="'+account+'">')});
 });
 await context.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:account,role:'super_admin',status:'active'}}}));
 await context.route(modelURL+'/**',async r=>{
  const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'POST,OPTIONS'};
  if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});
  const payload=r.request().postDataJSON();
  if(payload.stream===true){
   chatPrompts.push(payload.messages.filter(x=>x.role==='system').map(x=>x.content).join('\n'));
   return r.fulfill({headers:{...headers,'content-type':'text/event-stream'},body:'data: '+JSON.stringify({choices:[{delta:{content:'我记得，我们还没确定电影的时间。'}}]})+'\n\ndata: [DONE]\n\n'});
  }
  const data=JSON.parse(payload.messages.findLast(x=>x.role==='user').content);
  summaries++;
  const out=[];
  for(const e of events){
   const u=data.find(x=>x.text===e.user),a=data.find(x=>x.text===e.assistant);
   if(u&&a)out.push({category:'detail',importance:4,content:e.content,evidence:[{n:u.n,quote:e.user},{n:a.n,quote:e.assistant}]});
  }
  return r.fulfill({headers,json:{choices:[{message:{content:JSON.stringify(out)}}]}});
 });
 await context.addInitScript(({account,modelURL,records})=>{
  window.__MAO_ACCOUNT_SCOPE__={ready:true,accountId:account};
  if(localStorage.getItem('fixture_seed'))return;
  localStorage.fixture_seed='1';const put=(k,v)=>localStorage.setItem(k,JSON.stringify(v));
  put('ai_custom_characters',[{id:'A',name:'示例角色',persona:'测试角色'}]);
  const profile={id:'p1',name:'mock',provider:'custom',baseUrl:modelURL+'/v1',apiKey:'mock-key-only',model:'test'};
  put('api_profiles_v1',[profile]);localStorage.api_active_profile='p1';put('api_settings',profile);
  put('chat_history_A',records);localStorage.phone_current_contact='A';
 },{account,modelURL,records});
 const page=await context.newPage();
 await page.goto(server.origin+'/memory-space/memory-original-plus-v5.html?id=A');
 await page.locator('.strip-item[data-role=A]').waitFor();
 await page.locator('#phoneTheme>.top-nav .nav-text:last-child').click();
 await page.locator('#batchBtn').evaluate(e=>e.closest('details').open=true);
 for(let prior=0;prior<records.length;){
  await page.locator('#batchBtn').click();await page.locator('#confirm').click();
  await page.waitForFunction(n=>Number(localStorage.chat_summary_processed_A)>n,prior);
  prior=await page.evaluate(()=>Number(localStorage.chat_summary_processed_A));
 }
 assert.equal(summaries,12);
 await page.reload();assert.equal(await page.locator('#memList .mem-block').count(),2);
 assert.equal(await page.locator('#memList .m-mood').count(),0);
 assert.deepEqual(await page.locator('#memList .mao-record-trigger').allTextContents(),['记忆管理','记忆管理']);
 assert.match(await page.locator('#memList .m-date').first().innerText(),/12.23/);
 const stored=await page.evaluate(()=>PhoneStorage.getMemories('A'));
 assert.equal(stored.length,2);
 const previous=stored.find(x=>x.episodeDay==='2026-12-22');
 assert.match(previous.content,/草莓奶茶/);assert.match(previous.content,/作业排版/);assert.match(previous.content,/悬疑电影/);
 assert.equal(await page.evaluate(()=>localStorage.chat_history_A),JSON.stringify(records));
 await page.locator('#memList .m-head').nth(1).click();
 await page.waitForFunction(()=>document.querySelectorAll('#memList .m-text')[1].textContent.includes('最终确定。'));
 if(process.env.MEMORY_SCREENSHOT)await page.screenshot({path:process.env.MEMORY_SCREENSHOT,scale:'css'});
 await page.locator('#memList .mao-record-trigger').nth(1).click();
 await page.locator('#maoRecordOps button').filter({hasText:'确认记忆'}).click();
 assert.equal(await page.evaluate(()=>PhoneStorage.getMemories('A').find(x=>x.episodeDay==='2026-12-22').status),'confirmed');
 await page.locator('#memList .m-head').nth(1).click();
 await page.locator('#memList .mao-record-trigger').nth(1).click();
 await page.locator('#maoRecordOps button').filter({hasText:'固定记忆'}).click();
 assert.equal(await page.evaluate(()=>PhoneStorage.getMemories('A').find(x=>x.episodeDay==='2026-12-22').status),'fixed');
 await page.locator('#memList .m-head').nth(1).click();
 await page.locator('#memList .mao-record-trigger').nth(1).click();
 await page.locator('#maoRecordOps button').filter({hasText:'取消固定'}).click();
 assert.equal(await page.evaluate(()=>PhoneStorage.getMemories('A').find(x=>x.episodeDay==='2026-12-22').status),'confirmed');
 await page.goto(server.origin+'/chat/v21/r21.html?chat=A&name='+encodeURIComponent('示例角色')+'&type=role');
 await page.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='A');
 await page.locator('#messageInput').fill('那部电影你还记得吗？');await page.evaluate(()=>window.sendMsg());
 await page.waitForFunction(()=>JSON.parse(localStorage.chat_history_A).filter(x=>x.role==='assistant').length>171);
 assert.match(chatPrompts.at(-1),/草莓奶茶/);assert.match(chatPrompts.at(-1),/悬疑电影/);
 assert.doesNotMatch(chatPrompts.at(-1),/角色叮嘱回家换湿衣服/);
 const rawAfter=await page.evaluate(()=>localStorage.chat_history_A);
 await page.goto(server.origin+'/memory-space/memory-original-plus-v5.html?id=A');
 await page.locator('#memList .mao-record-trigger').first().click();
 await page.locator('#maoRecordOps button').filter({hasText:'删除长期记忆'}).click();
 await page.locator('#cancel').click();assert.equal(await page.locator('#memList .mem-block').count(),2);
 await page.locator('#memList .mao-record-trigger').first().click();
 await page.locator('#maoRecordOps button').filter({hasText:'删除长期记忆'}).click();
 await page.locator('#confirm').click();
 assert.equal(await page.locator('#memList .mem-block').count(),1);
 assert.equal(await page.evaluate(()=>localStorage.chat_history_A),rawAfter);

 console.log('PASS two human-readable daily memories from 342 messages, genuine late-event recall after user approval, pending next day excluded, visible management label and real confirm/pin/unpin/delete without MOOD',apple?'WebKit':'Chromium');
}finally{await browser.close();await server.close()}
