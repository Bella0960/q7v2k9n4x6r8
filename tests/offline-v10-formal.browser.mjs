import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const ENG=process.env.ENGINE||'chromium',apple=ENG==='webkit';
const browser=await (apple?webkit:chromium).launch(apple?{}:{executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
const server=await startPwaBuiltServer();
const ROLE='offline-v10-role',OTHER='offline-v10-other';
const name='赴约角色',text='他将热奶茶放在桌边。\n\n"你想去看电影吗？"\n\n窗外的雪渐密，他等着你答复。\n\n「不急，先喝口热的。」';
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
 await ctx.route(/^https?:\/\//,r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
 await ctx.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}}));
 await ctx.addInitScript(({ROLE,OTHER,name,text})=>{
  if(localStorage.getItem('__v10_signed_fixture'))return;
  localStorage.setItem('__v10_signed_fixture','1');
  localStorage.setItem('ai_custom_characters',JSON.stringify([{id:ROLE,name,persona:'正式角色测试'},{id:OTHER,name:'另一人'}]));
  localStorage.setItem('chat_history_'+ROLE,JSON.stringify([{mid:'test-v10',role:'assistant',mode:'date',text,time:1700000000000}]));
  localStorage.setItem('chat_history_'+OTHER,JSON.stringify([{mid:'other-v10',role:'assistant',mode:'date',text:'不应串到赴约',time:1700000000000}]));
 },{ROLE,OTHER,name,text});
 const page=await ctx.newPage();page.setDefaultTimeout(14000);
 await page.goto(server.origin+'/chat/v21/r21.html?type=role&chat='+ROLE+'&name='+encodeURIComponent(name));
 await page.waitForFunction(()=>typeof window.openRoleDate==='function');
 // The role-header action opens the normal mode selector.
 const title=page.locator('#p-chat .chat-head').getByText(name,{exact:true}).first();
 await title.tap();
 await page.locator('#chatModeSheet [data-chat-mode=offline]').tap();
 await page.waitForURL('**/chat/date/date.html?id='+ROLE+'&from=chat');
 await page.locator('#story .v10-dialogue .text').first().waitFor();
 assert.deepEqual(await page.locator('#story .v10-dialogue > .text').allTextContents(),['“你想去看电影吗？”','“不急，先喝口热的。”']);
 assert.deepEqual(await page.locator('#story .v10-narration > .narration').allTextContents(),['他将热奶茶放在桌边。','窗外的雪渐密，他等着你答复。']);
 assert.match(await page.locator('#story .v10-dialogue > .text').first().evaluate(e=>getComputedStyle(e).fontFamily),/Songti|SimSun/);
 assert.equal(await page.locator('#story .v10-narration > .narration').first().evaluate(e=>getComputedStyle(e).fontStyle),'italic');
 assert.equal(await page.locator('#story').getByText('不应串到赴约').count(),0);
 assert.deepEqual(await page.locator('#dateForm .v10-actions > button').allTextContents().then(x=>x.map(s=>s.trim())),['GEN','SEND']);
 // Touch on original location label can begin a swipe rather than blocking; tap still translates.
 await page.locator('#sceneMeta').tap();
 assert.match(await page.locator('#byMeta').innerText(),/札幌/);
 const swipe=async(selector,direction)=>page.locator(selector).evaluate((target,direction)=>{
  const box=target.getBoundingClientRect(),x=box.left+box.width/2,y=box.top+Math.min(20,box.height/2);
  for(const [type,pos] of [['touchstart',x],['touchmove',x+direction*76],['touchend',x+direction*105]]){
   const t={identifier:1,clientX:pos,clientY:y}; const e=new Event(type,{bubbles:true,cancelable:true});
   Object.defineProperties(e,{touches:{value:type==='touchend'?[]:[t]},changedTouches:{value:[t]}});target.dispatchEvent(e);
  }
 },direction);
 await swipe('#sceneMeta',1);
 await page.waitForFunction(()=>document.querySelector('#drawer').getAttribute('aria-hidden')==='false');
 await page.waitForFunction(()=>document.activeElement?.id==='closeDrawer');
 await swipe('#scrim',-1);
 await page.waitForFunction(()=>document.querySelector('#drawer').getAttribute('aria-hidden')==='true');
 assert.equal(await page.evaluate(id=>JSON.parse(localStorage.getItem('chat_history_'+id))[0].text,ROLE),text);
 console.log('PASS',ENG,'chat → 赴约, real story/reflow, signed quotes and composer, drawer swipe and role isolation');
}finally{await browser.close();await server.close();}
