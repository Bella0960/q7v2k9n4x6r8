import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';
const server=await createServer({server:{host:'127.0.0.1',port:4486,strictPort:true},logLevel:'silent'});
await server.listen();
const browser=await chromium.launch();
try {
 const page=await browser.newPage({viewport:{width:390,height:844}});
 page.setDefaultTimeout(4200);
 const calls=[],errors=[];
 page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
 page.on('dialog',d=>d.accept());
 await page.route('**/*',route=>{
   const u=new URL(route.request().url());
   if(u.pathname==='/v1/chat/completions'){
     calls.push(route.request().postDataJSON().messages);
     return route.fulfill({json:{choices:[{message:{content:JSON.stringify([{category:'detail',importance:4,content:'response-'+calls.length}])}}]}});
   }
   return u.hostname==='127.0.0.1'?route.continue():route.abort();
 });
 const home='http://127.0.0.1:4486';
 await page.goto(home+'/diary/diary-v19-hidden-functions-v4.html');
 await page.evaluate(()=>{
   const put=(key,v)=>localStorage.setItem(key,JSON.stringify(v));
   put('ai_custom_characters',[{id:'a',name:'One',setting:'persona-A'},{id:'b',name:'Two'},{id:'c',accountId:'other',name:'Hidden'}]);
   put('chat_worldbooks_a',['w']);
   put('phone_worldbooks',[{id:'w',content:'book-A'},{id:'other',content:'private-book'}]);
   put('chat_history_a',[{id:'x',role:'user',text:'message-A'}]);
   put('chat_history_b',[{id:'y',role:'user',text:'message-B'}]);
   localStorage.phone_current_contact='a';
   put('api_settings',{apiKey:'test-only',baseUrl:location.origin+'/v1',model:'test'});
   put('maomao_diary_entries_v1',[{id:'entry',date:'2026-12-17',content:'hello'},{id:'foreign',accountId:'other',date:'2026-12-18',content:'hidden'}]);
 });
 const click=s=>page.click(s),wait=s=>page.waitForSelector(s);
 await page.evaluate(()=>{
   localStorage.chat_memories_a=JSON.stringify(['one','two','three','fixed'].map((content,i)=>({content,id:i,status:i===3?'fixed':'confirmed',category:'detail'})));
   localStorage.chat_memories_b=JSON.stringify([{id:'b',content:'secret-b'}]);
 });
 await page.goto(home+'/memory-space/memory-original-plus-v5.html');
 const list=()=>page.evaluate(()=>PhoneStorage.getMemories('a'));
 const manage=async()=>{await click('.mao-index-trigger');await click('#manage>summary')};
 await manage();
 assert.doesNotMatch(await page.innerText('#library'),/secret-b/);
 await click('#addMemory');await page.fill('#modal textarea','manual');await page.selectOption('#modal select','纪念日');await click('#confirm');
 assert.equal((await list()).at(-1).category,'anniversary');
 await page.locator('[data-act=edit]').last().click();await page.fill('#modal textarea','changed');await click('#confirm');
 await page.reload();await manage();assert.match(await page.innerText('#library'),/changed/);
 await page.locator('[data-act=delete]').last().click();await click('#cancel');assert.equal((await list()).length,5);
 await page.locator('[data-act=delete]').last().click();await click('#confirm');assert.equal((await list()).length,4);
 await click('[data-role=b]');assert.match(await page.innerText('#library'),/secret-b/);
 await click('[data-role=a]');await click('.mao-index-trigger');await click('#phoneTheme>.top-nav .nav-text:last-child');
 const section=async id=>page.locator('#'+id).evaluate(e=>e.closest('details').open=true);
 await section('batchBtn');await click('#batchBtn');await click('#confirm');
 await page.waitForFunction(()=>localStorage.chat_summary_processed_a==='1');
 assert.ok(JSON.stringify(calls).includes('message-A'));assert.doesNotMatch(JSON.stringify(calls),/message-B/);
 await section('merge');await click('#merge');await click('#confirm');
 await page.waitForFunction(()=>PhoneStorage.getMemories('a').some(e=>e.source==='ai-merge'));
 assert.equal((await list()).length,2);assert.equal((await list())[0].content,'fixed');
 assert.equal((await list())[1].mergedFrom.length,4);
 console.log('PASS scoped memory CRUD, category, reload, summary, merge and fixed protection');
 assert.deepEqual(errors,[]);
} finally {await browser.close();await server.close()}
