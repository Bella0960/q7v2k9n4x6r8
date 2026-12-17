import {chromium} from 'playwright';
import {preview} from 'vite';
import assert from 'node:assert/strict';
const server=await preview({preview:{host:'127.0.0.1',port:4471,strictPort:true}});
const browser=await chromium.launch();
try {
 const p=await browser.newPage({viewport:{width:360,height:740},serviceWorkers:'block'});
 p.setDefaultTimeout(4500);
 p.on('pageerror',e=>console.error(e.message));
 const guide='http://127.0.0.1:4471/tutorial/tutorial-v19-guide-v4.html';
 for(const [topic,word,url] of [['diary','角色留言','diary-v19-hidden-functions-v4'],['memory','NEXT BATCH','memory-original-plus-v5']]){
   await p.goto(guide);
   await p.click('#searchBtn');await p.fill('#query',word);
   await p.click('.search-result');
   const link='.page-view.active .acc-item.active a[data-topic="'+topic+'"]';
   await p.click(link);
   assert.ok(p.url().includes(url));
   await p.waitForSelector(topic==='diary'?'#diary-layer':'.mao-index-trigger',{state:'attached'});
   await p.keyboard.press('F1');
   await p.waitForURL(guide+'?topic='+topic);
   await p.waitForSelector(link);
   await p.click('#backBtn');await p.waitForSelector('#view-index.active');
   console.log('PASS search, route, help, return',topic);
 }
}finally{await browser.close();server.httpServer.close()}
