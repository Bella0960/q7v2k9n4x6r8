import assert from 'node:assert/strict';
import {createServer} from 'vite';
const {chromium,webkit}=await import(process.env.PLAYWRIGHT_PACKAGE||'playwright');
const apple=process.env.ENGINE==='webkit',port=Number(process.env.MEMORY_BUSINESS_PORT)||4670;
const server=await createServer({server:{host:'127.0.0.1',port,strictPort:true},logLevel:'silent'});
await server.listen();
const browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined}));
try{
 const page=await browser.newPage({viewport:{width:390,height:844}});
 const home='http://127.0.0.1:'+port,requests=[];
 await page.route('**/*',r=>{
  const u=new URL(r.request().url());
  if(u.pathname==='/v1/chat/completions'){
   const payload=r.request().postDataJSON().messages,source=payload.at(-1).content;
   assert.ok(source.length<=11000,'serialized bound');assert.ok(payload.reduce((a,b)=>a+b.content.length,0)<24000);
   const rows=JSON.parse(source);requests.push(rows);
   const first=rows[0],last=rows.at(-1),id=last.text.match(/事件\d+/)?.[0]||'尾段';
   const content='今天双方讨论了'+id+'，保留了彼此的约定，并明确具体后续时间仍待核实。';
   const quote=last.text.includes('末尾重要约定')?'末尾重要约定':id;
   return r.fulfill({json:{choices:[{message:{content:JSON.stringify([{content,category:'detail',importance:5,evidence:[{n:last.n,quote}]}])}}]}});
  }
  return u.hostname==='127.0.0.1'?r.continue():r.abort();
 });
 await page.goto(home+'/diary/diary-v19-hidden-functions-v4.html');
 const original=await page.evaluate(()=>{
  const put=(k,v)=>localStorage.setItem(k,JSON.stringify(v)),rows=[];
  for(let i=0;i<35;i++)rows.push({mid:'long-'+i,role:i%2?'assistant':'user',type:'text',text:'事件'+String(i).padStart(2,'0')+('长文内容'.repeat(235)),time:new Date(2026,11,22,12).getTime()});
  rows.at(-1).text='事件34'+('中间长段'.repeat(1500))+'末尾重要约定';
  put('ai_custom_characters',[{id:'a',name:'测试'}]);put('chat_history_a',rows);
  // An ambiguous failed automatic window is NOT successful coverage; every
  // original message must still be eligible for a later explicit batch.
  put('chat_turn_memory_done_v1_a',[{turn:'failed',day:'2026-12-22',window:['long-0','long-1'],windowDay:'2026-12-22'}]);
  put('api_settings',{apiKey:'test-only',baseUrl:location.origin+'/v1',model:'test'});return localStorage.chat_history_a;
 });
 await page.goto(home+'/memory-space/memory-original-plus-v5.html?id=a');
 await page.locator('#phoneTheme>.top-nav .nav-text:last-child').click();await page.locator('#batchBtn').evaluate(e=>e.closest('details').open=true);
 let prior=0;
 while(prior<35){
  const seen=requests.length;
  await page.locator('#batchBtn').click();await page.locator('#confirm').click();
  await page.waitForFunction(n=>Number(localStorage.chat_summary_processed_a)>n,prior);
  const to=await page.evaluate(()=>Number(localStorage.chat_summary_processed_a));
  assert.equal(to-prior,requests.at(-1).length);assert.equal(requests.length,seen+1);prior=to;
 }
 assert.ok(requests.length>=4);const read=requests.flat();
 assert.equal(read.length,35);
 assert.deepEqual(read.map(x=>x.text.match(/事件\d+/)?.[0]),Array.from({length:35},(_,i)=>'事件'+String(i).padStart(2,'0')));
 assert.ok(read.at(-1).partial);assert.match(read.at(-1).text,/末尾重要约定/);
 assert.equal(await page.evaluate(()=>localStorage.chat_history_a),original);
 const rows=await page.evaluate(()=>PhoneStorage.getMemories('a'));assert.equal(rows.length,1);assert.match(rows[0].content,/事件34/);
 const previous=requests.length;
 // Alternate recent summary must send a bounded newest suffix instead of
 // retrying a 30×900 invalid request forever.
 await page.goto(home+'/worldbook/memory/memory.html');await page.locator('#phoneTheme>.top-nav .nav-text:last-child').click();
 await page.locator('#summary').evaluate(e=>e.open=true);await page.locator('#recentBtn').click();await page.locator('#confirm').click();
 await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('已整理'));
 assert.equal(requests.length,previous+1);assert.match(requests.at(-1).at(-1).text,/末尾重要约定/);
 assert.equal(await page.evaluate(()=>+localStorage.chat_summary_processed_a),35);
 console.log('PASS real 35×900+ CJK messages split into bounded exact requests, no skipped cursor, failed auto manually recovered, marked long-message tail and alternate recent',apple?'WebKit':'Chromium');
}finally{await browser.close();await server.close()}
