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
 const home=server.origin+'/chat/v21/home.html';
 for(const mode of ['marker','both','corrupt']){
 await p.addInitScript(mode=>{
   if(location.hash!=='#'+mode)return;
   localStorage.removeItem('v19.r31.memo.diaryMigrated');
   const set=Storage.prototype.setItem;
   if(localStorage.getItem('memo_seed')!==mode){
     localStorage.removeItem('maomao_diary_entries_v1');
     localStorage.setItem('v19.r31.memo',JSON.stringify([{text:'待办甲',done:false},{text:'待办甲',done:true}]));
     if(mode==='corrupt')localStorage.setItem('v19.r31.memo','{bad');
     localStorage.setItem('memo_seed',mode);
   }
   Storage.prototype.setItem=function(k,v){
     if(k.endsWith('v19.r31.memo.diaryMigrated')||(mode==='both'&&k.endsWith('v19.r31.memo')))throw new DOMException('full','QuotaExceededError');
     return set.call(this,k,v);
   };
 },mode);
 await p.goto('about:blank');
 await p.goto(home+'#'+mode);
 let original;
 for(let i=0;i<3;i++){
   await p.locator('#memoList').waitFor({state:'attached'});
   await p.mouse.move(3,310);await p.mouse.down();await p.mouse.move(210,310,{steps:6});await p.mouse.up();
   await p.locator('#drawer .memo-add').waitFor();
   const saved=await p.evaluate(()=>({diary:JSON.parse(localStorage.maomao_diary_entries_v1||'[]'),drawer:localStorage.getItem('v19.r31.memo')}));
   if(mode==='corrupt'){
     assert.equal(saved.drawer,'{bad');
     assert.equal(saved.diary.length,0);
   }else{
     assert.equal(saved.diary.length,2);
     assert.deepEqual(saved.diary.map(x=>x.chatDrawerDone),[false,true]);
     if(i===0)original=saved.diary;
     else assert.deepEqual(saved.diary,original);
   }
   if(i<2)await p.reload();
 }
 console.log('PASS',apple?'WebKit':'Chromium',mode);
 }
}finally{await browser.close();await server.close()}
