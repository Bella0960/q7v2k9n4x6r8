import assert from 'node:assert/strict';
import {createServer} from 'vite';
import fs from 'node:fs';
const {chromium,webkit}=await import(process.env.PLAYWRIGHT_PACKAGE||'playwright');
const apple=process.env.ENGINE==='webkit';
const port=Number(process.env.MEMORY_BUSINESS_PORT)||4650;
const server=await createServer({server:{host:'127.0.0.1',port,strictPort:true},logLevel:'silent'});
await server.listen();
const browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined}));
try {
 const page=await browser.newPage({viewport:{width:390,height:844}});
 const modelCalls=[],errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 const home='http://127.0.0.1:'+port;
 await page.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.pathname==='/v1/chat/completions'){
     const request=route.request().postDataJSON(),messages=request.messages;
     const data=JSON.parse(messages.at(-1).content);
     modelCalls.push(data);
     assert.ok(data.length>0&&data.length<=30);
     assert.ok(data.every(x=>x.day===data[0].day));
     assert.ok(data.every(x=>!x.text.includes('FOREIGN-PRIVATE')));
     const first=data[0],last=data.at(-1);
     const content='双方围绕'+first.text+'至'+last.text+'进行了具体讨论，保留了这一天尚未落实的约定。';
     const result=[{content,category:'detail',importance:modelCalls.length>=9?5:3,
       evidence:[{n:first.n,quote:first.text},{n:last.n,quote:last.text}]}];
     return route.fulfill({json:{choices:[{message:{content:JSON.stringify(result)}}]}});
   }
   return url.hostname==='127.0.0.1'?route.continue():route.abort();
 });
 await page.goto(home+'/diary/diary-v19-hidden-functions-v4.html');
 const records=await page.evaluate(()=>{
   const put=(key,value)=>localStorage.setItem(key,JSON.stringify(value));
   const rows=[];
   for(let i=0;i<342;i++)rows.push({mid:'m'+i,role:i%2?'assistant':'user',text:'具体事件'+String(i).padStart(3,'0'),type:'text',
     time:new Date(2026,11,i<300?22:23,12,0,i%60).getTime()});
   rows.splice(250,0,{mid:'hidden',role:'user',text:'FOREIGN-PRIVATE',hiddenInV21:true,time:rows[249].time});
   rows.push({mid:'other',role:'user',text:'FOREIGN-PRIVATE',sourceRoleId:'b'});
   put('ai_custom_characters',[{id:'a',name:'测试角色'},{id:'b',name:'另一角色'}]);
   put('chat_history_a',rows);
   put('chat_history_b',[{role:'user',text:'FOREIGN-PRIVATE',mid:'b'}]);
   put('api_settings',{apiKey:'test-only',baseUrl:location.origin+'/v1',model:'test'});
   put('chat_memories_a',[{id:'manual-keep',content:'用户自己写入的固定记忆',status:'fixed',category:'key'}]);
   localStorage.phone_current_contact='a';
   return localStorage.chat_history_a;
 });
 await page.goto(home+'/memory-space/memory-original-plus-v5.html?id=a');
 await page.locator('.strip-item[data-role=a]').waitFor();
 assert.equal(modelCalls.length,0);
 await page.locator('#phoneTheme>.top-nav .nav-text:last-child').click();
 await page.locator('#batchBtn').evaluate(e=>e.closest('details').open=true);
 let prior=0;
 while(prior<344){
   await page.locator('#batchBtn').click();
   await page.locator('#confirm').click();
   await page.waitForFunction(n=>Number(localStorage.chat_summary_processed_a)>n,prior);
   prior=await page.evaluate(()=>Number(localStorage.chat_summary_processed_a));
 }
 assert.equal(prior,344);
 assert.equal(modelCalls.length,12);
 assert.equal(await page.evaluate(()=>localStorage.chat_history_a),records,'raw chat history must remain exact');
 const original=await page.evaluate(()=>PhoneStorage.getMemories('a'));
 assert.equal(original.length,3);
 assert.equal(original.filter(x=>x.source==='daily-summary').length,2);
 assert.ok(original.find(x=>x.episodeDay==='2026-12-22').content.includes('具体事件299'));
 assert.ok(original.find(x=>x.episodeDay==='2026-12-23').content.includes('具体事件341'));
 await page.locator('#batchBtn').click();await page.waitForTimeout(200);assert.equal(modelCalls.length,12);
 await page.reload();
 assert.equal(await page.locator('#memList .mem-block').count(),2);
 assert.match(await page.locator('#memList .m-date').first().innerText(),/12.23/);
 if(process.env.MEMORY_SCREENSHOT)await page.screenshot({path:process.env.MEMORY_SCREENSHOT,fullPage:false});
 await page.locator('.mao-index-trigger').click();
 await page.locator('#browse > summary').click();
 assert.match(await page.locator('#history').innerText(),/具体事件341/);
 assert.doesNotMatch(await page.locator('#history').innerText(),/FOREIGN-PRIVATE/);
 await page.locator('#manage > summary').click();
 assert.equal(await page.locator('#library article').count(),3);
 await page.locator('.strip-item[data-role=b]').click();
 assert.equal(await page.locator('#memList .mem-block').count(),0);
 assert.equal(await page.evaluate(()=>localStorage.chat_history_a),records);
 assert.deepEqual(errors,[]);
 console.log('PASS 342 real-page message batch coverage, two day narratives, late-event inclusion, no repeated API, preserved raw history and scope isolation',apple?'WebKit':'Chromium');
}finally{await browser.close();await server.close()}
