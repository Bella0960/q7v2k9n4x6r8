import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
for(const [name,engine] of Object.entries({chromium,webkit}))test('date archive keeps separate stories and only resumes this role/account: '+name,{timeout:150000},async()=>{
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
  await seed();const old=await raw();await route();await waitText('银色风筝');assert.doesNotMatch(await story.innerText(),/青铜画框/);
  const s1=await openNew('咖啡馆');assert.ok(s1.startsWith('story-'));assert.equal(await page.locator('html').getAttribute('data-date-visit-phase'),'not-started');assert.equal(calls.length,0);assert.deepEqual(await raw(),old);
  await send('第一段紫色邮票','他拿起紫色邮票。');assert.doesNotMatch(JSON.stringify(calls.at(-1)),/银色风筝|青铜画框/);
  const s1rows=(await raw()).filter(m=>m.dateSceneSessionId===s1);assert.ok(s1rows.length>=2);
  const s2=await openNew('咖啡馆');assert.notEqual(s1,s2);assert.equal(await page.locator('html').getAttribute('data-date-visit-phase'),'not-started');assert.doesNotMatch(await story.innerText(),/紫色邮票|风筝|画框/);
  await send('第二段白色陶杯','他端起白色陶杯。');assert.doesNotMatch(JSON.stringify(calls.at(-1)),/紫色邮票|银色风筝|青铜画框|仅在原线上对话/);
  await page.locator('#replyOptionsBtn').tap();await page.locator('#replySuggestionsList .reply-suggestion-card').first().waitFor();assert.ok(calls.at(-1).options);assert.doesNotMatch(JSON.stringify(calls.at(-1)),/紫色邮票|青铜画框/);await page.keyboard.press('Escape');
  await goto('role_a','&story='+encodeURIComponent(s1));await waitText('紫色邮票');assert.doesNotMatch(await story.innerText(),/白色陶杯/);
  next='他改写了这枚邮票。';const d=await actions();await d.locator('#rerollBtn').tap();await waitText(next);assert.doesNotMatch(JSON.stringify(calls.at(-1)),/白色陶杯|青铜画框/);
  const before=await raw();assert.deepEqual(before.slice(0,old.length),old);assert.ok(before.some(r=>r.dateSceneSessionId===s2&&r.text.includes('白色陶杯')));
  // Use the actual history menu to revisit an existing tagged visit, then the untagged archive.
  await goto('role_a','&story='+encodeURIComponent(s1));await route();const hist=await actions(),picker=hist.locator('#dateStoryPicker');await picker.locator('summary').tap();await picker.locator('button').first().waitFor();assert.equal(await picker.locator('button').count(),4);
  const archive=picker.locator('button').filter({hasText:'原有剧情'});assert.equal(await archive.count(),1);
  const expectedAt=page.waitForURL(u=>u.searchParams.get('story')!==s1);await archive.last().tap();await expectedAt;await route();await waitText('青铜画框');assert.doesNotMatch(await story.innerText(),/白色陶杯|紫色邮票/);
  await goto('role_a','&story='+s1);await route();held=new Promise(r=>unlock=r);next='过时的延迟回答';await page.locator('#dateInput').fill('稍晚才回的旧段');await page.locator('#dateSend').tap();await page.waitForFunction(()=>JSON.parse(localStorage.chat_history_role_a).some(m=>m.text==='稍晚才回的旧段'));
  const end=Date.now()+4000;while(!calls.some(c=>JSON.stringify(c.req.messages).includes('稍晚才回的旧段'))&&Date.now()<end)await new Promise(r=>setTimeout(r,30));assert.ok(calls.some(c=>JSON.stringify(c.req.messages).includes('稍晚才回的旧段')),'request was actually awaiting its held provider');
  const s3=await openNew('海边');unlock();held=null;await page.waitForTimeout(400);assert.equal(await page.locator('html').getAttribute('data-date-visit-phase'),'not-started');assert.doesNotMatch(await story.innerText(),/过时的延迟回答|白色陶杯|紫色邮票/);assert.ok(!(await raw()).some(m=>m.text==='过时的延迟回答'));
  // Returning without a story route resumes the last explicit selection; fresh story stays empty.
  await goto();await route();assert.equal(await page.locator('html').getAttribute('data-date-visit-phase'),'not-started');await openNew('另一幕');assert.ok(s3);
  await goto('role_b','&story='+s1);await waitText('不在当前角色');assert.doesNotMatch(await story.innerText(),/白色陶杯|紫色邮票/);
  account='MAO-BBBBBBBBBBBB';await seed();await goto('role_a','&story='+s1);await waitText('不在当前角色');assert.deepEqual(await raw(),old);
  account='MAO-AAAAAAAAAAAA';await goto('role_a','&story='+s2);await waitText('白色陶杯');assert.deepEqual((await raw()).slice(0,old.length),old);
  // Sparse full-ledger indexes must survive prepending a page or exporting.
  await page.evaluate(({s1,s2})=>{
   const rows=JSON.parse(localStorage.chat_history_role_a);for(let i=0;i<48;i++)for(const [id,label] of [[s1,'分页红笔'],[s2,'分页绿笔']])rows.push({role:'assistant',mode:'date',scene:'咖啡馆',dateSceneSessionId:id,text:label+String(i).padStart(2,'0'),time:Date.now()+i});localStorage.chat_history_role_a=JSON.stringify(rows);
  },{s1,s2});
  await goto('role_a','&story='+s1);await waitText('分页红笔47');assert.doesNotMatch(await story.innerText(),/分页绿笔|分页红笔00/);
  await story.evaluate(e=>{e.scrollTop=0;e.dispatchEvent(new Event('scroll'));});await waitText('分页红笔00');assert.doesNotMatch(await story.innerText(),/分页绿笔/);
  const panel=await actions(),download=page.waitForEvent('download');await panel.locator('#exportBtn').tap();const file=await download;
  const exported=await readFile(await file.path(),'utf8');assert.match(exported,/分页红笔00/);assert.match(exported,/分页红笔47/);assert.doesNotMatch(exported,/分页绿笔|白色陶杯|青铜画框|仅在原线上对话/);
  await ctx.close();
 }finally{await browser?.close();await server.close();}
});
