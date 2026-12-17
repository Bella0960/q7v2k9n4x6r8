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
     return route.fulfill({json:{choices:[{message:{content:'response-'+calls.length}}]}});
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
 await page.reload();
 await click('#p-diary .write-entry span:last-child');await click('#d-person');
 await page.selectOption('#d-role','b');
 await page.selectOption('#d-p-kind','备忘');
 await click('#d-generate');await wait('#p-diaryRead.active');
 const entry=await page.evaluate(()=>JSON.parse(localStorage.maomao_diary_entries_v1).find(d=>d.charWritten));
 assert.equal(entry.author,'b');assert.equal(entry.noteType,'备忘');
 assert.match(JSON.stringify(calls[0]),/message-B/);
 assert.doesNotMatch(JSON.stringify(calls[0]),/message-A|book-A/);
 await page.reload();await page.locator('#p-diary .quote').dispatchEvent('contextmenu');
 await page.waitForURL('**/tutorial-v19-guide-v4.html?topic=diary');
 await wait('.acc-item.active [data-topic=diary]');
 await page.goto(home+'/memory-space/memory-original-plus-v5.html');
 await click('.mao-record-trigger');
 await click('#maoRecordOps button');
 assert.equal(await page.evaluate(()=>PhoneStorage.getMemories('a')[0].content),'message-A');
 await click('#phoneTheme>.top-nav .nav-text:last-child');
 await page.locator('#interval').evaluate(el=>el.closest('details').open=true);
 await page.fill('#interval','32');await page.locator('#interval').blur();
 assert.equal(await page.evaluate(()=>localStorage.chat_summary_interval_a),'32');
 await click('#maoStudioBack');
 await page.locator('#phoneTheme>.top-nav .nav-title').dispatchEvent('contextmenu');
 await page.waitForURL('**/tutorial-v19-guide-v4.html?topic=memory');
 await wait('.acc-item.active [data-topic=memory]');
 console.log('PASS manual role memo, KEEP, summary preferences, touch context routes');
 assert.deepEqual(errors,[]);
} finally {await browser.close();await server.close()}
