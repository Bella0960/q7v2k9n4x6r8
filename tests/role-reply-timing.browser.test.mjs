import assert from 'node:assert/strict';
import {withChatExt} from './helpers/r8-chat-ext.mjs';
const engine=process.env.ENGINE||'chromium';
const opts={engine,authenticatedFixture:true,characters:[{id:'A',name:'甲',persona:'甲'},{id:'B',name:'乙',persona:'乙'}],defaultTextSnow:false};
const history=(p,id='A')=>p.evaluate(id=>JSON.parse(localStorage['chat_history_'+id]||'[]'),id);
const wait=(p,fn,arg)=>p.waitForFunction(fn,arg,{timeout:12000});
const pending=(rows)=>rows.filter(m=>m.replyBatchV1 && !m.recalled && !m.hiddenInV21 && m.type==='text' && !m.deleted);
const textRows=rows=>rows.filter(m=>m.role==='assistant'&&(!m.type||m.type==='text'));
async function pick(p,value){
 // Test a settings change after the preceding chat action has finished rendering.
 await p.waitForFunction(()=>!MaoV21Chat.isBusy(MaoV21Chat.current()?.id));
 await p.locator('#p-chat .chat-head button').last().click();
 const settings=p.locator('#p-chatSettings.active'),row=settings.locator('.setting-row').filter({hasText:'回复时机'});
 for(const label of ['设置目录','消息偏好']){
   const head=settings.locator('.folder-head').filter({hasText:label}).first();
   if(!await head.evaluate(h=>h.parentElement.classList.contains('open')))await head.click();
 }
 // Both original nested drawers animate their grid rows. A locator can have a stable box while the
 // clipped ancestor and scroll target still move. Click the real button after its ancestors settle.
 await row.evaluate(async el=>{
   await new Promise(requestAnimationFrame);
   const active=document.getAnimations().filter(a=>a.playState==='running' &&
     a.effect?.target instanceof Element && a.effect.target.contains(el) && Number.isFinite(a.effect.getComputedTiming().endTime));
   await Promise.all(active.map(a=>a.finished.catch(()=>{})));
 });
 await row.scrollIntoViewIfNeeded();
 await row.click();await p.locator('#overlay.active .setting-row').filter({hasText:value}).click();
 assert.ok((await row.innerText()).includes(value));await settings.locator('.nav button').first().click();
 await p.locator('#p-chat.active').waitFor();
}
const gen=p=>p.locator('#p-chat .composer button.gen').click();
await withChatExt({...opts,extraSeed:{v21_chat_settings_A:{contextCount:'10 条',autoChat:true,followUp:true}},responses:Array.from({length:35},(_,i)=>'测试答复'+i+'。')},async({page,send,requests,context,server})=>{
 // Initial/default behavior and original settings/control locations.
 await send('即时默认');await wait(page,()=>JSON.parse(localStorage.chat_history_A).some(m=>m.role==='assistant'));
 assert.equal(requests.length,1);
 await pick(page,'手动续写');
 for(let i=0;i<12;i++){await send('待回答第'+i+'句');await wait(page,i=>JSON.parse(localStorage.chat_history_A).some(m=>m.text==='待回答第'+i+'句'),i);}
 await page.waitForTimeout(1750);assert.equal(requests.length,1);assert.equal(pending(await history(page)).length,12);
 await page.reload({waitUntil:'domcontentloaded'});await page.locator('#p-chat.active').waitFor();
 assert.equal(pending(await history(page)).length,12);
 await gen(page);await wait(page,()=>!JSON.parse(localStorage.chat_history_A).some(m=>m.replyBatchV1));assert.equal(requests.length,2);
 const bundle=requests.at(-1).body.messages.at(-1);assert.equal(bundle.role,'user');
 assert.deepEqual(bundle.content.split('\n\n'),Array.from({length:12},(_,i)=>'待回答第'+i+'句'));
 await gen(page);await wait(page,()=>JSON.parse(localStorage.chat_history_A).filter(m=>m.role==='assistant').length>=3);assert.equal(requests.length,3);
 for(const count of [2,3,4,5]){
   await pick(page,'累计 '+count+' 条');const initial=requests.length;
   for(let i=0;i<count;i++){await send('累计'+count+'-'+i);await wait(page,v=>JSON.parse(localStorage.chat_history_A).some(m=>m.text===v),'累计'+count+'-'+i);if(i<count-1)assert.equal(requests.length,initial);}
   await wait(page,()=>!JSON.parse(localStorage.chat_history_A).some(m=>m.replyBatchV1));assert.equal(requests.length,initial+1);
 }
 await pick(page,'累计 4 条');let before=requests.length;
 await send('提前回复');await wait(page,()=>JSON.parse(localStorage.chat_history_A).some(m=>m.replyBatchV1));await gen(page);
 await wait(page,()=>!JSON.parse(localStorage.chat_history_A).some(m=>m.replyBatchV1));assert.equal(requests.length,before+1);
 await pick(page,'手动续写');await send('切换前的积压');await wait(page,()=>JSON.parse(localStorage.chat_history_A).some(m=>m.replyBatchV1));
 before=requests.length;await pick(page,'每条回复');assert.equal(requests.length,before);
 await send('切回即时的本条');await wait(page,()=>!JSON.parse(localStorage.chat_history_A).some(m=>m.replyBatchV1));
 assert.equal(requests.length,before+1);assert.match(requests.at(-1).body.messages.at(-1).content,/切换前的积压\n\n切回即时的本条/);
 await pick(page,'手动续写');await send('只有甲的待回复');await wait(page,()=>JSON.parse(localStorage.chat_history_A).some(m=>m.replyBatchV1));
 const urlB=new URL(page.url());urlB.search=new URLSearchParams({chat:'B',name:'乙',type:'role'});await page.goto(urlB.href);await page.locator('#p-chat.active').waitFor();
 await send('这是乙的消息');await wait(page,()=>JSON.parse(localStorage.chat_history_B).some(m=>m.role==='assistant'));
 assert.equal(requests.at(-1).body.messages.some(x=>String(x.content).includes('只有甲的待回复')),false);assert.equal(pending(await history(page)).length,1);
 console.log(engine,'PASS actual settings, immediate, manual 12/0 requests, refresh, whole bundle above context count, GEN, all 2–5 thresholds, early GEN, mode change, role isolation');
});
let fail=true, holdNext=false, release;
await withChatExt({...opts,extraSeed:{v21_chat_settings_A:{replyTiming:'手动续写'}},responses:['重试已答。','并发已答。','新的回复。'],onRequest:async({route})=>{
 if(fail){fail=false;await route.fulfill({status:500,headers:{'Access-Control-Allow-Origin':'*','Content-Type':'application/json'},body:'{"error":{"message":"synthetic error"}}'});return true;}
 if(holdNext){holdNext=false;await new Promise(resolve=>{release=resolve;});}return false;
}},async({page,send,requests})=>{
 for(const x of ['失败保留一','失败保留二'])await send(x);await gen(page);
 await wait(page,()=>JSON.parse(localStorage.chat_history_A).some(m=>m.sendFailed));
 let rows=await history(page);assert.equal(pending(rows).length,2);assert.equal(requests.length,1);
 await page.locator('#overlay.active button').filter({hasText:'RETRY'}).click();
 await wait(page,()=>!JSON.parse(localStorage.chat_history_A).some(m=>m.replyBatchV1));
 assert.equal(requests.length,2);rows=await history(page);assert.equal(rows.filter(m=>m.role==='user').length,2);assert.ok(!rows.some(m=>m.sendFailed));
 await send('请求中的旧句');await wait(page,()=>JSON.parse(localStorage.chat_history_A).some(m=>m.replyBatchV1));holdNext=true;await gen(page);
 for(let i=0;!release&&i<100;i++)await page.waitForTimeout(20);assert.ok(release);
 await page.locator('#messageInput').fill('请求中另发的新句');await page.locator('#p-chat .composer button.send').click();
 await wait(page,()=>JSON.parse(localStorage.chat_history_A).some(m=>m.text==='请求中另发的新句'));release();
 await wait(page,()=>JSON.parse(localStorage.chat_history_A).filter(m=>m.replyBatchV1).length===1);
 assert.deepEqual(pending(await history(page)).map(m=>m.text),['请求中另发的新句']);assert.equal(requests.length,3);
 await gen(page);await wait(page,()=>!JSON.parse(localStorage.chat_history_A).some(m=>m.replyBatchV1));assert.equal(requests.length,4);
 console.log(engine,'PASS failed GEN preserves all; retry commits only once; in-flight input remains pending');
});
// Deletions/recalls and other explicit user commands do not accidentally consume the backlog.
await withChatExt({...opts,extraSeed:{v21_chat_settings_A:{replyTiming:'累计 2 条'}},responses:['由两条组成。']},async({page,send,requests})=>{
 await send('撤回的第一条');await wait(page,()=>JSON.parse(localStorage.chat_history_A).some(m=>m.replyBatchV1));
 const mid=(await history(page)).at(-1).mid;
 await page.evaluate(mid=>MaoV21Chat.recallMessage(mid),mid);
 await send('保留的一条');await wait(page,()=>JSON.parse(localStorage.chat_history_A).some(m=>m.replyBatchV1));
 assert.equal(requests.length,0);await send('保留的第二条');await wait(page,()=>JSON.parse(localStorage.chat_history_A).some(m=>m.role==='assistant'));
 assert.equal(requests.length,1);assert.equal(requests[0].body.messages.at(-1).content,'保留的一条\n\n保留的第二条');
 await pick(page,'手动续写');await send('与来电无关');await send('给我打电话');
 await wait(page,()=>JSON.parse(localStorage.chat_history_A).some(m=>m.inviteId && m.text==='[通话邀请]'));
 assert.equal(requests.length,1);assert.deepEqual(pending(await history(page)).map(m=>m.text),['与来电无关']);
 console.log(engine,'PASS recalled user text excluded; original direct call preserved, queue intact');
});
// Two tabs race GEN: same source bundle is consumed only once. Independent scoped accounts never read it.
await withChatExt({...opts,extraSeed:{v21_chat_settings_A:{replyTiming:'手动续写'}},responses:['并发只答一次。']},async({page,send,requests,context,server})=>{
 await send('甲账号的私有待答');await wait(page,()=>JSON.parse(localStorage.chat_history_A).some(m=>m.replyBatchV1));
 const tab=await context.newPage();await tab.goto(page.url());await tab.locator('#p-chat.active').waitFor();
 await Promise.all([page.evaluate(()=>MaoV21Chat.generate()),tab.evaluate(()=>MaoV21Chat.generate())]);
 assert.equal(requests.length,1);assert.equal(textRows(await history(page)).length,1);
 await tab.close();await send('只留在甲账号');await wait(page,()=>JSON.parse(localStorage.chat_history_A).some(m=>m.replyBatchV1));
 const alt='MAO-OTHERUSER00001', ready=()=>page.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready===true);
 const acct=async route=>route.fulfill({json:{ok:true,account:{id:alt,role:'user',status:'active'}}});
 const docMatch=url=>url.origin===server.origin && url.pathname==='/chat/v21/r21.html';
 const doc=async route=>{
   const r=await route.fetch();const html=(await r.text()).replace(/<head>/i,'$&<meta name="mao-account-id" content="'+alt+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"><'+'/script>');
   await route.fulfill({response:r,body:html});
 };
 await context.route('**/api/accounts/me',acct);await context.route(docMatch,doc);await page.reload({waitUntil:'domcontentloaded'});await ready();
 const isolated=await page.evaluate(()=>[window.__MAO_ACCOUNT_SCOPE__.accountId,localStorage.chat_history_A||'',localStorage.v21_chat_settings_A||'']);
 assert.equal(isolated[0],alt);assert.ok(!isolated[1].includes('只留在甲账号'));assert.ok(!isolated[2].includes('手动续写'));
 await context.unroute(docMatch,doc);await context.unroute('**/api/accounts/me',acct);await page.reload({waitUntil:'domcontentloaded'});await ready();
 assert.deepEqual(pending(await history(page)).map(m=>m.text),['只留在甲账号']);assert.equal(requests.length,1);
 console.log(engine,'PASS competing GEN in two documents; independent account namespace and restored pending message');
});

let releaseClear;
await withChatExt({...opts,extraSeed:{v21_chat_settings_A:{replyTiming:'手动续写'}},responses:['不应落库的过期回复。'],
  onRequest:async()=>{await new Promise(resolve=>{releaseClear=resolve;});return false;}},async({page,send,requests})=>{
  await send('会在回复前被清除');await gen(page);
  for(let i=0;!releaseClear&&i<120;i++)await page.waitForTimeout(20);
  assert.ok(releaseClear);await page.evaluate(async()=>{
    const rows=JSON.parse(localStorage.chat_history_A);
    const r=await ChatHistoryAtomic.replaceIfUnchanged('A',rows,[]);if(!r.ok)throw Error('clear failed');
  });releaseClear();
  await wait(page,()=>!MaoV21Chat.isBusy('A'));assert.deepEqual(await history(page),[]);assert.equal(requests.length,1);
  console.log(engine,'PASS cleared conversation not resurrected by late response');
});
await withChatExt({...opts,extraSeed:{v21_chat_settings_A:{replyTiming:'手动续写'}},responses:['恢复容量后一起回答。']},async({page,send,requests})=>{
  await send('容量检查第一句');await send('容量检查第二句');await wait(page,()=>JSON.parse(localStorage.chat_history_A).filter(m=>m.replyBatchV1).length===2);
  // Simulate a provider with too little room; exercise the real fitChatMessages trim and error path.
  await page.evaluate(()=>{const ctx=PhoneContext;window.savedFinalCheck=ctx.checkFinalMessages;
    ctx.checkFinalMessages=()=>({ok:false,code:'FINAL_PAYLOAD_BUDGET'});});
  await gen(page);await wait(page,()=>JSON.parse(localStorage.chat_history_A).some(m=>m.sendFailed));
  assert.equal(requests.length,0);assert.equal(pending(await history(page)).length,2);
  await page.evaluate(()=>{PhoneContext.checkFinalMessages=window.savedFinalCheck;window.closeOverlay?.();});
  await gen(page);await wait(page,()=>!JSON.parse(localStorage.chat_history_A).some(m=>m.replyBatchV1));
  assert.equal(requests.length,1);assert.equal(requests[0].body.messages.at(-1).content,'容量检查第一句\n\n容量检查第二句');
  console.log(engine,'PASS oversized bundle never silently dropped or sent partially');
});
