import {chromium,webkit,devices} from 'playwright';
import assert from 'node:assert/strict';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const server=await startPwaBuiltServer({navigationAccountFixture:true});
const apple=process.env.ENGINE==='webkit';
const browser=await (apple?webkit:chromium).launch();
try{
 const c=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
 await c.route('**/*',r=>new URL(r.request().url()).origin===server.origin?r.continue():r.abort());
 await c.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-TEST0000000001',role:'user',status:'active'}}}));
 const p=await c.newPage();
 p.setDefaultTimeout(6500);
 const home=server.origin+'/forum/forum.html';
 await p.goto(home);
 await p.evaluate(()=>{
   localStorage.forum_posts=JSON.stringify([{id:'mine',owner:'me',author:'我',title:'我的帖子',body:'自己的帖子',time:Date.now()-1000,comments:[]}]);
 });
 await p.reload();
 const unread=()=>p.locator('#noticeDot').isVisible();
 assert.equal(await unread(),false);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.evaluate(()=>{
   PhoneStorage.getApiConfig=()=>({apiKey:'fixture'});
   PhoneAPI.completeJSON=async()=>({ok:true,data:{posts:[],activity:[{postId:'mine',comments:[{text:'测试评论'}]}]}});
   window.ForumWorldEvents=undefined;
 });
 for(let i=0;i<2;i++){
   const scroller=p.locator('#scrollArea');
   await scroller.evaluate(el=>{
     el.scrollTop=0;
     for(const [type,y] of [['touchstart',100],['touchmove',250],['touchend',250]]){
       const ev=new Event(type,{bubbles:true});
       Object.defineProperty(ev,'touches',{value:[{clientY:y}]});
       el.dispatchEvent(ev);
     }
   });
   await p.waitForFunction(()=>document.querySelector('#pullRefresh').classList.contains('done'));
 }
 await p.reload();
 assert.equal(await unread(),true);
 await p.locator('[data-page=notice]').tap();
 await p.locator('#notifList .notif').first().waitFor();
 assert.equal(await p.locator('#notifList .notif').count(),1);
 assert.match(await p.locator('#notifList').innerText(),/测试评论/);
 await p.goto(home);
 assert.equal(await unread(),false);
 await p.goto(server.origin+'/forum/forum-detail.html?id=mine');
 await p.evaluate(()=>{
   PhoneStorage.getApiConfig=()=>({apiKey:'fixture'});
   PhoneAPI.completeJSON=async()=>({ok:true,data:{replies:[{text:'网友回复内容'}]}});
 });
 await p.locator('#commentInput').fill('我来留言');
 await p.locator('.send-btn').tap();
 await p.waitForFunction(()=>JSON.parse(localStorage.forum_notifications).length===2);
 await p.goto(home);
 assert.equal(await unread(),true);
 await p.locator('[data-page=notice]').tap();
 await p.locator('#notifList .notif').first().waitFor();
 assert.match(await p.locator('#notifList').innerText(),/网友回复内容/);
 p.on('dialog',d=>d.accept());
 await p.locator('#btnClearNotifs').tap();
 assert.equal(await p.locator('#notifList .notif').count(),0);
 await p.reload();
 assert.equal(await p.locator('#notifList .notif').count(),0);
 await p.goto(home);
 assert.equal(await unread(),false);
 assert.deepEqual(errors,[]);
 console.log('PASS',apple?'WebKit':'Chromium','forum inbox');

}finally{await browser.close();await server.close()}
