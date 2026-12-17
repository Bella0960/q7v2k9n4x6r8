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
 const rows=()=>page.evaluate(()=>JSON.parse(localStorage.maomao_diary_entries_v1));
 const open=async()=>{await page.reload();await click('[data-home-read="entry"]');await click('#d-note-entry');await click('#d-role-comment')};
 await open();
 assert.equal(await page.locator('#d-role option').count(),2);
 await click('#d-generate'); await wait('#edit-0');
 const sent=JSON.stringify(calls[0]);
 for(const s of ['persona-A','book-A','message-A','hello']) assert.ok(sent.includes(s),s);
 assert.doesNotMatch(sent,/private-book|message-B/);
 await click('#edit-0');await page.fill('#d-reply','edited');await click('#d-apply');await wait('#edit-0');
 await page.selectOption('#d-role','b');assert.equal(await page.locator('#edit-0').count(),0);
 await open();await wait("#edit-0");assert.match(await page.innerText('#diary-panel'),/edited/);
 await click('#remove-0');await page.waitForSelector('#edit-0',{state:'detached'});
 await click('#d-peek');await page.waitForFunction(()=>JSON.parse(localStorage.maomao_diary_entries_v1).some(x=>x.peekRole==='a'));
 await page.evaluate(()=>localStorage.char_peek_enabled='1');await page.reload();
 await page.waitForFunction(()=>JSON.parse(localStorage.maomao_diary_entries_v1).some(e=>e.charWritten));
 const data=await rows();
 assert.equal(data.find(e=>e.id==='entry').charComments.length,1);
 assert.equal(data.find(e=>e.id==='foreign').content,'hidden');
 await page.reload();await page.waitForTimeout(2200);assert.equal(calls.length,3);
 console.log('PASS role context, CRUD, peek, cooldown, isolation');
 await click('#p-diary .quote .sub');await click('#d-tools');
 const file=await page.evaluate(()=>JSON.stringify({app:'MAOMAO Journal',version:2,entries:[
   {id:'entry',date:'2025-03-03',content:'collision'},
   {id:'photo',date:'2025-03-03',content:'restore',photo:document.createElement('canvas').toDataURL()}]}));
 const importFile=async()=>{
   await page.setInputFiles('#d-import-file',{name:'file.json',mimeType:'application/json',buffer:Buffer.from(file)});
   await click('#d-confirm-import');
 };
 await page.evaluate(()=>{
   const original=Storage.prototype.setItem;
   Storage.prototype.setItem=function(k,v){if(k==='maomao_diary_entries_v1')throw Error('quota');return original.call(this,k,v)};
 });
 await importFile();
 await page.waitForSelector('#diary-layer.open',{state:'detached'});
 assert.deepEqual(await rows(),data);
 await page.reload();await click('#p-diary .quote .sub');await click('#d-tools');await importFile();
 await page.waitForFunction(()=>JSON.parse(localStorage.maomao_diary_entries_v1).some(e=>e.id==='photo'));
 await page.reload();await wait('[data-home-read]');
 const photos=await page.evaluate(()=>MaoDiaryV19Bridge.entries.find(e=>e.id==='photo').photos.length);
 assert.equal(photos,1);
 await click('#p-diary .quote .sub');await click('#d-tools');
 const download=page.waitForEvent('download');await click('#d-export');
 const backup=JSON.parse(await (await import('node:fs/promises')).readFile(await (await download).path(),'utf8'));
 assert.equal(backup.entries.find(e=>e.id==='photo').photos.length,1);
 assert.equal(backup.entries.find(e=>e.id==='entry').content,'hello');
 assert.ok(!backup.entries.some(e=>e.id==='foreign'));
 console.log('PASS legacy photo import, rollback, duplicate, download');
 assert.deepEqual(errors,[]);
} finally {await browser.close();await server.close()}
