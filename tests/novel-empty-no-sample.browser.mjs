import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']})),server=await startPwaBuiltServer();
const samples=/雾雨山庄|夏日终曲|耳骨钉_Rodeo|rodeo_archive|SAPPORO|iPhone 15 Pro|124,300|UNLOCKED 202/;
try{
 for(const seed of [false,true]){
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block'});
 await ctx.route('**/*',r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
 await ctx.addInitScript(seed=>{if(!seed||sessionStorage.getItem('novel-sample-fixture'))return;sessionStorage.setItem('novel-sample-fixture','1');localStorage.maomao_novel_author_v1=JSON.stringify({activeId:'w1',works:[{id:'w1',title:'用户作品',description:'用户简介',status:'连载中',follows:7,chapters:[{id:'c1',title:'一',body:'真实正文',updated:1000},{id:'c2',title:'二',body:'第二章',updated:2000}],notes:[{id:'n1',type:'reader',reader:'真实读者',text:'真实评论'}]}]});localStorage.maomao_novel_author_profile_v1=JSON.stringify({name:'用户原名',genre:'真实属性',bio:'真实简介'});},seed);
 const p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));await p.goto(server.origin+'/novel/workshop.html');
 await p.waitForFunction(()=>window.MaoWorkshop&&window.NovelWorkshopBridge,null,{polling:100});
 assert.equal(await p.locator('#bookList .book-item').count(),seed?1:0);
 for(const tab of ['studio','readers','author']){
  await p.locator('.global-nav [data-target="'+tab+'"]').tap();
  await p.waitForFunction(tab=>document.querySelector('.page-view.active')?.dataset.page===tab,tab,{polling:100});
  await p.waitForTimeout(180);
  const text=await p.locator('.page-view.active').innerText();assert.doesNotMatch(text,samples);
  if(tab==='studio')assert.equal(await p.locator('.page-studio .doc-title').textContent(),seed?'用户作品':'尚未选择作品');
  if(tab==='readers'){
   assert.equal(await p.locator('.archive-title').textContent(),seed?'用户作品':'尚未选择作品');
   assert.equal(await p.locator('.page-readers .comment-item:visible').count(),seed?1:0);
  }
  if(tab==='author'){
   assert.equal(await p.locator('.profile-name').textContent(),seed?'用户原名':'');
   assert.equal(await p.locator('#total-words').textContent(),seed?'7':'0');
   assert.equal(await p.locator('#days-writing').textContent(),'—');
  }
 }
 const actual=await p.evaluate(()=>MaoWorkshop.read());assert.equal(actual.books.length,seed?1:0);if(seed){assert.equal(actual.books[0].chapters.length,2);assert.equal(actual.comments[0].text,'真实评论');assert.equal(actual.author.name,'用户原名');}assert.deepEqual(errors,[]);await ctx.close();
 }
 console.log('PASS empty library, studio, readers, author no mock data; real two-chapter work/comment/profile retained',apple?'WebKit':'Chromium');
}finally{await browser.close();await server.close();}
