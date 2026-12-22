import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const ENG=process.env.ENGINE||'chromium',apple=ENG==='webkit';
const browser=await (apple?webkit:chromium).launch(apple?{executablePath:process.env.WEBKIT_PATH||undefined}:{executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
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
 const readLayout=page=>page.evaluate(()=>{
  const box=s=>document.querySelector(s)?.getBoundingClientRect();
  const header=box('.scene-header.header-b'), avatar=box('#profileBtn'), back=box('#backLink');
  const content=box('#story > :first-child'), story=box('#story'), input=box('#dateInput'), form=box('#dateForm');
  const bar=document.querySelector('.maomao-global-home-indicator');
  const hit=document.querySelector('.maomao-global-home-indicator-hit-target');
  const indicator=hit?.getBoundingClientRect();
  return {headerBottom:header.bottom,avatarBottom:avatar.bottom,backBottom:back.bottom,
    storyTop:story.top,contentTop:content?.top,inputBottom:input?.bottom,formBottom:form.bottom,formTop:form.top,
    bgHeight:box('.scene-bg').height,indTop:indicator?.top,indBottom:indicator?.bottom,
    indVisualBottom:bar?box('.maomao-global-home-indicator').bottom-13:null,
    shown:!!hit&&getComputedStyle(hit).display!=='none',
    safeBottom:parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sys-safe-bottom'))||0,
    viewport:visualViewport.height};
 });
 const assertLayout=async(page,label)=>{
  await page.locator('.maomao-global-home-indicator-hit-target').waitFor({state:'visible'});
  const entering=await readLayout(page);
  assert.ok(entering.storyTop>=entering.headerBottom-1&&entering.contentTop>=entering.avatarBottom+8,
    label+' incoming story must already clear the header: '+JSON.stringify(entering));
  // The inherited shell entrance scales the entire app (including the bar).
  // Test the physical bottom offset only after that scale ends, not at 97%.
  await page.waitForFunction(()=>{
    const hit=document.querySelector('.maomao-global-home-indicator-hit-target');
    return hit && Math.abs(hit.getBoundingClientRect().height-hit.offsetHeight)<.025;
  });
  const b=await readLayout(page);
  assert.ok(b.storyTop>=b.headerBottom-1&&b.contentTop>=b.avatarBottom+8&&b.contentTop>=b.backBottom+8,label+': '+JSON.stringify(b));
  assert.ok(b.formTop<b.indTop&&b.inputBottom+4<=b.indTop,label+' composer: '+JSON.stringify(b));
  assert.ok(Math.abs(b.indBottom-b.indVisualBottom)<1,label+' indicator alignment: '+JSON.stringify(b));
  assert.ok(Math.abs(b.viewport-b.indBottom-b.safeBottom-7)<2,label+' indicator bottom: '+JSON.stringify(b));
  console.log(label,b);
  return b;
 };
 const page=await ctx.newPage();page.setDefaultTimeout(14000);
 await page.goto(server.origin+'/chat/v21/r21.html?type=role&chat='+ROLE+'&name='+encodeURIComponent(name));
 await page.waitForFunction(()=>typeof window.openRoleDate==='function');
 // The role-header action opens the normal mode selector.
 const title=page.locator('#p-chat .chat-head').getByText(name,{exact:true}).first();
 await title.tap();
 await page.locator('#chatModeSheet [data-chat-mode=offline]').tap();
 await page.waitForURL('**/chat/date/date.html?id='+ROLE+'&from=chat');
 await page.locator('#story .v10-dialogue .text').first().waitFor();
 await page.locator('#story').evaluate(e=>{e.scrollTop=0;});
 await page.evaluate(role=>{
   const key='chat_history_'+role, rows=JSON.parse(localStorage.getItem(key));
   rows.push({mid:'my-layout-1032',role:'user',mode:'date',time:1700000000001,
     text:'我端起温水，望向窗边。\n\n“我知道你明天要起早，那我就把这杯温水带回去，等你方便的时候再聊一会儿，好吗？”'});
   localStorage.setItem(key,JSON.stringify(rows));
 },ROLE);
 await page.reload();
 await page.locator('#story .p-you > .v10-dialogue.me').waitFor();
 const closed=await assertLayout(page,ENG+' populated via role name');
 const signed=await page.evaluate(()=>{
   const story=document.querySelector('#story');
   const turn=story.querySelector('.p-you');
   const row=turn.querySelector('.v10-dialogue.me');
   const label=row.querySelector('.name');
   const said=row.querySelector('.text');
   const record=story.querySelector('.p-ai .narration-idx');
   const rule=story.querySelector('.p-ai .v10-narration > .narration');
   const form=document.querySelector('#dateForm');
   const bg=getComputedStyle(document.querySelector('#sceneBg'));
   const rect=e=>e.getBoundingClientRect();
   return {turnRight:rect(turn).right, speechRight:rect(said).right, nameRight:rect(label).right,
     rowLeft:rect(row).left,turnLeft:rect(turn).left, rowWidth:rect(row).width, turnWidth:rect(turn).width,
     recordLeft:rect(record).left,ruleLeft:rect(rule).left,recordIndent:getComputedStyle(record).textIndent,
     lineHeight:parseFloat(getComputedStyle(said).lineHeight),saidHeight:rect(said).height,
     formColor:getComputedStyle(form).backgroundColor,formImage:getComputedStyle(form).backgroundImage,
     formTopRule:getComputedStyle(form).borderTopWidth, bgOpacity:Number(bg.opacity), bgImage:bg.backgroundImage, sayAlign:getComputedStyle(said).textAlign};
 });
 const near=(a,b)=>Math.abs(a-b)<1;
 assert.ok(near(signed.speechRight,signed.turnRight)&&near(signed.nameRight,signed.turnRight)
   &&signed.rowLeft>signed.turnLeft && signed.rowWidth<signed.turnWidth * .86
   &&signed.saidHeight>1.5*signed.lineHeight&&signed.sayAlign==='right', JSON.stringify(signed));
 assert.ok(near(signed.recordLeft,signed.ruleLeft)&&signed.recordIndent==='0px',JSON.stringify(signed));
 assert.equal(signed.formColor,'rgba(0, 0, 0, 0)');
 assert.equal(signed.formImage,'none');
 assert.equal(signed.formTopRule,'0px');
 assert.match(signed.bgImage,/r21-snow/);
 assert.ok(Math.abs(signed.bgOpacity-.08) < .001, JSON.stringify(signed));
 if(process.env.LAYOUT_SCREENSHOT){await page.screenshot({path:process.env.LAYOUT_SCREENSHOT});}

 // The browser engine supplies the editing focus; emulate a keyboard's resize
 // event and visual-vs-layout viewport difference (not a native device keyboard).
 await page.locator('#dateInput').focus();
 await page.evaluate(()=>{
  const vv=window.visualViewport, initial=vv.height;
  Object.defineProperty(vv,'height',{configurable:true,get:()=>initial-290});
  vv.dispatchEvent(new Event('resize'));
 });
 await page.waitForFunction(()=>document.documentElement.dataset.shellKeyboard==='open');
 const opened=await readLayout(page);
 assert.ok(!opened.shown,JSON.stringify(opened));
 assert.ok(opened.formBottom<=opened.viewport+1&&opened.inputBottom<=opened.formBottom,JSON.stringify(opened));
 assert.ok(Math.abs(opened.bgHeight-closed.bgHeight)<2,JSON.stringify({opened,closed}));
 await page.evaluate(()=>{
  document.activeElement.blur();
  const vv=window.visualViewport;delete vv.height;vv.dispatchEvent(new Event('resize'));
 });
 await page.waitForFunction(()=>document.documentElement.dataset.shellKeyboard==='closed');
 await assertLayout(page,ENG+' after keyboard');
 assert.deepEqual(await page.locator('#story .p-ai .v10-dialogue > .text').allTextContents(),['“你想去看电影吗？”','“不急，先喝口热的。”']);
 assert.deepEqual(await page.locator('#story .p-ai .v10-narration > .narration').allTextContents(),['他将热奶茶放在桌边。','窗外的雪渐密，他等着你答复。']);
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
 // Real persisted long history, not mock DOM, stays independently scrollable.
 await page.evaluate(role=>{
  const key='chat_history_'+role, history=JSON.parse(localStorage.getItem(key));
  for(let i=1;i<=24;i++)history.push({mid:'v10-long-'+i,role:'assistant',mode:'date',text:'窗边的雪越落越密，温热的奶茶捧在手里。\n\n“第'+i+'次赴约。”',time:1700000000000+i});
  localStorage.setItem(key,JSON.stringify(history));
 },ROLE);
 await page.reload();
 await page.locator('#story').getByText('“第24次赴约。”',{exact:true}).waitFor();
 const long=await page.locator('#story').evaluate(story=>{
  story.scrollTop=story.scrollHeight;
  const header=document.querySelector('.scene-header.header-b');
  const last=story.lastElementChild.getBoundingClientRect();
  return {scrollTop:story.scrollTop,lastBottom:last.bottom,storyBottom:story.getBoundingClientRect().bottom,headerBottom:header.getBoundingClientRect().bottom};
 });
 assert.ok(long.scrollTop>300&&long.lastBottom<=long.storyBottom+1,JSON.stringify(long));
 await page.locator('#story').evaluate(e=>{e.scrollTop=0;});
 const atStart=await assertLayout(page,ENG+' long history at start');
 assert.ok(Math.abs(atStart.headerBottom-long.headerBottom)<1);

 const empty=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
 await empty.route(/^https?:\/\//,r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
 await empty.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}}));
 const emptyPage=await empty.newPage();emptyPage.setDefaultTimeout(14000);
 await emptyPage.goto(server.origin+'/index.html');
 const desktopEntry=emptyPage.locator('[data-drag="app_date"]').first();
 await desktopEntry.scrollIntoViewIfNeeded();
 await desktopEntry.tap();
 await emptyPage.waitForURL('**/chat/date/date.html');
 await emptyPage.locator('#story').getByText('还没有可以约见的人。',{exact:false}).waitFor();
 await assertLayout(emptyPage,ENG+' empty via desktop tile');
 // The noticeably lower visible strip still has the original hit action and setting.
 await emptyPage.evaluate(()=>{
  localStorage.setItem('settings_home_indicator_visible','0');
  dispatchEvent(new Event('maomao:home-indicator-change'));
 });
 await emptyPage.locator('.maomao-global-home-indicator-hit-target').waitFor({state:'hidden'});
 await emptyPage.evaluate(()=>{
  localStorage.removeItem('settings_home_indicator_visible');
  dispatchEvent(new Event('maomao:home-indicator-change'));
 });
 await emptyPage.locator('.maomao-global-home-indicator-hit-target').tap();
 await emptyPage.waitForURL('**/index.html');
 console.log('PASS',ENG,'chat → 赴约, real story/reflow, signed quotes and composer, drawer swipe and role isolation');
}finally{await browser.close();await server.close();}
