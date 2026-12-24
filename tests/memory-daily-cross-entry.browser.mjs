import assert from 'node:assert/strict';
import {createServer} from 'vite';
const {chromium,webkit}=await import(process.env.PLAYWRIGHT_PACKAGE||'playwright');
const apple=process.env.ENGINE==='webkit',port=Number(process.env.MEMORY_BUSINESS_PORT)||4660;
const server=await createServer({server:{host:'127.0.0.1',port,strictPort:true},logLevel:'silent'});
await server.listen();
const browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined}));
try{
 const page=await browser.newPage({viewport:{width:390,height:844}});
 const home='http://127.0.0.1:'+port,calls=[];
 await page.route('**/*',r=>{
  const u=new URL(r.request().url());
  if(u.pathname==='/v1/chat/completions'){
   const rows=JSON.parse(r.request().postDataJSON().messages.at(-1).content);
   calls.push(rows);
   assert.ok(rows.every(x=>!x.text.includes('PRIVATE')));
   const first=rows[0],last=rows.at(-1);
   return r.fulfill({json:{choices:[{message:{content:JSON.stringify([{content:'双方整理'+first.text+'至'+last.text+'之间的事件，计划还未全部落实，后续仍需共同确认。',category:'detail',importance:4,evidence:[{n:first.n,quote:first.text},{n:last.n,quote:last.text}]}])}}]}});
  }
  return u.hostname==='127.0.0.1'?r.continue():r.abort();
 });
 await page.goto(home+'/diary/diary-v19-hidden-functions-v4.html');
 const original=await page.evaluate(()=>{
  const put=(k,v)=>localStorage.setItem(k,JSON.stringify(v)),rows=[];
  for(let i=0;i<62;i++)rows.push({mid:'id-'+i,role:i%2?'assistant':'user',type:'text',text:'事项'+i,time:new Date(2026,11,i<60?22:23,12).getTime()});
  rows.splice(4,0,{mid:'private',role:'user',type:'text',text:'PRIVATE',hiddenInV21:true,time:rows[3].time});
  put('ai_custom_characters',[{id:'a',name:'测试'}]);put('chat_history_a',rows);
  put('api_settings',{apiKey:'test-only',baseUrl:location.origin+'/v1',model:'test'});return localStorage.chat_history_a;
 });
 await page.goto(home+'/worldbook/memory/memory.html');
 await page.locator('#phoneTheme>.top-nav .nav-text:last-child').click();
 await page.locator('#summary').evaluate(e=>e.open=true);
 await page.locator('#batchBtn').click();
 assert.equal(calls.length,0);await page.locator('#confirm').click();
 await page.waitForFunction(()=>Number(localStorage.chat_summary_processed_a)>0);
 assert.equal(await page.evaluate(()=>+localStorage.chat_summary_processed_a),31);
 await page.goto(home+'/memory-space/memory-original-plus-v5.html?id=a');
 await page.locator('#phoneTheme>.top-nav .nav-text:last-child').click();
 await page.locator('#batchBtn').evaluate(e=>e.closest('details').open=true);
 await page.locator('#batchBtn').click();await page.locator('#confirm').click();
 await page.waitForFunction(()=>Number(localStorage.chat_summary_processed_a)>31);
 assert.equal(await page.evaluate(()=>+localStorage.chat_summary_processed_a),61);
 await page.locator('#batchBtn').click();await page.locator('#confirm').click();
 await page.waitForFunction(()=>Number(localStorage.chat_summary_processed_a)>61);
 assert.equal(await page.evaluate(()=>+localStorage.chat_summary_processed_a),63);
 const rows=await page.evaluate(()=>PhoneStorage.getMemories('a'));
 assert.equal(rows.length,2);
 assert.match(rows.find(x=>x.episodeDay==='2026-12-22').content,/事项0至事项29/);
 assert.match(rows.find(x=>x.episodeDay==='2026-12-22').content,/事项30至事项59/);
 assert.equal(calls.length,3);
 assert.equal(await page.evaluate(()=>localStorage.chat_history_a),original);
 await page.goto(home+'/worldbook/memory/memory.html');assert.equal(await page.locator('#memList .mem-block').count(),2);
 assert.equal(await page.locator('#memList .m-mood').count(),0);
 assert.equal(await page.locator('#memList .mao-record-trigger').first().innerText(),'记忆管理');
 await page.locator('#memList .mao-record-trigger').first().click();assert.ok(await page.locator('#maoRecordMenu').evaluate(x=>x.open));
 console.log('PASS actual worldbook and desktop memory entrypoints share physical cursor and daily narrative storage',apple?'WebKit':'Chromium');
}finally{await browser.close();await server.close()}
