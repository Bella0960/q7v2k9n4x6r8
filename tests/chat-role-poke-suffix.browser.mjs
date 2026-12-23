import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',fixture=await startPwaBuiltServer(),browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
const account='MAO-AAAAAAAAAAAA';
const now=Date.now(), msg=(id,text,member)=>({mid:id,role:'assistant',type:'text',senderId:member,memberId:member,text,time:now});
const roles=[{id:'role-a',name:'甲',persona:'喜欢小卷毛，活泼',pokeSuffix:'的原后缀'},{id:'role-b',name:'乙',persona:'喜欢围巾，安静'}];
const seed={ai_custom_characters:JSON.stringify(roles),phone_groups:JSON.stringify([{id:'G',name:'互动群',groupName:'互动群',type:'group',owner:'me',settings:{chatAvatar:true,chatPortraits:{role:true,self:true},textSnow:false},members:[{id:'role-b',name:'乙'}]}]),api_settings:JSON.stringify({apiKey:'fixture-no-network',baseUrl:'https://fixture.invalid/v1',model:'fixture',stream:false}),'chat_history_role-a':JSON.stringify([msg('a0','甲原消息','role-a')]),'chat_history_role-b':JSON.stringify([msg('b0','乙原消息','role-b')]),'chat_history_G':JSON.stringify([msg('g0','乙群原消息','role-b')])};
for(const id of ['role-a','role-b','G'])seed['v21_chat_settings_'+id]=JSON.stringify({chatPortraits:{role:true,self:true},chatAvatar:true,autoChat:false,textSnow:false});
try {
 const context=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
 const page=await context.newPage();page.setDefaultTimeout(20000);
 let external=0,requests=0;
 await page.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==fixture.origin){if(u.hostname==='fixture.invalid')external++;return r.abort();}if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();const res=await r.fetch({maxRetries:2}),html=await res.text(),tags='<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script><script>(function(){var seed='+JSON.stringify(seed)+';for(var k in seed)if(localStorage.getItem(k)===null)localStorage.setItem(k,seed[k]);})();</script>';return r.fulfill({response:res,body:html.replace(/<head\b[^>]*>/i,h=>h+tags)});});
 const cdp=apple?null:await context.newCDPSession(page);
 const rows=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('ai_custom_characters')));
 async function enter(id,type='role'){
  await page.goto(fixture.origin+'/chat/v21/r21.html?chat='+id+'&type='+type+'&name='+encodeURIComponent(id==='G'?'互动群':id==='role-a'?'甲':'乙'));
  await page.waitForFunction(id=>window.MaoV21Chat?.current()?.id===id&&window.__MAO_ACCOUNT_SCOPE__?.ready===true,id);
  await page.evaluate(()=>{window.fixtureCalls=[];const mock=async o=>{fixtureCalls.push(o.apiMessages[0].content);if(o.onPaint)o.onPaint(window.fixtureReply);return {ok:true,streamResult:{ok:true,fullText:window.fixtureReply}}};window.MAOMAOChatService={sendTurn:mock,sendTurnStream:mock};if(window.PhoneAPI)window.PhoneAPI.complete=async()=>{throw Error('extra request')};});
 }
 async function send(wire){
  const before=await page.evaluate(()=>fixtureCalls.length);
  const result=await page.evaluate(async wire=>{window.fixtureReply='好，按我的风格来。\n'+JSON.stringify(wire);return MaoV21Chat.sendText('你给自己设置个拍一拍后缀吧');},wire);
  assert.equal(result.ok,true,result.code);assert.equal(await page.evaluate(()=>fixtureCalls.length),before+1);requests++;
  assert.match(await page.evaluate(()=>fixtureCalls.at(-1)),/set_poke_suffix/);
 }
 async function doubleTap(text){
  const locator=page.locator('#chatStream .msg').filter({hasText:text}).locator('.chat-avatar-mini');
  await locator.scrollIntoViewIfNeeded();await locator.evaluate(async el=>{let old='',stable=0;for(let i=0;i<40&&stable<3;i++){await new Promise(requestAnimationFrame);const r=el.getBoundingClientRect(),k=[r.x,r.y,r.width,r.height].map(x=>x.toFixed(2)).join(',');stable=old===k&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))?stable+1:0;old=k;}if(stable<3)throw Error('unstable avatar');});
  const b=await locator.boundingBox(),x=b.x+b.width/2,y=b.y+b.height/2;
  const tap=()=>cdp?[cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]}),cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})]:[page.touchscreen.tap(x,y)];
  const first=tap();await new Promise(r=>setTimeout(r,45));const second=tap();await Promise.all([...first,...second]);
 }
 const expectEvent=async(id,suffix)=>{await page.waitForFunction(({id,suffix})=>JSON.parse(localStorage.getItem('chat_history_'+id)||'[]').some(m=>m.type==='poke'&&m.role==='user'&&m.poke.suffix===suffix),{id,suffix});assert.equal(await page.locator('#overlay.active').count(),0);};
 await enter('role-a');assert.equal(await page.evaluate(()=>MaoV21Chat.savePokePreference({verb:'pat',suffix:'的用户后缀'}).ok),true);
 await send({type:'set_poke_suffix',suffix:'的小卷毛'});let all=await rows();assert.equal(all[0].pokeSuffix,'的小卷毛');assert.equal(all[1].pokeSuffix,undefined);
 for(const wire of [{type:'set_poke_suffix',suffix:'x'.repeat(25)},{type:'set_poke_suffix',suffix:'<img>'},{type:'set_poke_suffix',suffix:'的错误',targetId:'role-b'}]){await send(wire);assert.deepEqual(await rows(),all);}
 await enter('G','group');await send({type:'set_poke_suffix',suffix:'的围巾'});all=await rows();assert.equal(all[0].pokeSuffix,'的小卷毛');assert.equal(all[1].pokeSuffix,'的围巾');assert.equal(await page.evaluate(()=>MaoV21Chat.pokePreference().suffix),'的用户后缀');
 await enter('role-a');await doubleTap('甲原消息');await expectEvent('role-a','的小卷毛');
 await enter('G','group');await doubleTap('乙群原消息');await expectEvent('G','的围巾');
 assert.equal(await page.evaluate(()=>fixtureCalls.length),0,'local double taps perform no API generation');assert.equal(external,0);assert.equal(requests,5);
 console.log('PASS scoped real R21 role A single/B group own suffix persistence, invalid inputs rejected, unchanged user preference, refresh and native double tap',apple?'WebKit':'Chromium');
 await context.close();
}finally{await browser.close();await fixture.close();}
