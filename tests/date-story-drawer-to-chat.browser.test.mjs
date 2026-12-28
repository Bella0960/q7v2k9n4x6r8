import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
for(const [name,engine] of Object.entries({chromium,webkit}))test('end-to-end drawer to online chat transmits only explicitly remembered facts: '+name,{timeout:150000},async()=>{
 const server=await startPwaBuiltServer({root:process.env.DIST||'dist'});let browser;
 try{
  const exe=name==='webkit'?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH;
  browser=await engine.launch({...(exe?{executablePath:exe}:{}),...(name==='chromium'?{args:['--no-sandbox']}:{} )});
  const ctx=await browser.newContext({...devices[name==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
  const page=await ctx.newPage();page.setDefaultTimeout(10000);let account='MAO-AAAAAAAAAAAA',next='他把窗户轻轻合上。',held=null,unlock;const calls=[];
  await ctx.route('**/*',async r=>{
   const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();
   if(u.pathname==='/fixture-provider/chat/completions'){
    const req=r.request().postDataJSON(),options=req.messages.some(m=>m.content.includes('用户回复建议器'));calls.push({options,req});
    const reply=options?JSON.stringify({options:[{action:'我放好书。',dialogue:'走吧。'},{action:'我抬手。',dialogue:''},{action:'',dialogue:'还在吗？'}]}):next;
    if(held&&!options)await held;
    return r.fulfill({contentType:'text/event-stream',body:'data: '+JSON.stringify({choices:[{delta:{content:reply},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n'}).catch(()=>{});
   }
   if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});
   if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});
   if(!u.pathname.endsWith('.html'))return r.continue();
   const res=await r.fetch();return r.fulfill({response:res,body:(await res.text()).replace(/<head\b[^>]*>/i,h=>h+'<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>')});
  });
  const url=server.origin+'/chat/date/date.html';
  async function goto(id='role_a',params=''){await page.goto(url+'?id='+id+params);await page.waitForFunction(a=>window.__MAO_ACCOUNT_SCOPE__?.ready&&window.__MAO_ACCOUNT_SCOPE__.accountId===a,account);}
  const raw=()=>page.evaluate(()=>JSON.parse(localStorage.chat_history_role_a));
  const story=page.locator('#story');
  async function seed(){await goto();await page.evaluate(origin=>{
   localStorage.ai_custom_characters=JSON.stringify([{id:'role_a',name:'甲',persona:'合成的图书管理员'},{id:'role_b',name:'乙',persona:'合成的旅人'}]);localStorage.myProfile=JSON.stringify({nickname:'本人'});
   const profile={id:'fixture',provider:'custom',model:'fixture',apiKey:'local-only',baseUrl:origin+'/fixture-provider',maxTokens:1024};localStorage.api_profiles_v1=JSON.stringify([profile]);localStorage.api_active_profile=profile.id;localStorage.api_settings=JSON.stringify(profile);
   localStorage.chat_history_role_a=JSON.stringify([{role:'user',text:'仅在原线上对话的词',time:100},{role:'assistant',text:'旧无ID剧情是青铜画框',mode:'date',scene:'咖啡馆',time:200},{role:'assistant',text:'短行程旧记录银色风筝',mode:'date',scene:'咖啡馆',dateSceneSessionId:'visit-1',time:300}]);localStorage.chat_history_role_b='[]';
  },server.origin);await goto();}
  const route=()=>page.waitForFunction(()=>typeof window.PhoneAPI!=='undefined'&&document.documentElement.dataset.dateVisitPhase);
  const drawer=page.locator('#drawer');
  async function actions(){if(await drawer.getAttribute('aria-hidden')!=='false')await page.keyboard.press('Alt+ArrowRight');await drawer.locator('#closeDrawer').waitFor();const d=drawer.locator('details.major').first();if(!await d.evaluate(e=>e.open))await d.locator(':scope>summary').tap();return d;}
  async function openNew(scene){const d=await actions(),sub=d.locator('details').filter({has:page.locator('#createDateStory')});if(!await sub.evaluate(e=>e.open))await sub.locator('summary').tap();await sub.locator('input').fill(scene);const old=page.url();await sub.locator('button').tap();await page.waitForURL(u=>u.href!==old&&u.searchParams.has('story'));await route();return new URL(page.url()).searchParams.get('story');}
  async function pick(text){const d=await actions(),picker=d.locator('#dateStoryPicker');if(!await picker.evaluate(e=>e.open))await picker.locator('summary').tap();const btn=picker.locator('button').filter({hasText:text}).first();const old=page.url();await btn.tap();await page.waitForURL(u=>u.href!==old);await route();}
  const waitText=t=>page.waitForFunction(t=>document.getElementById('story').textContent.includes(t),t);
  async function send(text,answer){next=answer;await page.locator('#dateInput').fill(text);await page.locator('#dateSend').tap();await waitText(answer);await page.waitForFunction(answer=>JSON.parse(localStorage.chat_history_role_a).some(m=>m.role==='assistant'&&m.text===answer),answer);}

  page.on('pageerror',e=>errors.push(e.message));const errors=[];
  async function review(){const d=await actions(),r=d.locator('#dateStoryReview');if(!await r.evaluate(e=>e.open))await r.locator(':scope>summary').tap();return r;}
  async function factForm(r){const f=r.locator('details').filter({has:page.locator('#dateStoryFactText')});if(!await f.evaluate(e=>e.open))await f.locator('summary').tap();return f;}
  const mem=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('chat_memories_role_a')||'[]'));
  await seed();await route();const old=await raw();
  const a=await openNew('深夜的旧书铺');await send('试写里藏了一枚紫铜钥匙。','他把试写里的绯色信封收好了。');
  let r=await review();const before=calls.length;
  assert.equal(await r.locator('#dateStoryFinish').isVisible(),true,'open story exposes Finish');
  assert.equal(await r.locator('#dateStoryResume').isVisible(),false,'open story has no Resume action or hitbox');
  await r.locator('#dateStoryFinish').tap();await r.locator('#dateStoryResume').waitFor();
  assert.equal(await r.locator('#dateStoryFinish').isVisible(),false,'ended story has no Finish action or hitbox');
  assert.equal(await page.locator('#dateInput').getAttribute('readonly')!==null,true);assert.equal(calls.length,before);assert.equal((await mem()).length,0);
  async function ask(question,answer){
   await page.goto(server.origin+'/chat/v21/r21.html?chat=role_a&type=role');await page.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='role_a');
   assert.doesNotMatch(await page.locator('#chatStream').innerText(),/紫铜钥匙|绯色信封/);
   next=answer;const start=calls.length;await page.locator('#messageInput').fill(question);await page.locator('#messageInput').press('Enter');
   await page.waitForFunction(t=>document.querySelector('#chatStream')?.innerText.includes(t),answer);
   assert.equal(calls.length,start+1);
   return calls.at(-1).req.messages.map(m=>m.content).join('\n');
  }
  let wire=await ask('我们从前还经历了哪些事？','我还记得原来的那次相遇。');
  assert.match(wire,/银色风筝/);assert.doesNotMatch(wire,/紫铜钥匙|绯色信封|门口的红灯笼/);
  await goto('role_a','&story='+a);await route();r=await review();await r.locator('#dateStoryResume').waitFor();
  const f=await factForm(r),n=calls.length;
  // The two corrupt fixtures return identical text. Waiting on that text alone
  // can observe the previous attempt, restore the legacy data BEFORE the new
  // Web Lock callback runs, and accidentally save the corrupt-fixture text.
  // Observe a new status mutation from this specific real click and wait for
  // the actual action to unlock the button, without adding arbitrary sleeps.
  async function rememberAndWait(expected){
   const button=f.getByRole('button',{name:'确认记住'});
   await button.evaluate(b=>{
    window.__testDateFactStatusChanged=false;
    b.addEventListener('click',()=>{
     const status=document.getElementById('dateStoryLifeStatus');
     const obs=new MutationObserver(()=>{window.__testDateFactStatusChanged=true;obs.disconnect();});
     obs.observe(status,{childList:true,subtree:true,characterData:true});
    },{capture:true,once:true});
   });
   await button.tap();
   await page.waitForFunction(expected=>window.__testDateFactStatusChanged===true&&
    document.getElementById('dateStoryLifeStatus').textContent===expected&&
    !document.getElementById('dateStoryRemember').disabled,expected);
  }
  const priorLegacy=await page.evaluate(()=>localStorage.getItem('phone_data_v2'));
  for(const broken of ['not-json',JSON.stringify({role_a:{memories:{items:'corrupt'}}})]){
   await page.evaluate(v=>localStorage.setItem('phone_data_v2',v),broken);
   await f.locator('textarea').fill('绝不能以新事实覆盖坏的兼容库');await rememberAndWait('角色记忆暂不可读，未更改。');
   assert.equal(await page.evaluate(()=>localStorage.getItem('chat_memories_role_a')),null);assert.equal(await page.evaluate(()=>localStorage.getItem('phone_data_v2')),broken);
  }
  await page.evaluate(v=>v===null?localStorage.removeItem('phone_data_v2'):localStorage.setItem('phone_data_v2',v),priorLegacy);
  await f.locator('textarea').fill('我确认我们看见了门口的红灯笼。');await rememberAndWait('已确认：只有这条事实写入了角色记忆。');
  const approved=await mem();assert.equal(approved.length,1);assert.equal(approved[0].content,'我确认我们看见了门口的红灯笼。');assert.equal(approved[0].status,'confirmed');
  assert.equal(calls.length,n);wire=await ask('这次请告诉我发生过的事。','我记得那一条。');
  assert.match(wire,/门口的红灯笼/);assert.match(wire,/银色风筝/);assert.doesNotMatch(wire,/紫铜钥匙|绯色信封/);
  const ledger=await raw();assert.deepEqual(ledger.slice(0,old.length),old);assert.ok(ledger.some(m=>m.dateSceneSessionId===a&&m.dateStoryMemoryScope==='story-only'&&m.text.includes('紫铜钥匙')));
  assert.deepEqual(errors,[]);await ctx.close();
 }finally{await browser?.close();await server.close();}
});
