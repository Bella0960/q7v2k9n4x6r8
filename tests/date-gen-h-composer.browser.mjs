// h-aligned GEN layout while keeping formal candidate generation/explicit send.
import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit';
const server=await startPwaBuiltServer({root:'dist'});
const browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
try {
 const context=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
 const state={gen:0,send:0,held:null,heldSend:null,holdNext:true,holdNextSend:true,requests:[]};
 const model='https://mock-maomao.test/v1';
 await context.route(model+'/**',async route=>{
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}});
  const body=route.request().postDataJSON(), gen=body.messages.some(m=>String(m.content).includes('用户回复建议器'));
  const n=gen?++state.gen:++state.send;
  state.requests.push({gen,body});
  if(gen&&state.holdNext){state.holdNext=false;await new Promise(r=>{state.held=r});state.held=null;}
  if(!gen&&state.holdNextSend){state.holdNextSend=false;await new Promise(r=>{state.heldSend=r});state.heldSend=null;}
  if(!gen&&n===2)return route.fulfill({status:502,headers:{'Access-Control-Allow-Origin':'*','Content-Type':'application/json'},body:'{"error":{"message":"synthetic retry"}}'}).catch(()=>{});
  const content=gen?(n===4?JSON.stringify({options:[{style:'临时测试文风',text:'候选 '+n+' 旧格式'}]}):JSON.stringify({options:[
   {action:'候选 '+n+' 第一行',dialogue:'第二行的本地验证'},
   {action:'候选 '+n+' 只做动作',dialogue:''},
   {action:'',dialogue:'候选 '+n+' 只说台词'}
  ]})):'仅用于本地的角色正式回复。';
  return route.fulfill({status:200,headers:{'Access-Control-Allow-Origin':'*','Content-Type':'text/event-stream'},body:'data: '+JSON.stringify({choices:[{delta:{content},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n'}).catch(()=>{});
 });
 await context.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-TESTTESTTEST0001',role:'user',status:'active'}}}));
 await context.addInitScript(({model})=>{
  if(localStorage.getItem('__date_gen_h_seed'))return;
  localStorage.setItem('__date_gen_h_seed','1');
  localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'role_a',name:'测试甲',persona:'合成角色甲'},{id:'role_b',name:'测试乙',persona:'合成角色乙'}]));
  localStorage.setItem('api_profiles_v1',JSON.stringify([{id:'mock',name:'mock',provider:'custom',baseUrl:model,apiKey:'synthetic-gen-key',model:'mock'}]));
  localStorage.setItem('api_active_profile','mock');
  // Keep a populated, scrollable scene behind GEN so the real flex constraint
  // can never clip the third short card or the signed regeneration action.
  const oldScene=[
   ['落雪擦过窗角，他把温热的杯子推近一点。','先暖暖手吧。'],
   ['雪光透过水汽，杯沿响起一声轻碰；他抬眼等你坐下。','你今天过来，路上好走吗？'],
   ['窗外的路灯随着归家的脚步一盏盏亮起，他的指尖松了松。','不赶时间的话，再坐一会儿。'],
   ['桌上的围巾还带着寒气；他说完便把视线从窗外收回来。','我送你到巷口，好吗？']
  ];
  localStorage.setItem('chat_history_role_a',JSON.stringify([{mid:'seeded-scene',role:'assistant',mode:'date',time:1766409300000,text:oldScene.map(([n,d])=>n+'\n\n“'+d+'”').join('\n\n')}]));

  localStorage.setItem('api_settings',JSON.stringify({apiKey:'synthetic-gen-key',model:'mock',baseUrl:model}));
  localStorage.setItem('date_writing_opts',JSON.stringify({replyStyles:[{id:'voice_a',name:'临时测试文风',prompt:'本地合成文风约束',selected:true}]}));
 },{model});
 const page=await context.newPage();page.setDefaultTimeout(11000);
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 const sleep=t=>new Promise(r=>setTimeout(r,t));
 const wait=async predicate=>{for(let i=0;i<100&&!predicate();i++)await sleep(40);assert.ok(predicate());};
 const go=async id=>{await page.goto(server.origin+'/chat/date/date.html?id='+id);await page.locator('#dateInput').waitFor();await page.waitForFunction(()=>document.querySelector('#story').textContent.trim().length>0);};
 const gen=page.locator('#replyOptionsBtn'),panel=page.locator('#replySuggestionsPanel'),input=page.locator('#dateInput'),regen=page.locator('#refreshReplyOptions');
 const cards=panel.locator('button.reply-suggestion-card'); const card=cards.first();
 const draft='正在写的草稿，不可自动丢掉\n这段也要原样保留。';
 const history=id=>page.evaluate(id=>JSON.parse(localStorage.getItem('chat_history_'+id)||'[]'),id);
 const own=id=>history(id).then(rows=>rows.filter(row=>row.role==='user'&&row.mode==='date'));
 await go('role_a');await input.fill(draft);
 await gen.tap();await panel.waitFor({state:'visible'});await wait(()=>!!state.held);
 assert.equal(await gen.getAttribute('aria-expanded'),'true');
 await gen.tap();await panel.waitFor({state:'hidden'});assert.equal(await input.inputValue(),draft);
 await gen.tap();await panel.waitFor({state:'visible'});assert.equal(state.gen,1);
 state.held();await card.waitFor();assert.equal(await input.inputValue(),draft);assert.equal(state.send,0);
 assert.equal(await cards.count(),3);
 assert.equal(await cards.nth(0).locator('.reply-suggestion-text').textContent(),'候选 1 第一行\n“第二行的本地验证”');
 assert.equal(await cards.nth(1).locator('.reply-suggestion-text').textContent(),'候选 1 只做动作');
 assert.equal(await cards.nth(2).locator('.reply-suggestion-text').textContent(),'“候选 1 只说台词”');
 assert.ok(state.requests[0].body.messages.some(m=>m.content.includes('本地合成文风约束')&&m.content.includes('第一项动作和台词')));
 assert.equal(await panel.locator('.reply-suggestion-actions').count(),0);
 assert.ok(await panel.evaluate(el=>el.nextElementSibling.matches('.composer-tip')&&el.nextElementSibling.nextElementSibling.id==='dateForm'));
 const metrics=await card.evaluate(el=>({border:getComputedStyle(el).borderTopStyle, radius:getComputedStyle(el).borderRadius,
  white:getComputedStyle(el.querySelector('.reply-suggestion-text')).whiteSpace,gap:getComputedStyle(el.closest('#replySuggestionsPanel')).marginBottom}));
 assert.deepEqual(metrics,{border:'dashed',radius:'2px',white:'pre-wrap',gap:'2px'});
 assert.equal(await regen.textContent(),'[ REGEN ]');
 assert.match(await regen.evaluate(el=>getComputedStyle(el).alignSelf),/^(?:flex|flow)-end$/);
 // A locator can auto-scroll to a clipped off-screen button. Use painted bounds
 // and original hit target to match the reference, with no scroll before REGEN.
 const painted = await panel.evaluate(el=>{
   const last=el.querySelector('.reply-suggestion-card:last-child');
   const button=el.querySelector('#refreshReplyOptions'), p=el.getBoundingClientRect(), b=button.getBoundingClientRect();
   const hit=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2);
   return {visible:b.top>=p.top-1&&b.bottom<=p.bottom+1&&b.bottom<=innerHeight,hit:hit===button||button.contains(hit),
    lastVisible:last.getBoundingClientRect().bottom<=el.querySelector('#replySuggestionsList').getBoundingClientRect().bottom+1};
 });
 assert.deepEqual(painted,{visible:true,hit:true,lastVisible:true},'three normal cards and REGEN must be reachable without scrolling');

 assert.equal(await panel.locator('#closeReplyOptions,.reply-suggestions-head').count(),0);
 await input.focus();await input.press('Escape');await panel.waitFor({state:'hidden'});assert.equal(await input.inputValue(),draft);
 await gen.tap();await card.waitFor();assert.equal(state.gen,1);
 await page.locator('.composer-tip span').evaluate(el=>{
   const fire=(type,x)=>el.dispatchEvent(new PointerEvent(type,{bubbles:true,isPrimary:true,button:0,pointerId:7,clientX:x,clientY:3}));
   fire('pointerdown',2);fire('pointermove',22);fire('pointerup',22);el.click();
 });
 assert.equal(await panel.isVisible(),true,'a drag or text selection must not dismiss GEN');
 await page.locator('.composer-tip span').tap();await panel.waitFor({state:'hidden'});assert.equal(state.gen,1);assert.equal(await input.inputValue(),draft);
 await gen.tap();await regen.tap();await wait(()=>state.gen===2);
 await page.waitForFunction(() => document.querySelector('#replySuggestionsList .reply-suggestion-text')?.textContent.includes('候选 2 第一行'));
 await card.tap();await panel.waitFor({state:'hidden'});await wait(()=>state.send===1&&!!state.heldSend);
 // A second activation of the old card while this asynchronous turn is pending cannot queue it twice.
 await card.dispatchEvent('click');
 assert.equal(await input.inputValue(),draft);
 assert.equal(state.gen,2);assert.equal(state.send,1);
 assert.deepEqual((await own('role_a')).map(row=>row.text),['候选 2 第一行\n“第二行的本地验证”']);
 assert.equal(await page.locator('#story .msg-block.p-you .narration').last().textContent(),'候选 2 第一行');
 assert.equal(await page.locator('#story .msg-block.p-you .dialogue .text').last().textContent(),'“第二行的本地验证”');
 state.heldSend();await page.waitForFunction(()=>!document.querySelector('#dateSend').disabled);

 await gen.tap();await wait(()=>state.gen===3);await cards.nth(1).waitFor();
 await cards.nth(1).click();await wait(()=>state.send===2);
 await page.waitForFunction(()=>!document.querySelector('#dateSend').disabled);
 await page.getByText(/候选已发送，角色还没回复/).waitFor();
 const beforeRetry=await own('role_a');
 assert.equal(beforeRetry.at(-1).text,'* 候选 3 只做动作');
 assert.equal(await page.locator('#story .msg-block.p-you').last().locator('.v10-narration > .narration').textContent(),'候选 3 只做动作');
 assert.equal(await page.locator('#story .msg-block.p-you').last().locator('.v10-dialogue').count(),0);
 assert.equal(await input.inputValue(),draft);

 // Retry after reload from the existing drawer, never resend the persisted user row.
 await go('role_a');await input.fill(draft);
 await page.keyboard.press('Alt+ArrowRight');
 const drawer=page.locator('#drawer[aria-hidden=false]');await drawer.waitFor();
 await drawer.locator('details.major').first().locator(':scope > summary').tap();
 await drawer.locator('#continueBtn').tap();await wait(()=>state.send===3);
 await drawer.locator('#closeDrawer').tap();
 await page.waitForFunction(()=>!document.querySelector('#dateSend').disabled);
 assert.deepEqual(await own('role_a'),beforeRetry);
 const outgoing=state.requests.filter(r=>!r.gen).map(r=>r.body.messages.at(-1).content);
 assert.deepEqual(outgoing,['候选 2 第一行\n“第二行的本地验证”','* 候选 3 只做动作','* 候选 3 只做动作']);
 assert.equal(await input.inputValue(),draft);
 await page.locator('#dateSend').tap();await wait(()=>state.send===4);
 assert.equal((await own('role_a')).at(-1).text,draft);
 assert.equal(await input.inputValue(),'');
 await page.waitForFunction(()=>!document.querySelector('#dateSend').disabled);

 state.holdNext=true;await gen.tap();await wait(()=>state.gen===4&&!!state.held);
 await go('role_b');await input.fill('乙的独立草稿');state.held?.();await sleep(150);
 assert.equal(await panel.isVisible(),false);assert.equal(await input.inputValue(),'乙的独立草稿');
 await gen.tap();await wait(()=>state.gen===5);await cards.nth(2).waitFor();
 await cards.nth(2).tap();await wait(()=>state.send===5);
 await page.waitForFunction(()=>!document.querySelector('#dateSend').disabled);
 assert.deepEqual((await own('role_b')).map(row=>row.text),['“候选 5 只说台词”']);
 assert.equal((await own('role_a')).length,3);
 assert.equal(await input.inputValue(),'乙的独立草稿');
 assert.equal(state.requests.filter(r=>!r.gen).at(-1).body.messages.at(-1).content,'“候选 5 只说台词”');
 assert.deepEqual(errors,[]);
 console.log('PASS h layout, single/direct GEN card send, draft isolation, REG/blank, exact persisted retry, manual SEND and role isolation '+(apple?'WebKit':'Chromium'));
}finally {await browser.close();await server.close();}
