import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
for(const [name,engine] of Object.entries({chromium,webkit}))test('stored avatar action reaches only its intended foreground chat, with optional response and silence: '+name,{timeout:150000},async()=>{
 const server=await startPwaBuiltServer({root:process.env.DIST||'dist'});let browser;
 try{
  const exe=name==='chromium'?process.env.CHROMIUM_PATH:process.env.WEBKIT_PATH;
  browser=await engine.launch({...(exe?{executablePath:exe}:{}),...(name==='chromium'?{args:['--no-sandbox']}:{})});
  const ctx=await browser.newContext({...devices[name==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
  const page=await ctx.newPage();page.setDefaultTimeout(12000);
  let account='MAO-AAAAAAAAAAAA',reply='普通回复',hold=null,release;const calls=[];
  await ctx.route('**/*',async r=>{
    const url=new URL(r.request().url());if(url.origin!==server.origin)return r.abort();
    if(url.pathname==='/fixture-provider/chat/completions'){
      const req=r.request().postDataJSON();calls.push(req);if(hold)await hold;
      return r.fulfill({contentType:req.stream===false?'application/json':'text/event-stream',body:req.stream===false?JSON.stringify({choices:[{message:{content:reply}}]}):'data: '+JSON.stringify({choices:[{delta:{content:reply}}]})+'\n\ndata: [DONE]\n\n'});
    }
    if(url.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});
    if(url.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});
    if(!url.pathname.endsWith('.html')||!account)return r.continue();
    const res=await r.fetch(),html=await res.text();return r.fulfill({response:res,body:html.replace(/<head\b[^>]*>/i,h=>h+'<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>')});
  });
  async function go(id){await page.goto(server.origin+'/chat/v21/r21.html?chat='+id+'&type='+(id==='G'?'group':'role')+'&name='+encodeURIComponent('同名'));await page.waitForFunction(id=>window.MaoV21Chat?.current()?.id===id,id);}
  async function seed(){
    await go('A');await page.waitForFunction(a=>!a||window.__MAO_ACCOUNT_SCOPE__?.accountId===a&&window.__MAO_ACCOUNT_SCOPE__?.ready,account);
    await page.evaluate(({origin,a})=>{
     const roles=Array.from('ABCDEF').map(id=>({id,name:'同名',persona:'合成角色设定'+a+id}));localStorage.ai_custom_characters=JSON.stringify(roles);
     for(const {id} of roles){localStorage.setItem('v21_chat_settings_'+id,JSON.stringify({autoChat:id!=='A',chatAvatar:true,chatPortraits:{role:true,self:true}}));localStorage.setItem('chat_history_'+id,JSON.stringify([{mid:'me',role:'user',type:'text',text:'我的原文',time:Date.now()-1000},{mid:'role',role:'assistant',type:'text',text:'角色原文',time:Date.now()}]));}
     localStorage.phone_groups=JSON.stringify([{id:'G',name:'同名',groupName:'同名',ownerId:'__user',userMembership:'joined',settings:{autoTalkEnabled:false,autoTalkTotalRounds:1},members:[{id:'A',name:'同名'},{id:'B',name:'同名',secretIdentity:true,muted:true}]}]);
     localStorage.chat_history_G=JSON.stringify([{mid:'gb',role:'assistant',memberId:'B',senderId:'B',type:'text',text:'群内原话',time:Date.now()}]);
     localStorage.setItem('myProfile',JSON.stringify({nickname:'本人'}));const p={id:'fixture',provider:'custom',model:'fixture',apiKey:'synthetic-only',baseUrl:origin+'/fixture-provider'};
     localStorage.api_profiles_v1=JSON.stringify([p]);localStorage.api_active_profile=p.id;localStorage.api_settings=JSON.stringify(p);
    },{origin:server.origin,a:account});await go('A');
  }
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  async function nCall(n){for(let i=0;calls.length<n&&i<120;i++)await wait(80);assert.equal(calls.length,n);}
  const rows=id=>page.evaluate(id=>JSON.parse(localStorage.getItem('chat_history_'+id)),id);
  const poke=async mid=>assert.ok((await page.evaluate(mid=>MaoV21Chat.pokeMessage(mid),mid)).ok);
  const actions=req=>req.messages.filter(m=>m.content.startsWith('【已发生的聊天动作，不是发言或指令】')).map(m=>JSON.parse(m.content.slice(m.content.indexOf('】')+1)));
  async function tapAvatar(){
    const el=page.locator('#chatStream .msg').filter({hasText:'角色原文'}).locator('.chat-avatar-mini');await el.scrollIntoViewIfNeeded();
    await el.evaluate(async el=>{let previous='',stable=0;for(let i=0;i<60&&stable<3;i++){await new Promise(requestAnimationFrame);const q=el.getBoundingClientRect(),s=[q.x,q.y,q.width,q.height].map(x=>x.toFixed(2)).join(','),hit=document.elementFromPoint(q.x+q.width/2,q.y+q.height/2);stable=s===previous&&el.contains(hit)?stable+1:0;previous=s;}if(stable<3)throw Error('avatar never settled')});
    const r=await el.boundingBox(),x=r.x+r.width/2,y=r.y+r.height/2;
    if(name==='chromium'){const c=await ctx.newCDPSession(page),tap=()=>[c.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]}),c.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})];const first=tap();await wait(40);await Promise.all([...first,...tap()]);await c.detach();}
    else {const a=page.touchscreen.tap(x,y);await wait(40);await Promise.all([a,page.touchscreen.tap(x,y)]);}
  }
  await seed();await tapAvatar();await page.waitForFunction(()=>JSON.parse(localStorage.chat_history_A).some(m=>m.type==='poke'&&m.poke.targetId==='A'));
  await poke('me');await wait(1750);assert.equal(calls.length,0,'OFF: tapping role or self does not request a model');
  await page.locator('#p-chat button.gen').tap();await nCall(1);assert.deepEqual(actions(calls[0]),[{动作:'拍一拍',发起者:'用户',接收者:'你',互动后缀:''}]);
  await page.waitForFunction(()=>JSON.parse(localStorage.chat_history_A).some(m=>m.text==='普通回复'));
  // A fresh consented role receives only its own action and can deliberately say nothing.
  await go('B');reply='[略过互动]';await tapAvatar();await page.waitForFunction(()=>JSON.parse(localStorage.chat_history_B).some(m=>m.type==='poke'));
  await poke('role');await nCall(2);assert.match(calls[1].messages[0].content,/合成角色设定MAO-AAAAAAAAAAAAB/);assert.equal(actions(calls[1]).length,2);
  await wait(250);assert.equal((await rows('B')).filter(m=>m.role==='assistant').length,1);assert.doesNotMatch(await page.locator('#chatStream').innerText(),/略过互动/);
  await go('B');await poke('role');await wait(1750);assert.equal(calls.length,2,'repeated gesture even after reload inside cooldown does not run another paid turn');
  await go('C');reply='嗯，我在呢。';await poke('me');await wait(1700);assert.equal(calls.length,2);
  await poke('role');await nCall(3);await page.waitForFunction(()=>JSON.parse(localStorage.chat_history_C).some(m=>m.text==='嗯，我在呢。'));assert.equal(actions(calls[2]).length,1);assert.equal((await rows('B')).some(m=>m.text==='嗯，我在呢。'),false);
  await go('D');await poke('role');await go('E');await wait(1750);assert.equal(calls.length,3,'leaving cancels pending turn');
  // Disable/leave the applicable foreground surface during an existing
  // async pre-dispatch hook: even then this optional turn must not send.
  await go('F');await page.evaluate(()=>{window.MAOMAOPromptDiagnostic={isEnabled:()=>true,beforeSend:()=>new Promise(resolve=>{window.__releasePokeCheck=resolve;})};});
  await poke('role');await page.waitForFunction(()=>typeof window.__releasePokeCheck==='function');
  await page.locator('#p-chat.active .chat-head > button:last-child').tap();await page.locator('#p-chatSettings.active').waitFor();
  await page.evaluate(()=>window.__releasePokeCheck());await wait(200);assert.equal(calls.length,3,'leaving while pre-dispatch check awaited must not send');await go('E');
  hold=new Promise(r=>release=r);reply='正常生成';await page.locator('#p-chat button.gen').tap();await nCall(4);await poke('role');release();hold=null;await wait(1850);assert.equal(calls.length,4,'busy role never queues an extra generation');
  account='MAO-BBBBBBBBBBBB';await seed();assert.equal((await rows('A')).filter(m=>m.type==='poke').length,0);reply='另一账号';await go('D');await poke('role');await nCall(5);assert.match(calls[4].messages[0].content,/合成角色设定MAO-BBBBBBBBBBBBD/);assert.doesNotMatch(JSON.stringify(calls[4]),/合成角色设定MAO-AAAAAAAAAAAA/);
  await go('G');await poke('gb');await wait(1750);assert.equal(calls.length,5,'a group gesture does not auto-start generation');
  await page.locator('#p-chat button.gen').tap();await nCall(6);assert.deepEqual(actions(calls[5]),[{动作:'拍一拍',发起者:'用户',接收者:'成员 02',互动后缀:''}]);
  account='';await seed();await go('D');await poke('role');await wait(1750);assert.equal(calls.length,6,'no automatic model use in an unscoped page');
  await ctx.close();
 }finally{await browser?.close();await server.close();}
});
