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
 await page.evaluate(()=>localStorage.removeItem('api_settings'));
 await page.reload();await click('[data-home-read="entry"]');await click('#d-note-entry');await click('#d-role-comment');
 await click('#d-generate');
 await page.waitForFunction(()=>document.querySelector('.toast')?.textContent.includes('API'));
 assert.equal(calls.length,0);
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.maomao_diary_entries_v1)[0].charComments),undefined);
 const result=await page.evaluate(async()=>{
   const api=MaoDiaryV19Bridge;
   const bad=[{id:'1',date:'2026-12-18',content:'valid'},{id:'2',date:'2026-02-30',content:'broken'}];
   const read=entries=>api.restore(new Blob([JSON.stringify({entries})]),api.entries);
   const failed=await Promise.allSettled([read(bad),read([{...bad[0],photo:'data:image/png;base64,AAAA'}]),
     read([{...bad[0],accountId:'other'}])]);
   const v=await read([{day:'2025-01-01',id:'v',body:'v19',photos:[]}]);
   const original=localStorage.maomao_diary_entries_v1;
   localStorage.maomao_diary_entries_v1=original+' ';
   const stale=await Promise.allSettled([api.save(v)]);
   return [failed.every(x=>x.status==='rejected'),v[0].content,stale[0].status,localStorage.maomao_diary_entries_v1===original+' '];
 });
 assert.deepEqual(result,[true,'v19','rejected',true]);
 console.log('PASS missing API, invalid date, corrupt image, foreign import, V19 body, stale save');
 await page.addInitScript(()=>window.__MAO_ACCOUNT_SCOPE__='other');
 await page.reload();await wait('[data-home-read="foreign"]');
 assert.equal(await page.locator('[data-home-read="entry"]').count(),0);
 await page.goto(home+'/memory-space/memory-original-plus-v5.html');
 assert.equal(await page.locator('.strip-item').count(),1);
 assert.equal(await page.locator('.strip-item').getAttribute('data-role'),'c');
 await click('.mao-index-trigger');await click('#manage>summary');await click('#addMemory');
 await page.fill('#modal textarea','stale');
 await page.evaluate(()=>window.__MAO_ACCOUNT_SCOPE__='different');
 await click('#confirm');await page.waitForTimeout(400);
 assert.equal(await page.evaluate(()=>localStorage.getItem('chat_memories_c')),null);
 console.log('PASS account isolation and stale account edits');
 assert.deepEqual(errors,[]);
} finally {await browser.close();await server.close()}
