import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
for(const [name,engine] of Object.entries({chromium,webkit}))test('original date drawer ends, reviews and confirms only explicit memories: '+name,{timeout:150000},async()=>{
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
  await seed();const old=await raw();await route();await waitText('银色风筝');
  await page.evaluate(()=>{localStorage.setItem('chat_memories_role_a',JSON.stringify([{id:'old-m',content:'原来就有的事实',category:'plot',status:'fixed',source:'manual',sourceRoleId:'role_a',reinforcementCount:6}]));});
  const before=await mem(),a=await openNew('同一间书店');await send('第一篇放下了蓝色书签','他记下了书名。');
  const rowsA=(await raw()).filter(x=>x.dateSceneSessionId===a);assert.ok(rowsA.length>=2);
  assert.ok(rowsA.every(x=>x.dateStoryMemoryScope==='story-only'&&x.ownerAccountId==='MAO-AAAAAAAAAAAA'&&x.sourceRoleId==='role_a'));
  assert.deepEqual((await raw()).slice(0,old.length),old);
  const callsBefore=calls.length;let r=await review();await r.getByText('你：第一篇放下了蓝色书签').waitFor();assert.doesNotMatch(await r.innerText(),/银色风筝/);
  await r.locator('#dateStoryFinish').tap();await r.locator('#dateStoryResume').waitFor();assert.deepEqual(await mem(),before);assert.equal(calls.length,callsBefore);
  const afterBody=await raw();await page.reload();await route();r=await review();await r.locator('#dateStoryResume').waitFor();assert.equal(await page.locator('#dateInput').getAttribute('readonly')!==null,true);
  assert.deepEqual(await raw(),afterBody);assert.equal(calls.length,callsBefore);
  const downloaded=page.waitForEvent('download');await (await actions()).locator('#exportBtn').tap();
  const file=await downloaded;assert.match(await readFile(await file.path(),'utf8'),/蓝色书签/);assert.deepEqual(await raw(),afterBody);
  const f=await factForm(r),field=f.locator('textarea'),submit=f.getByRole('button',{name:'确认记住'});
  await field.fill('原来就有的事实');await submit.tap();await r.getByText('已有相同的记忆条目，保留原来的状态。').waitFor();assert.deepEqual(await mem(),before);
  await field.fill('我明确确认：那本书用了蓝色书签。');await submit.tap();await r.getByText('已确认：只有这条事实写入了角色记忆。').waitFor();
  const list=await mem(),created=list.find(x=>x.source==='date-story-confirmed');assert.equal(list.length,2);assert.deepEqual(list[0],before[0]);assert.equal(created.sourceDateStoryId,a);assert.equal(created.status,'confirmed');assert.equal(created.sourceRoleId,'role_a');assert.equal(created.ownerAccountId,'MAO-AAAAAAAAAAAA');assert.equal(calls.length,callsBefore);assert.deepEqual(await raw(),afterBody);
  await r.locator('#dateStoryResume').tap();await r.locator('#dateStoryFinish').waitFor();await drawer.locator('#closeDrawer').tap();await send('现在继续原来这篇','他把书放回架上。');
  assert.match(JSON.stringify(calls.at(-1).req.messages),/那本书用了蓝色书签/);
  const b=await openNew('同一间书店');assert.notEqual(a,b);r=await review();await factForm(r);assert.equal(await r.locator('#dateStoryFactList button').count(),0);
  await r.locator('#dateStoryFinish').tap();await r.locator('#dateStoryResume').waitFor();assert.deepEqual(await mem(),list);
  await goto('role_a','&story='+a);await route();r=await review();await factForm(r);await r.getByRole('button',{name:'撤销记住'}).tap();await r.getByText('这条事实已撤销，剧情原文保留。').waitFor();assert.deepEqual(await mem(),before);
  await field.fill('第二个手动事实');await submit.tap();await r.getByText('已确认：只有这条事实写入了角色记忆。').waitFor();
  await page.evaluate(()=>{const m=JSON.parse(localStorage.chat_memories_role_a);m.at(-1).content='用户已在记忆空间编辑';localStorage.chat_memories_role_a=JSON.stringify(m);});
  await r.getByRole('button',{name:'撤销记住'}).tap();await r.getByText('记忆已被修改，原记录保留。').waitFor();assert.equal((await mem()).at(-1).content,'用户已在记忆空间编辑');
  // Refuse to reinitialize a damaged memory library or implicitly adopt another role's fact.
  const preserved=await mem();await page.evaluate(()=>localStorage.setItem('chat_memories_role_a','not-json'));await field.fill('不要覆盖旧记录');await submit.tap();
  await r.getByText('角色记忆暂不可读，未更改。').waitFor();assert.equal(await page.evaluate(()=>localStorage.getItem('chat_memories_role_a')),'not-json');
  await page.evaluate(list=>localStorage.setItem('chat_memories_role_a',JSON.stringify(list)),preserved);
  // Re-open before a delayed reply resolves: ending the story invalidates that generation permanently.
  await drawer.locator('#closeDrawer').tap();held=new Promise(resolve=>unlock=resolve);next='结束前的迟到回复不得进入账本';
  const start=calls.length;await page.locator('#dateInput').fill('保持这一条已发出去的消息');await page.locator('#dateSend').tap();
  await page.waitForFunction(()=>JSON.parse(localStorage.chat_history_role_a).some(m=>m.text==='保持这一条已发出去的消息'));
  for(let i=0;i<100&&calls.length===start;i++)await page.waitForTimeout(30);assert.equal(calls.length,start+1);
  r=await review();await r.locator('#dateStoryFinish').tap();await r.locator('#dateStoryResume').waitFor();await r.locator('#dateStoryResume').tap();await r.locator('#dateStoryFinish').waitFor();
  unlock();held=null;await page.waitForTimeout(450);assert.ok(!(await raw()).some(m=>m.text==='结束前的迟到回复不得进入账本'));assert.equal(calls.length,start+1);
  // Capture no raw hidden preview or rows owned by another role in the recap.
  await page.evaluate(a=>{const rows=JSON.parse(localStorage.chat_history_role_a);for(const extra of [{hidden:true},{ownerAccountId:'MAO-BBBBBBBBBBBB'},{sourceRoleId:'role_b'},{visibility:'private'},{mode:'online'}])rows.push({role:'assistant',mode:'date',scene:'同一间书店',dateSceneSessionId:a,text:'不该显示的素材',time:Date.now(),...extra});localStorage.chat_history_role_a=JSON.stringify(rows);},a);
  await goto('role_a','&story='+a);await route();r=await review();assert.doesNotMatch(await r.locator('#dateStoryReviewRows').innerText(),/不该显示/);
  // The existing side-drawer controls still work on real historical meetings without adding story-only markers or rewriting their ledger.
  await goto('role_a','&story=visit-1');await route();const oldHistory=await raw();r=await review();await r.locator('#dateStoryFinish').tap();await r.locator('#dateStoryResume').waitFor();assert.deepEqual(await raw(),oldHistory);assert.deepEqual((await raw()).slice(0,old.length),old);
  // Recovery of old backup indexes never turns an already marked owned story into ordinary life.
  await page.evaluate(a=>localStorage.removeItem('date_story_index_v1_role_a|'+a),a);await goto('role_a','&story='+a);await route();
  await send('索引丢失后继续本篇','这仍然只属于这一篇。');
  assert.ok((await raw()).filter(m=>m.text==='索引丢失后继续本篇'||m.text==='这仍然只属于这一篇。').every(m=>m.dateStoryMemoryScope==='story-only'&&m.ownerAccountId==='MAO-AAAAAAAAAAAA'&&m.sourceRoleId==='role_a'));
  await goto('role_b','&story='+a);await waitText('不在当前角色');assert.equal(await page.locator('#dateStoryReview').isVisible(),false);
  account='MAO-BBBBBBBBBBBB';await seed();await goto('role_a','&story='+a);await waitText('不在当前角色');assert.equal((await mem()).length,0);assert.deepEqual(await raw(),old);
  assert.deepEqual(errors,[]);await ctx.close();
 }finally{await browser?.close();await server.close();}
});
