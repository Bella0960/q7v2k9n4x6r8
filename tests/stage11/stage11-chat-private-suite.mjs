// Ported Stage 11 browser regression suite. Run with STAGE11_BASE and optional STAGE11_OUT / STAGE11_BROWSER.
import { chromium } from 'playwright';
const BASE=process.env.STAGE11_BASE||'http://127.0.0.1:4188';
const EXE=process.env.STAGE11_BROWSER||undefined;
const ROLES=[
 {id:'r1',name:'林晚',persona:'自由插画师，温柔但嘴硬，养了一只白猫叫团子。',tone:'自然简短',replyBubbleMode:'single',createdAt:1},
 {id:'r2',name:'陈屿',persona:'船舶维修师，说话直接。',tone:'直爽',replyBubbleMode:'single',createdAt:2}
];
const results=[];
function check(name,ok,detail){results.push({name,ok:!!ok,detail});console.log((ok?'PASS ':'FAIL ')+name+(ok?'':' :: '+JSON.stringify(detail).slice(0,500)));}
const sseFor=t=>(String(t).match(/[\s\S]{1,4}/g)||['']).map(x=>'data: '+JSON.stringify({choices:[{delta:{content:x}}]})+'\n\n').join('')+'data: [DONE]\n\n';
async function openChat(browser,{history=[],roles=ROLES,extraSeed={},viewport={width:390,height:844}}={}){
 const ctx=await browser.newContext({viewport,isMobile:true,hasTouch:true});
 const SEED={
  ai_custom_characters:JSON.stringify(roles), myProfile:JSON.stringify({nickname:'阿毛'}),
  phone_worldbooks:JSON.stringify([{id:'wb1',title:'白猫',content:'林晚养了一只白猫叫团子。'}]),
  chat_worldbooks_r1:JSON.stringify(['wb1']),
  api_settings:JSON.stringify({apiKey:'sk-test-key',baseUrl:'https://mock-maomao.test/v1',model:'mock-model'}),
  phone_groups:'[]', chat_history_r1:JSON.stringify(history), chat_history_r2:'[]',
  ...extraSeed
 };
 await ctx.addInitScript((seed)=>{if(localStorage.getItem('__stage11_seeded_'+location.search)==='1')return;localStorage.setItem('__stage11_seeded_'+location.search,'1');for(const [k,v] of Object.entries(seed))localStorage.setItem(k,v);},SEED);
 const page=await ctx.newPage(); const errors=[];
 page.on('pageerror',e=>errors.push(e.message)); page.on('console',m=>{if(m.type()==='error')errors.push('console:'+m.text().slice(0,120));});
 page.on('dialog',d=>d.accept().catch(()=>{}));
 const ctl={mode:'ok',reply:'收到啦。',nonstream:'THIS IS TRANSLATION',requests:[],status:200};
 await page.route('https://mock-maomao.test/**',async route=>{
  const req=route.request();
  if(req.method()==='OPTIONS') return route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST, OPTIONS'}});
  let payload={};try{payload=req.postDataJSON()||{};}catch(e){}
  ctl.requests.push(payload);
  if(ctl.mode==='fail') return route.fulfill({status:ctl.status||503,headers:{'Access-Control-Allow-Origin':'*','Content-Type':'application/json'},body:JSON.stringify({error:{message:'mock provider unavailable'}})});
  const stream=payload.stream!==false;
  if(!stream) return route.fulfill({status:200,headers:{'Access-Control-Allow-Origin':'*','Content-Type':'application/json'},body:JSON.stringify({choices:[{message:{content:ctl.nonstream}}]})});
  return route.fulfill({status:200,headers:{'Access-Control-Allow-Origin':'*','Content-Type':'text/event-stream'},body:sseFor(ctl.reply)});
 });
 await page.goto(BASE+'/chat/chat/chat-detail.html?id=r1',{waitUntil:'domcontentloaded'});
 await page.waitForSelector('#chat-input',{timeout:20000}); await page.waitForTimeout(1400);
 const hist=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_r1')||'[]'));
 const rows=()=>page.evaluate(()=>[...document.querySelectorAll('#chat-messages .msg-row')].map(r=>({text:r.innerText.trim(),bid:r.dataset.bubbleId||r.dataset.mid||'',cls:r.className})));
 async function openMenu(match){
  const row=page.locator('#chat-messages .msg-row').filter({hasText:match}).first();
  await row.scrollIntoViewIfNeeded(); await page.waitForTimeout(120);
  const box=await row.locator('.msg-bubble').first().boundingBox();
  if(!box) throw new Error('no bubble box for '+match);
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2); await page.mouse.down(); await page.waitForTimeout(620); await page.mouse.up();
  await page.waitForFunction(()=>document.getElementById('msgSheetOverlay')?.classList.contains('active'),null,{timeout:3000});
 }
 async function clickAct(act){ await page.locator(`#msgSheetList .msg-sheet-item[data-act="${act}"]`).click(); await page.waitForTimeout(180); }
 return {ctx,page,ctl,errors,hist,rows,openMenu,clickAct};
}
async function waitFor(fn,timeout=9000){const end=Date.now()+timeout;while(Date.now()<end){const v=await fn();if(v)return v;await new Promise(r=>setTimeout(r,120));}return null;}
const browser=await chromium.launch({headless:true,...(EXE?{executablePath:EXE}:{})});

// ---------- 1. SEND / Enter / 失败重试 / 世界书上下文 ----------
try{
 const t=await openChat(browser,{history:[]});
 t.ctl.mode='fail';
 await t.page.fill('#chat-input','按钮发送测试');
 const sendBtn=t.page.locator('.send-pair-send');
 check('V19 SEND 按钮可见且输入后可用',(await sendBtn.isVisible()) && !(await sendBtn.isDisabled()),await sendBtn.evaluate(e=>({vis:!!e.offsetParent,dis:e.disabled})));
 await sendBtn.click();
 const failed=await waitFor(async()=> (await t.hist()).some(m=>m.sendFailed),6000);
 const h1=await t.hist();
 check('发送失败保留用户消息且标记 sendFailed',!!failed && h1.filter(m=>m.role==='user').length===1 && h1.some(m=>m.sendFailed && m.text==='按钮发送测试'),h1);
 check('失败气泡显示重试入口',await t.page.locator('.msg-send-failed').count()>0,await t.page.locator('.msg-send-failed').count());
 t.ctl.mode='ok'; t.ctl.reply='重试成功啦。';
 await t.page.locator('.msg-send-failed').first().click();
 const retried=await waitFor(async()=>{const h=await t.hist();return h.some(m=>m.role==='assistant' && m.text.includes('重试成功'));},7000);
 const h2=await t.hist();
 check('点击失败气泡重试成功且用户消息不重复',!!retried && h2.filter(m=>m.role==='user').length===1 && h2.filter(m=>m.role==='assistant').length===1,h2);
 check('发送请求携带角色人设与世界书内容',JSON.stringify(t.ctl.requests[0]||{}).includes('团子') && JSON.stringify(t.ctl.requests[0]||{}).includes('自由插画师'),t.ctl.requests[0]?Object.keys(t.ctl.requests[0]):null);
 await t.page.fill('#chat-input','Enter 发送测试'); await t.page.press('#chat-input','Enter');
 const entered=await waitFor(async()=>{const h=await t.hist();return h.filter(m=>m.role==='assistant').length>=2;},7000);
 check('Enter 键发送并收到回复',!!entered && t.ctl.requests.length>=2,(await t.hist()).map(m=>m.role+':'+m.text));
 check('基础发送无 pageerror',t.errors.length===0,t.errors.slice(0,3));
 await t.ctx.close();
}catch(e){check('基础发送套件执行',false,String(e));}

// ---------- 2. 翻译 / 引用 / 转发 / 改写 ----------
try{
 const t=await openChat(browser,{history:[
  {role:'user',text:'第一句话',time:1,mid:'u1'},
  {role:'assistant',text:'这是可以翻译和改写的回复。',time:2,mid:'a1'}
 ]});
 // translation
 await t.openMenu('这是可以翻译和改写的回复。');
 check('长按菜单包含翻译/改写/引用/转发',await t.page.evaluate(()=>['translate','rewrite','quote','forward'].every(a=>!!document.querySelector(`#msgSheetList [data-act="${a}"]`))),null);
 await t.clickAct('translate');
 const translated=await waitFor(async()=>{const h=await t.hist();return h.find(m=>m.mid==='a1'&&m.translation);},6000);
 check('AI 翻译写回消息记录并显示译文',!!translated && translated.translation==='THIS IS TRANSLATION' && await t.page.locator('.msg-translation').count()>0,translated);
 check('翻译请求为非流式',t.ctl.requests.length>=1, t.ctl.requests.length);
 await t.page.reload({waitUntil:'domcontentloaded'}); await t.page.waitForTimeout(1200);
 check('刷新后译文仍从记录恢复',await t.page.locator('.msg-translation').filter({hasText:'THIS IS TRANSLATION'}).count()>0,await t.page.locator('.msg-translation').allTextContents());
 // quote
 await t.openMenu('这是可以翻译和改写的回复。'); await t.clickAct('quote');
 const quoteBar=await t.page.evaluate(()=>({display:document.getElementById('quoteBar')?.style.display,text:document.getElementById('quoteBarText')?.textContent}));
 check('引用回复显示引用条',quoteBar.display==='block' && /引用/.test(quoteBar.text||''),quoteBar);
 await t.page.fill('#chat-input','引用你的话'); await t.page.locator('.send-pair-send').click();
 const quoted=await waitFor(async()=>{const h=await t.hist();return h.find(m=>m.role==='user' && m.text==='引用你的话' && m.quote);},6000);
 check('引用发送将 quote 元数据落库',!!quoted && String(quoted.quote.text||'').includes('这是可以翻译'),quoted);
 // forward
 await t.openMenu('第一句话'); await t.clickAct('forward');
 check('转发面板列出其他会话',await t.page.locator('#fwList .fw-item').count()>=1,await t.page.locator('#fwList .fw-item').allTextContents());
 await t.page.locator('#fwList .fw-item').filter({hasText:'陈屿'}).click();
 const forwarded=await waitFor(async()=>{const raw=await t.page.evaluate(()=>localStorage.getItem('chat_history_r2'));if(!raw)return null;const arr=JSON.parse(raw);return arr.find(m=>m.forwarded);},6000);
 check('转发写入目标角色历史并带 forwarded 标记',!!forwarded && String(forwarded.text).includes('第一句话'),forwarded);
 // rewrite
 const beforeCount=t.ctl.requests.length;
 await t.openMenu('这是可以翻译和改写的回复。'); await t.clickAct('rewrite');
 const prev=await t.page.evaluate(()=>({disp:getComputedStyle(document.getElementById('regenOverlay')).display,title:document.querySelector('#regenOverlay .regen-title')?.textContent}));
 check('改写按钮打开改写面板',prev.disp==='flex' && /改写/.test(prev.title||''),prev);
 await t.page.fill('#regenInput','更简洁一点'); t.ctl.reply='改写后的新回复。';
 await t.page.locator('#regenConfirm').click();
 const rewritten=await waitFor(async()=>{const h=await t.hist();return h.find(m=>m.role==='assistant' && String(m.text).includes('改写后的新回复'));},8000);
 const h3=await t.hist();
 check('AI 改写真实请求并替换目标回复',!!rewritten && !h3.some(m=>String(m.text||'').includes('这是可以翻译和改写的回复。')) && h3.filter(m=>m.mid==='u1').length===1 && t.ctl.requests.length>beforeCount,{count:t.ctl.requests.length,h:h3.map(m=>({mid:m.mid,role:m.role,text:m.text}))});
 const rewriteReq=JSON.stringify(t.ctl.requests[t.ctl.requests.length-1]||{});
 check('改写请求包含用户改写方向',rewriteReq.includes('更简洁'),rewriteReq.slice(0,200));
 check('翻译/引用/转发/改写无 pageerror',t.errors.filter(e=>!/favicon/.test(e)).length===0,t.errors.slice(0,3));
 await t.ctx.close();
}catch(e){check('翻译/引用/转发/改写套件执行',false,String(e));}

// ---------- 3. 撤回/删除/多选 ----------
try{
 const t=await openChat(browser,{history:[
  {role:'user',text:'第一条用户消息',time:1,mid:'m1'},
  {role:'assistant',text:'第一条 AI 消息',time:2,mid:'m2'},
  {role:'user',text:'待撤回消息',time:3,mid:'m3'}
 ]});
 await t.openMenu('待撤回消息'); await t.clickAct('recall'); await t.page.waitForTimeout(600);
 const hRecall=await t.hist();
 const recalled=hRecall.find(m=>m.mid==='m3');
 check('撤回保留原记录并标记 recalled',!!recalled && recalled.type==='recalled' && hRecall.length===3,hRecall);
 check('撤回后页面显示撤回提示',(await t.page.locator('#chat-messages').innerText()).includes('撤回') || (await t.page.locator('.msg-recalled').count())>0,await t.page.locator('#chat-messages').innerText());
 await t.openMenu('第一条 AI 消息'); await t.clickAct('delete'); await t.page.waitForTimeout(500);
 const hDelete=await t.hist();
 check('删除移除目标消息且不影响其他记录',!hDelete.some(m=>m.mid==='m2') && hDelete.some(m=>m.mid==='m1'),hDelete);
 await t.openMenu('第一条用户消息'); await t.clickAct('select'); await t.page.waitForTimeout(200);
 let sel=await t.page.evaluate(()=>({bar:document.getElementById('selectBar')?.classList.contains('show'),count:document.getElementById('selectCount')?.textContent}));
 check('多选进入选中模式并显示已选数量',sel.bar && sel.count==='已选 1 条',sel);
 // select recalled row too
 const recalledRow=t.page.locator('#chat-messages .msg-row').filter({hasText:'撤回'}).first();
 if(await recalledRow.count()) await recalledRow.click();
 await t.page.waitForTimeout(150);
 sel=await t.page.evaluate(()=>document.getElementById('selectCount')?.textContent);
 const lenBefore=(await t.hist()).length;
 await t.page.locator('#selectDeleteBtn').click(); await t.page.waitForTimeout(500);
 const hAfter=await t.hist();
 check('多选批量删除落库并退出多选',hAfter.length<lenBefore && !(await t.page.evaluate(()=>document.getElementById('selectBar').classList.contains('show'))),{sel,before:lenBefore,after:hAfter.length,h:hAfter});
 check('撤回/删除/多选无 pageerror',t.errors.filter(e=>!/favicon/.test(e)).length===0,t.errors.slice(0,3));
 await t.ctx.close();
}catch(e){check('撤回/删除/多选套件执行',false,String(e));}

const fail=results.filter(r=>!r.ok);
console.log(`\nSUMMARY total=${results.length} pass=${results.length-fail.length} fail=${fail.length}`);
await browser.close();
process.exit(fail.length?1:0);
