import {chromium,webkit,devices} from 'playwright';
import assert from 'node:assert/strict';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const server=await startPwaBuiltServer({navigationAccountFixture:false});
const apple=process.env.ENGINE==='webkit';
const browser=await (apple?webkit:chromium).launch();
try{
 const c=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
 await c.route('**/*',r=>new URL(r.request().url()).origin===server.origin?r.continue():r.abort());
 await c.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-TEST0000000001',role:'user',status:'active'}}}));
 const p=await c.newPage();
 p.setDefaultTimeout(6500);
 const key='maomao_novel_author_v1',backup=key+'_before_workshop_v1';
 const chapter={id:'c1',body:'旧正文',versions:[{body:'初稿',at:1}]};
 const raw=JSON.stringify({activeId:'b',works:[{id:'b',title:'旧作品',chapters:[chapter]}]});
 await p.addInitScript(({key,backup,raw})=>{
  if(sessionStorage.seed)return;
  sessionStorage.seed='yes';
  localStorage.setItem(key,raw);
  const set=Storage.prototype.setItem;
  Storage.prototype.setItem=function(k,v){
   if(k===backup){window.refused=true;return}
   return set.call(this,k,v);
  };
 },{key,backup,raw});
 let warned=false;
 p.on('dialog',async d=>{warned=true;await d.dismiss()});
 await p.goto(server.origin+'/novel/workshop.html');
 const read=k=>p.evaluate(k=>localStorage.getItem(k),k);
 async function edit(value){
  await p.locator('.page-library .book-item').first().tap();
  const area=p.locator('.page-studio.active #scrollArea');
  await area.waitFor();
  await area.evaluate((el,v)=>{
   el.replaceChildren();
   if(v)el.textContent=v;
   el.dispatchEvent(new InputEvent('input',{bubbles:true}));
  },value);
 }
 await p.locator('.page-library .book-item').first().tap();
 await p.waitForFunction(()=>window.refused);
 assert.equal(await read(key),raw);
 assert.ok(warned);
 await p.reload();
 await edit('');
 await p.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).works[0].chapters[0].body==='',key);
 assert.equal(await read(backup),raw);
 await p.reload();
 const saved=JSON.parse(await read(key)).works[0].chapters[0];
 assert.deepEqual(saved.versions,chapter.versions);
 assert.equal(saved.body,'');
}finally{await browser.close();await server.close()}
