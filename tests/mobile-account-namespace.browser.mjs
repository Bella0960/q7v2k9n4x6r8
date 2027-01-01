import {chromium} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const server=await startPwaBuiltServer(),browser=await chromium.launch();
try {
 const page=await browser.newPage({viewport:{width:375,height:812},serviceWorkers:'block'});
 page.setDefaultTimeout(4000);
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 const scope=readFileSync('shared/js/mao-account-scope.js','utf8');
 let id;
 await page.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.origin!==server.origin)return route.abort();
   if(u.pathname==='/api/accounts/me')return route.fulfill({json:{ok:true,account:{id,role:'user',status:'active'}}});
   if(route.request().resourceType()!=='document')return route.continue();
   if(!u.pathname.endsWith('.html'))return route.continue();
   const body=readFileSync('dist'+u.pathname,'utf8').replace(/<head[^>]*>/i,m=>m+'<meta name="mao-account-id" content="'+id+'"><meta name="mao-account-role" content="user"><script>'+scope+'</script>');
   await route.fulfill({contentType:'text/html; charset=utf-8',body});
 });
 const visit=async path=>{
   await page.goto(server.origin+'/'+path);console.log(path,page.url().split('/').at(-1));
   assert.equal(await page.evaluate(()=>window.__MAO_ACCOUNT_SCOPE__?.accountId),id);
 };
 for(const letter of ['A','B','A']){
   id='MAO-'+letter.repeat(12);
   await visit('index.html');
   await page.evaluate(label=>{
     if(localStorage.ai_custom_characters)return;
     localStorage.ai_custom_characters=JSON.stringify([{id:'same',name:label}]);
     localStorage.chat_history_same=JSON.stringify([{id:'same',text:label}]);
     localStorage.chat_memories_same=JSON.stringify([{id:'same',content:label}]);
     localStorage.maomao_diary_entries_v1=JSON.stringify([{id:'same',author:'me',date:'2026-12-18',content:label}]);
     localStorage.maomao_novel_author_v1=JSON.stringify({works:[{id:'same',title:label,chapters:[{id:'same',title:'first',body:label}]}]});
   },letter);
   await visit('diary/diary-v19-hidden-functions-v4.html');
   await page.waitForSelector('[data-home-read=same]');
   assert.equal(await page.evaluate(()=>MaoDiaryV19Bridge.entries[0].body),letter);
   const old=await page.evaluate(async label=>{
     const d=MaoDiaryV19Bridge.entries[0];
     if(!d.photos.length)await MaoDiaryV19Bridge.save([{...d,photos:[document.createElement('canvas').toDataURL()+'#'+label]}]);
     return d.photos[0]?.split('#').at(-1);
   },letter);
   if(old)assert.equal(old,letter);
   await visit('memory-space/memory-original-plus-v5.html');
   assert.equal(await page.textContent('#library .record p'),letter);
   assert.equal(await page.textContent('#memList .m-text'),letter);
   await visit('novel/workshop.html');
   assert.equal(await page.textContent('#bookList .book-title'),letter);
   console.log('PASS account namespace',letter,'legacy entry, memory, history, work');
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close();await server.close()}