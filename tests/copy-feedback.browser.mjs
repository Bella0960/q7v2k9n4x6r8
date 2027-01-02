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
 const home=server.origin+'/forum/forum.html';
 await p.goto(home);
 await p.evaluate(()=>{
   localStorage.forum_posts=JSON.stringify([{id:'featured',featured:true,name:'测试',title:'置顶',body:'置顶内容',comments:[]},{id:'mine',owner:'me',author:'我',title:'我的帖子',body:'自己的帖子',time:Date.now()-1000,comments:[]}]);
 });
 await p.reload();
 await p.evaluate(()=>{
   Object.defineProperty(navigator,'share',{value:undefined});
   document.execCommand=()=>false;
 });
 for(const result of [false,true,'throw']){
   await p.evaluate(result=>{document.execCommand=()=>{if(result==='throw')throw Error('denied');return result;};},result);
   await p.locator('[data-share=mine]').tap();
   assert.equal(await p.locator('#toast').innerText(),result===true?'帖子内容已复制':'复制失败');
 }
 await p.evaluate(()=>{
   localStorage.ai_custom_characters=JSON.stringify([{id:'peer',name:'测试角色'}]);
   localStorage.chat_history_peer=JSON.stringify([{role:'assistant',mid:'copy1',type:'text',text:'复制测试',time:Date.now()}]);
 });
 await p.goto(server.origin+'/chat/v21/r21.html?chat=peer&type=role');
 await p.locator('#chatStream .msg-body').filter({hasText:'复制测试'}).first().waitFor();
 await p.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:undefined})&&true);
 for(const result of [false,true,'throw']){
   await p.evaluate(result=>{
     document.execCommand=()=>{if(result==='throw')throw Error('denied');return result;};
     const s=window.__MAO_V21_R21_STATE__;
     window.messageMenu(s.messages[s.contact].findIndex(m=>m.mid==='copy1'));
   },result);
   await p.locator('#r12Menu .add-option').filter({hasText:'复制'}).tap();
   assert.equal(await p.locator('.toast').innerText(),result===true?'已复制':'复制失败');
   assert.equal(await p.locator('body > textarea').count(),0);
 }
 console.log('PASS',apple?'WebKit':'Chromium','chat and forum copy feedback');
}finally{await browser.close();await server.close()}
