import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const fixture=await startPwaBuiltServer({root:process.env.DIST||'dist'});
const apple=process.env.ENGINE==='webkit';
const browser=await (apple?webkit:chromium).launch(apple?{}:{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
try {
 const context=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
 const requests=[];
 await context.route('https://mock-poke.test/v1/**',async route=>{
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST, OPTIONS'}});
  let body=JSON.parse(route.request().postData()||'{}');requests.push(body);
  const content='好。\n{"type":"poke","targetId":"user","verb":"pat"}\n[心声:只想逗你开心]';
  const headers={'Access-Control-Allow-Origin':'*','Content-Type':body.stream===false?'application/json':'text/event-stream'};
  return route.fulfill({status:200,headers,body:body.stream===false?JSON.stringify({choices:[{message:{content}}]}):'data: '+JSON.stringify({choices:[{delta:{content}}]})+'\n\ndata: [DONE]\n\n'});
 });
 await context.route('**/api/accounts/me',route=>route.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}}));
 await context.addInitScript(()=>{
  if(localStorage.getItem('__poke_seed'))return;
  localStorage.setItem('__poke_seed','1');
  const a={id:'A',name:'同名',persona:'温柔偶尔俏皮'},b={id:'B',name:'同名',persona:'不爱说话'};
  localStorage.setItem('myProfile',JSON.stringify({nickname:'本人'}));
  localStorage.setItem('ai_custom_characters',JSON.stringify([a,b]));
  localStorage.setItem('phone_groups',JSON.stringify([{id:'G',name:'互动群',members:[a,b],settings:{chatAvatar:true,chatPortraits:{role:true,self:true},textSnow:false}}]));
  const msg=(mid,role,text,memberId)=>({mid,role,type:'text',text,time:Date.now(),memberId,name:role==='assistant'?'同名':'本人',senderId:role==='user'?'user':memberId});
  localStorage.setItem('chat_history_A',JSON.stringify([msg('self','user','我的原消息'),msg('role','assistant','角色原消息','A')]));
  localStorage.setItem('chat_history_G',JSON.stringify([msg('ga','assistant','甲原消息','A'),msg('gb','assistant','乙原消息','B')]));
  for(const id of ['A','G'])localStorage.setItem('v21_chat_settings_'+id,JSON.stringify({chatPortraits:{role:true,self:true},chatAvatar:true,textSnow:false,autoChat:false}));
  localStorage.setItem('api_profiles_v1',JSON.stringify([{id:'p1',name:'mock',provider:'custom',baseUrl:'https://mock-poke.test/v1',apiKey:'synthetic-test',model:'mock-model',temperature:.5,maxTokens:500}]));
  localStorage.setItem('api_active_profile','p1');
  localStorage.setItem('api_settings',JSON.stringify({apiKey:'synthetic-test',model:'mock-model',baseUrl:'https://mock-poke.test/v1'}));
  localStorage.setItem('sticker_libraries','[]');
 });
 const page=await context.newPage();page.setDefaultTimeout(12000);
 const cdp=apple?null:await context.newCDPSession(page);
 const pageErrors=[];page.on('pageerror',e=>pageErrors.push(e.message));
 const go=async (chat,type='role',name='同名')=>{await page.goto(fixture.origin+'/chat/v21/r21.html?chat='+chat+'&type='+type+'&name='+encodeURIComponent(name));await page.locator('#p-chat.active').waitFor();};
 const raw=(id='A')=>page.evaluate(id=>JSON.parse(localStorage.getItem('chat_history_'+id)||'[]').filter(m=>m.type==='poke'),id);
 const avatar=text=>page.locator('#chatStream .msg').filter({hasText:text}).locator('.chat-avatar-mini');
 async function doubleTap(locator){
  await locator.scrollIntoViewIfNeeded();
  // The real tap coordinates must be sampled after the routed page/scroll settles.
  // Otherwise mobile page-entry transforms can move the avatar between two taps.
  await locator.evaluate(async el=>{
    let previous='',stable=0;
    for(let i=0;i<40&&stable<3;i++){
      await new Promise(requestAnimationFrame);
      const r=el.getBoundingClientRect(), key=[r.x.toFixed(2),r.y.toFixed(2),r.width,r.height].join(',');
      const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      stable=key===previous&&hit&&el.contains(hit)?stable+1:0;previous=key;
    }
    if(stable<3)throw Error('Avatar hit target did not stabilize at its actual center');
  });
  const rect=await locator.boundingBox();
  assert.ok(rect&&rect.width>0&&rect.height>0);
  const x=rect.x+rect.width/2,y=rect.y+rect.height/2;
  // Queue native browser input without waiting for the first command result:
  // under parallel browser load awaiting it can spend ~900ms and is not a
  // double-tap. Record real delivered events, not synthetic JS event dispatch.
  await locator.evaluate(el=>{
    window.__pokeCadence=[];
    window.__pokeCadenceAbort?.abort();
    const controller=new AbortController();window.__pokeCadenceAbort=controller;
    for(const type of ['pointerdown','pointerup','click','pointercancel'])document.addEventListener(type,e=>{
      if(!e.isTrusted||!el.contains(e.target))return;
      window.__pokeCadence.push({type,delivered:performance.now(),timestamp:e.timeStamp,pointerType:e.pointerType,button:e.button});
    },{capture:true,signal:controller.signal});
  });
  let first, second;
  if(cdp){
    const tap=()=>[cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]}),
      cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})];
    first=tap();await new Promise(resolve=>setTimeout(resolve,45));second=tap();
    await Promise.all([...first,...second]);
  }else{
    // WPE dispatchTapEvent is already one native input command per tap.
    first=page.touchscreen.tap(x,y);await new Promise(resolve=>setTimeout(resolve,45));second=page.touchscreen.tap(x,y);
    await Promise.all([first,second]);
  }
  const cadence=await page.evaluate(()=>{
    window.__pokeCadenceAbort?.abort();
    return window.__pokeCadence||[];
  });
  const clicks=cadence.filter(e=>e.type==='click'),downs=cadence.filter(e=>e.type==='pointerdown');
  const gap=clicks.length===2?clicks[1].delivered-clicks[0].delivered:Infinity;
  console.log('trusted double tap cadence',JSON.stringify({gap,clicks,downs,events:cadence}));
  // If remote input failed to deliver a valid cadence, this is a harness
  // failure rather than evidence of a product bug. Never loosen 300ms.
  assert.ok(clicks.length===2&&downs.length===2&&gap>=0&&gap<=300&&
    downs.every(e=>e.pointerType==='touch'),'INVALID_TEST_CADENCE: native touch taps not delivered within 300ms');
 }
 await go('A');
 await avatar('角色原消息').click();
 await page.locator('#overlay.active').waitFor();
 assert.match(await page.locator('#overlayContent').innerText(),/暂无心声记录|INNER VOICE/);
 await page.locator('#overlay .close').click();
 // Personal menu's actual editor, not a seeded preference.
 await page.evaluate(()=>go('me'));
 await page.locator('#p-me.active').waitFor();
 const personal=page.locator('#p-me .folder').filter({has:page.locator('.folder-head .folder-title').filter({hasText:'个人功能'})});
 assert.equal(await personal.count(),1);
 await personal.locator('.folder-head').click();
 await personal.locator('button').filter({hasText:'拍一拍 / 戳一戳'}).click();
 await page.locator('#maoPokeVerb').selectOption('poke');
 await page.locator('#maoPokeSuffix').fill('的小脑袋');
 await page.locator('#maoPokeSave').click();
 assert.equal(await page.evaluate(()=>MaoV21Chat.pokePreference().suffix),'的小脑袋');
 await go('A');
 await page.evaluate(()=>{
   window.__pokeTrace=[];
   for(const name of ['pointerdown','pointerup','pointercancel','click','scroll','touchstart','touchend'])document.addEventListener(name,e=>window.__pokeTrace.push({name,time:performance.now(),pointerId:e.pointerId,isPrimary:e.isPrimary,pointerType:e.pointerType,button:e.button,isTrusted:e.isTrusted,target:e.target.className,detail:e.detail}),true);
 });
 await doubleTap(avatar('角色原消息'));
 try {await page.waitForFunction(()=>JSON.parse(localStorage.chat_history_A).filter(m=>m.type==='poke').length===1);} catch(error) {
   console.log('poke touch trace',JSON.stringify(await page.evaluate(()=>({events:window.__pokeTrace,overlay:document.querySelector('#overlay').className,history:JSON.parse(localStorage.chat_history_A),settings:MaoV21Chat.pokePreference(),conversationId:window.MaoV21Chat.current()?.id,pageActive:document.querySelector('#p-chat').className}))));
   throw error;
 }
 assert.equal((await raw())[0].poke.targetId,'A');
 assert.equal((await raw())[0].poke.verb,'poke');
 assert.equal(await page.locator('#overlay.active').count(),0);
 assert.equal(requests.length,0,'local gestures never call API');
 await doubleTap(avatar('我的原消息'));
 await page.waitForFunction(()=>JSON.parse(localStorage.chat_history_A).filter(m=>m.type==='poke').length===2);
 assert.equal((await raw())[1].poke.targetId,'user');
 assert.match((await raw())[1].text,/自己的小脑袋/);
 assert.equal(await page.locator('.poke-note').count(),2);
 await page.reload();await page.locator('.poke-note').first().waitFor();
 assert.equal(await page.locator('.poke-note').count(),2);
 await page.locator('#messageInput').fill('今天聊聊天吧');
 await page.locator('#p-chat .composer button.send').click();
 try {await page.waitForFunction(()=>JSON.parse(localStorage.chat_history_A).some(m=>m.type==='poke'&&m.role==='assistant'));} catch(error){
   console.log('mock role trace', JSON.stringify({requestCount:requests.length,promptHasProtocol:requests.some(r=>String(r.messages?.[0]?.content||'').includes('poke')),state:await page.evaluate(()=>({history:JSON.parse(localStorage.chat_history_A),busy:MaoV21Chat.isBusy('A'),visible:document.querySelector('#chatStream').innerText}))}));
   throw error;
 }
 const received=(await raw()).find(m=>m.role==='assistant');
 assert.equal(received.poke.actorId,'A');assert.equal(received.poke.targetId,'user');
 assert.match(received.text,/拍了拍我的小脑袋/);
 assert.equal(requests.length,1,'role action is same response, no extra request');
 await go('G','group','互动群');
 await doubleTap(avatar('乙原消息'));
 await page.waitForFunction(()=>JSON.parse(localStorage.chat_history_G).some(m=>m.type==='poke'));
 assert.equal((await raw('G'))[0].poke.targetId,'B','same-name group members identified by ID');
 assert.equal((await raw('A')).length,3);
 assert.equal(requests.length,1);
 // Real single-clicks on offscreen avatars must survive the delayed browser
 // scroll event caused by focus/auto-scroll; do not manually dispatch events.
 await page.evaluate(()=>{
  const now=Date.now();
  localStorage.setItem('chat_history_B',JSON.stringify(Array.from({length:20},(_,i)=>({
   mid:'scroll-'+i,role:'assistant',type:'text',senderId:'B',senderName:'同名',
   text:'旧记录 '+String(i).padStart(2,'0')+' · '+('这是用来验证滚动与原有头像入口的消息。'.repeat(4)),
   ...(i<2?{innerVoice:'对应隐藏心声 '+i}:{}),time:now+i
  }))));
  localStorage.setItem('v21_chat_settings_B',JSON.stringify({chatPortraits:{role:true,self:true},chatAvatar:true,textSnow:false,autoChat:false}));
 });
 await go('B');
 for(const i of [0,1]){
  const button=avatar('旧记录 '+String(i).padStart(2,'0'));
  await button.waitFor({state:'attached'});
  await page.evaluate(()=>{const e=document.querySelector('#chatStream');e.scrollTop=e.scrollHeight;});
  await page.waitForFunction(()=>{const s=document.querySelector('#chatStream');return s.scrollTop>100});
  assert.equal(await button.evaluate(b=>{const y=b.getBoundingClientRect(),s=document.querySelector('#chatStream').getBoundingClientRect();return y.bottom<s.top;}),true,'target avatar starts offscreen');
  await button.click();
  const v=page.locator('#overlay.active #specialVoice');
  await v.waitFor();assert.equal(await v.textContent(),'******');
  await v.click();await page.waitForFunction(i=>document.querySelector('#overlay.active #specialVoice')?.textContent==='对应隐藏心声 '+i,i);
  await page.locator('#overlay .close').click();
 }
 assert.equal((await raw('B')).length,0,'single clicks never send poke');
 assert.equal(requests.length,1);
 assert.deepEqual(pageErrors,[]);
 await context.close();
 console.log('poke/pat: local and same-turn role action, original single click, preferences, refresh, group-ID verified');
} finally {await browser.close();await fixture.close();}
