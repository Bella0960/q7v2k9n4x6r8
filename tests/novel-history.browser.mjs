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
 const key='maomao_novel_author_v1',backup='mao_novel_workshop_history_v1';
 const chapter={id:'c1',body:'旧正文',versions:[{body:'初稿',at:1}]};
 const raw=JSON.stringify({activeId:'b',works:[{id:'b',title:'旧作品',chapters:[chapter]}]});
 await p.addInitScript(({key,backup,raw})=>{
  if(sessionStorage.seed)return;
  sessionStorage.seed='yes';
  localStorage.setItem(key,raw);
  const set=Storage.prototype.setItem;
  Storage.prototype.setItem=function(k,v){
   if(k===backup && !window.allowHistory){window.refused=true;return}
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
 await edit('修订一');
 await p.waitForFunction(()=>window.refused);
 const status=p.locator('.page-studio .header-status .clickable-text').first();
 console.log(await status.innerText());
 assert.match(await status.innerText(),/历史未保存/);
 assert.equal(JSON.parse(await read(key)).works[0].chapters[0].body,'修订一');
 assert.equal(await read(backup),null);
 await p.evaluate(()=>window.allowHistory=true);
 const area=p.locator('.page-studio.active #scrollArea');
 await area.evaluate(el=>{el.textContent='修订二';el.dispatchEvent(new InputEvent('input',{bubbles:true}))});
 await p.waitForFunction(k=>JSON.parse(localStorage.getItem(k))?.b?.length===1,backup);
 assert.match(await status.innerText(),/AUTO-SAVED/);
 await p.evaluate(k=>localStorage.setItem(k,'{broken'),backup);
 await area.evaluate(el=>{el.textContent='修订三';el.dispatchEvent(new InputEvent('input',{bubbles:true}))});
 await p.waitForFunction(()=>document.querySelector('.page-studio .header-status .clickable-text').textContent.includes('历史未保存'));
 assert.equal(await read(backup),'{broken');
 assert.equal(JSON.parse(await read(key)).works[0].chapters[0].body,'修订三');
}finally{await browser.close();await server.close()}
