import assert from 'node:assert/strict';
const {chromium,webkit}=await import(process.env.PLAYWRIGHT_PACKAGE||'playwright');
const apple=process.env.ENGINE==='webkit';
import {createServer} from 'vite';
const server=await createServer({server:{host:'127.0.0.1',port:Number(process.env.MEMORY_BUSINESS_PORT)||4486,strictPort:true},logLevel:'silent'});
await server.listen();
const browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined}));
try {
 const page=await browser.newPage({viewport:{width:390,height:844}});
 page.setDefaultTimeout(4200);
 const calls=[],errors=[];let invalidEvidence=false;
 page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
 page.on('dialog',d=>d.accept());
 await page.route('**/*',route=>{
   const u=new URL(route.request().url());
   if(u.pathname==='/v1/chat/completions'){
     calls.push(route.request().postDataJSON().messages);
     const user=calls.at(-1).at(-1).content;
     const isEpisode=user.startsWith('[{');
     const item=isEpisode?{category:'detail',importance:4,
       content:'我提到想喝奶茶，TA提议下次去看电影，我们约好但还没有去看。',
       evidence:[{n:1,quote:invalidEvidence?'不存在的证据':'想喝奶茶'},{n:2,quote:'下次去看电影'}]}:{category:'detail',importance:4,content:'已合并的旧记忆'};
     return route.fulfill({json:{choices:[{message:{content:JSON.stringify([item])}}]}});
   }
   return u.hostname==='127.0.0.1'?route.continue():route.abort();
 });
 const home='http://127.0.0.1:'+(process.env.MEMORY_BUSINESS_PORT||4486);
 await page.goto(home+'/diary/diary-v19-hidden-functions-v4.html');
 await page.evaluate(()=>{
   const put=(key,v)=>localStorage.setItem(key,JSON.stringify(v));
   put('ai_custom_characters',[{id:'a',name:'One',setting:'persona-A'},{id:'b',name:'Two'},{id:'c',accountId:'other',name:'Hidden'}]);
   put('chat_worldbooks_a',['w']);
   put('phone_worldbooks',[{id:'w',content:'book-A'},{id:'other',content:'private-book'}]);
   put('chat_history_a',[
     {mid:'x',role:'assistant',text:'message-A，我想喝奶茶',time:Date.parse('2026-12-22T08:00:00+08:00')},
     {id:'z',role:'user',text:'我们约下次去看电影',time:Date.parse('2026-12-22T08:02:00+08:00')},
     {id:'other-role',role:'user',sourceRoleId:'b',text:'cross-role-do-not-read'},
     {id:'other-account',role:'assistant',accountId:'foreign',text:'cross-account-do-not-read'}
   ]);
   put('chat_history_b',[{id:'y',role:'user',text:'message-B'}]);
   localStorage.phone_current_contact='a';
   put('api_settings',{apiKey:'test-only',baseUrl:location.origin+'/v1',model:'test'});
   put('maomao_diary_entries_v1',[{id:'entry',date:'2026-12-17',content:'hello'},{id:'foreign',accountId:'other',date:'2026-12-18',content:'hidden'}]);
 });
 const click=s=>page.click(s),wait=s=>page.waitForSelector(s);
 await page.evaluate(()=>{
   localStorage.chat_memories_a=JSON.stringify(['one','two','three','fixed'].map((content,i)=>({content,id:i,status:i===3?'fixed':'confirmed',category:'detail'})));
   localStorage.chat_memories_b=JSON.stringify([{id:'b',content:'secret-b'}]);
 });
 await page.goto(home+'/memory-space/memory-original-plus-v5.html');
 assert.match(await page.innerText('#memList'),/还没有整理成段的回忆/);
 assert.doesNotMatch(await page.innerText('#memList'),/message-A/);
 assert.equal(calls.length,0);
 const list=()=>page.evaluate(()=>PhoneStorage.getMemories('a'));
 const manage=async()=>{await click('.mao-index-trigger');await click('#manage>summary')};
 await manage();
 assert.doesNotMatch(await page.innerText('#library'),/secret-b/);
 await click('#addMemory');await page.fill('#modal textarea','manual');await page.selectOption('#modal select','纪念日');await click('#confirm');
 assert.equal((await list()).at(-1).category,'anniversary');
 await page.locator('[data-act=edit]').last().click();await page.fill('#modal textarea','changed');await click('#confirm');
 await page.reload();await manage();assert.match(await page.innerText('#library'),/changed/);
 assert.equal((await list()).find(e=>e.content==='changed').narrativeBeforeEdit,'manual');
 await page.locator('[data-act=edit]').last().click();await page.getByRole('button',{name:'查看／恢复修改前原文'}).click();assert.equal(await page.inputValue('#modal textarea'),'manual');await click('#cancel');
 assert.match(await page.innerText('#library'),/changed/);
 await page.locator('[data-act=delete]').last().click();await click('#cancel');assert.equal((await list()).length,5);
 await page.locator('[data-act=delete]').last().click();await click('#confirm');assert.equal((await list()).length,4);
 await click('[data-role=b]');assert.match(await page.innerText('#library'),/secret-b/);
 await click('[data-role=a]');await click('.mao-index-trigger');await click('#phoneTheme>.top-nav .nav-text:last-child');
 const section=async id=>page.locator('#'+id).evaluate(e=>e.closest('details').open=true);
 await section('turnMemory');
 assert.equal(await page.getAttribute('#turnMemory','aria-pressed'),'false');
 await click('#turnMemory');await click('#cancel');assert.equal(await page.getAttribute('#turnMemory','aria-pressed'),'false');
 await click('#turnMemory');await click('#confirm');assert.equal(await page.getAttribute('#turnMemory','aria-pressed'),'true');
 assert.equal(await page.evaluate(()=>localStorage.getItem('chat_turn_memory_optin_v1_b')),null);
 await click('#turnMemory');assert.equal(await page.getAttribute('#turnMemory','aria-pressed'),'false');
 await section('batchBtn');await click('#batchBtn');await click('#cancel');assert.equal(calls.length,0);
 invalidEvidence=true;
 await click('#batchBtn');await click('#confirm');
 await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('整理失败'));
 assert.equal((await list()).length,4);
 assert.equal(await page.evaluate(()=>localStorage.getItem('chat_summary_processed_a')),null);
 invalidEvidence=false;
 await click('#batchBtn');await click('#confirm');
 await page.waitForFunction(()=>localStorage.chat_summary_processed_a==='4');
 assert.ok(JSON.stringify(calls).includes('message-A'));assert.doesNotMatch(JSON.stringify(calls),/message-B|cross-role-do-not-read|cross-account-do-not-read/);
 const episode=(await list()).find(e=>e.episode);
 assert.equal(episode.status,'pending');
 assert.equal(episode.episodeAt,'2026-12-22T00:00:00.000Z');
 assert.deepEqual(episode.evidence.map(e=>e.id),['x','z']);
 const payload=JSON.parse(calls.at(-1).at(-1).content);
 assert.deepEqual(payload.map(e=>e.speaker),['角色','用户']);
 assert.match(calls.at(-1).filter(e=>e.role==='system').map(e=>e.content).join(' '),/我=角色（assistant），不是用户/);
 assert.match(episode.content,/我提到想喝奶茶，TA提议下次去看电影/);
 await section('merge');await click('#merge');await click('#confirm');
 await page.waitForFunction(()=>PhoneStorage.getMemories('a').some(e=>e.source==='ai-merge'));
 assert.equal((await list()).length,3);assert.equal((await list())[0].content,'fixed');
 assert.equal((await list()).find(e=>e.source==='ai-merge').mergedFrom.length,3);
 await page.reload();
 assert.match(await page.innerText('#memList'),/TA提议下次去看电影/);
 await page.locator('.mao-record-trigger').first().click();await page.getByRole('button',{name:/编辑／修正人称/}).click();assert.match(await page.inputValue('#modal textarea'),/我提到想喝奶茶/);await click('#cancel');
 assert.doesNotMatch(await page.innerText('#memList'),/message-A/);
 await click('[data-role=b]');
 assert.doesNotMatch(await page.innerText('#memList'),/奶茶/);
 const savedBefore=await page.evaluate(()=>[localStorage.getItem('chat_memories_a'),localStorage.getItem('chat_memories_b')]);const priorCalls=calls.length;
 await page.goto(home+'/memory-space/memory-original-plus-v5.html?id=deleted-role');
 assert.match(await page.innerText('#memList'),/此角色的档案不可用/);
 assert.equal(await page.locator('.avatar-strip [data-role].active').count(),0);
 assert.equal(await page.locator('#turnMemory').isDisabled(),true);
 await manage();assert.match(await page.innerText('#library'),/暂无长期记忆/);
 assert.doesNotMatch(await page.innerText('#library'),/secret-b|奶茶/);
 assert.equal(await page.locator('#addMemory').isDisabled(),true);
 await click('[data-role=b]');assert.match(await page.innerText('#library'),/secret-b/);
 assert.deepEqual(await page.locator('.avatar-strip [data-role].active').evaluateAll(nodes=>nodes.map(el=>el.dataset.role)),['b']);
 assert.equal(await page.locator('#addMemory').isDisabled(),false);
 assert.deepEqual(await page.evaluate(()=>[localStorage.getItem('chat_memories_a'),localStorage.getItem('chat_memories_b')]),savedBefore);
 assert.equal(calls.length,priorCalls);
 console.log('PASS scoped memory CRUD, category, reload, summary, merge and fixed protection');
 assert.deepEqual(errors,[]);
} finally {await browser.close();await server.close()}
