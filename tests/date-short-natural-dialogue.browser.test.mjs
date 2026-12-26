import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
for(const [name,engine] of Object.entries({chromium,webkit}))test('short natural dialogue and opening belong to their selected story: '+name,{timeout:150000},async()=>{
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
  const waitText=t=>page.waitForFunction(t=>document.getElementById('story').textContent.includes(t),t);
  async function send(text,answer){next=answer;await page.locator('#dateInput').fill(text);await page.locator('#dateSend').tap();await waitText(answer);await page.waitForFunction(answer=>JSON.parse(localStorage.chat_history_role_a).some(m=>m.role==='assistant'&&m.text===answer),answer);}
  await seed();await page.evaluate(()=>{
   localStorage.date_writing_opts=JSON.stringify({wordBase:200,initiator:'both'});
   const character=JSON.parse(localStorage.ai_custom_characters);character[0].memory='共同确认的蓝色书签';localStorage.ai_custom_characters=JSON.stringify(character);
  });await goto();await route();
  const s1=await openNew('咖啡馆');await send('第一篇的紫色邮票','他收下紫色邮票。');
  const s2=await openNew('咖啡馆');assert.notEqual(s1,s2);assert.equal(await page.locator('html').getAttribute('data-date-visit-phase'),'not-started');
  const prior=calls.length;next=JSON.stringify({dateRounds:[{narration:'',dialogue:'书在柜台，我帮你拿。',narrationEn:'This is not a translation of an existing paragraph.'}]});
  await page.locator('#dateInput').fill('打烊前我来取落下的书。');await page.locator('#dateSend').tap();
  await page.waitForFunction(()=>document.querySelector('#story')?.innerText.includes('书在柜台')||document.querySelector('#story')?.innerText.includes('格式不完整'));
  const rows=await raw(),last=rows.filter(m=>m.dateSceneSessionId===s2).at(-1);assert.equal(last.text,'“书在柜台，我帮你拿。”');assert.equal(last.dateNarrationPairs,undefined);
  assert.equal(calls.length,prior+1);const wire=calls.at(-1).req.messages.map(m=>m.content).join('\n');
  assert.match(wire,/打烊前我来取落下的书/);assert.match(wire,/咖啡馆/);assert.match(wire,/共同确认的蓝色书签/);assert.doesNotMatch(wire,/紫色邮票|他收下紫色邮票/);
  assert.ok(!rows.some(m=>m.dateSceneSessionId===s2&&m.arrivalStart));const roleRows=page.locator('#story .p-ai').last();assert.equal(await roleRows.locator('.narration').count(),0);assert.match(await roleRows.innerText(),/书在柜台/);
  assert.doesNotMatch(await story.innerText(),/not a translation/);
  next=JSON.stringify({dateRounds:[{narration:'他从柜台下拿出书。',narrationEn:'He takes out the book.',dialogue:'是这一本吗？'}]});
  await page.locator('#dateInput').fill('我指向柜台。');await page.locator('#dateSend').tap();await waitText('是这一本吗？');
  const paired=(await raw()).filter(m=>m.dateSceneSessionId===s2).at(-1);assert.equal(paired.dateNarrationPairs[0].zh,'他从柜台下拿出书。');assert.equal(paired.dateNarrationPairs[0].en,'He takes out the book.');
  const narr=page.locator('#story .p-ai .narration').last();await narr.tap();assert.equal(await narr.innerText(),'He takes out the book.');
  next=JSON.stringify({dateRounds:[{narration:'',dialogue:''}]});await page.locator('#dateInput').fill('都说完了吗');await page.locator('#dateSend').tap();await waitText('格式不完整');assert.equal((await raw()).filter(m=>m.dateSceneSessionId===s2&&m.role==='assistant').length,2);
  await ctx.close();
 }finally{await browser?.close();await server.close();}
});
