// Ported Stage 11 browser regression suite. Run with STAGE11_BASE and optional STAGE11_OUT / STAGE11_BROWSER.
import { chromium } from 'playwright';
const BASE=process.env.STAGE11_BASE||'http://127.0.0.1:4188', EXE=process.env.STAGE11_BROWSER||undefined;
const results=[];function check(name,ok,detail){results.push({name,ok:!!ok,detail});console.log((ok?'PASS ':'FAIL ')+name+(ok?'':' :: '+JSON.stringify(detail).slice(0,500)));}
const browser=await chromium.launch({headless:true,...(EXE?{executablePath:EXE}:{})});
const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
const SEED={
 ai_custom_characters:JSON.stringify([{id:'r1',name:'林晚',persona:'插画师',tone:'自然',replyBubbleMode:'single',createdAt:1}]),
 myProfile:JSON.stringify({nickname:'阿毛'}),phone_worldbooks:'[]',chat_worldbooks_r1:'[]',phone_groups:'[]',
 chat_history_r1:'[]', workData:JSON.stringify({balance:500,history:[]}),
 api_settings:JSON.stringify({apiKey:'sk-test',baseUrl:'https://mock-maomao.test/v1',model:'mock-model'})
};
await ctx.addInitScript(seed=>{if(localStorage.getItem('__payseed'))return;localStorage.setItem('__payseed','1');for(const[k,v]of Object.entries(seed))localStorage.setItem(k,v);},SEED);
const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('dialog',d=>d.accept().catch(()=>{}));
let reqs=0;
await p.route('https://mock-maomao.test/**',async route=>{reqs++;const body='data: '+JSON.stringify({choices:[{delta:{content:'谢谢你的心意，我收下啦。'}}]})+'\n\ndata: [DONE]\n\n';return route.fulfill({status:200,headers:{'Access-Control-Allow-Origin':'*','Content-Type':'text/event-stream'},body});});
const hist=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_r1')||'[]'));
const wallet=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('workData')||'{}'));
async function waitFor(fn,t=7000){const end=Date.now()+t;while(Date.now()<end){const v=await fn();if(v)return v;await new Promise(r=>setTimeout(r,120));}return null;}
try{
 await p.goto(BASE+'/chat/chat/chat-detail.html?id=r1',{waitUntil:'domcontentloaded'});await p.waitForSelector('#chat-input');await p.waitForTimeout(1500);
 await p.locator('#plus-action-btn').click();await p.waitForTimeout(400);
 const redBtn=p.locator('#archiveV19Matrix [data-archive-action="redpacket"]');
 check('V19 红包入口在加号矩阵可见可用',await redBtn.isVisible()&&!(await redBtn.isDisabled()),await redBtn.evaluate(e=>({v:!!e.offsetParent,d:e.disabled})));
 await redBtn.click();await p.waitForTimeout(350);
 check('红包抽屉打开',await p.locator('#payDrawerOverlay.active').count()>0);
 await p.fill('#payAmount','12.50'); await p.fill('#payMessage','谢谢你'); await p.locator('#payConfirmBtn').click();
 const got=await waitFor(async()=>(await hist()).find(m=>m.role==='user'&&(m.type==='redpacket'||m.type==='pay')),8000);
 const h1=await hist(); const w1=await wallet();
 check('红包创建用户消息卡片并落库',!!got, h1.map(m=>({role:m.role,type:m.type,text:m.text,paymentId:m.paymentId,pay:m.pay})));
 check('红包扣减钱包余额 12.50',Number(w1.balance)===487.5,{balance:w1.balance,h:w1.history});
 check('红包交易写入账本记录',Array.isArray(w1.history)&&w1.history.some(x=>Number(x.amount)===12.5||Number(x.amount)===-12.5),w1.history);
 const ai=await waitFor(async()=>(await hist()).some(m=>m.role==='assistant'&&String(m.text||'').includes('收下')),8000);
 check('红包后 AI 回应通过真实调用链落库',!!ai && reqs>=1,{reqs,h:(await hist()).map(m=>m.role+':'+(m.text||'').slice(0,12))});
 await p.waitForTimeout(1200);
 // transfer
 await p.locator('#plus-action-btn').click();await p.waitForTimeout(400);
 await p.locator('#archiveV19Matrix details').evaluate(d=>{d.open=true;});await p.waitForTimeout(150);
 const trBtn=p.locator('#archiveV19Matrix [data-archive-action="transfer"]');
 check('V19 转账入口在 MORE 矩阵可见可用',await trBtn.isVisible()&&!(await trBtn.isDisabled()),null);
 await trBtn.scrollIntoViewIfNeeded();await trBtn.click();await p.waitForTimeout(350);
 check('转账抽屉打开并切换标题',await p.locator('#payDrawerOverlay.active').count()>0 && (await p.locator('#payDrawerTitle').textContent()).includes('转账'),await p.locator('#payDrawerTitle').textContent());
 await p.fill('#payAmount','20'); await p.fill('#payMessage','拿着买画材'); await p.locator('#payConfirmBtn').click();
 const got2=await waitFor(async()=>(await hist()).find(m=>m.role==='user'&&m.type==='transfer'),8000);
 const w2=await wallet();
 check('转账创建用户消息卡片并落库',!!got2, (await hist()).map(m=>({role:m.role,type:m.type,text:m.text})));
 check('转账扣减钱包余额 20.00',Number(w2.balance)===467.5,{balance:w2.balance});
 // insufficient funds fail-closed
 await p.waitForTimeout(1400);
 await p.locator('#plus-action-btn').click();await p.waitForTimeout(400);
 await p.locator('#archiveV19Matrix details').evaluate(d=>{d.open=true;});await p.waitForTimeout(150);
 await p.locator('#archiveV19Matrix [data-archive-action="transfer"]').scrollIntoViewIfNeeded();await p.locator('#archiveV19Matrix [data-archive-action="transfer"]').click();await p.waitForTimeout(300);
 const beforeCount=(await hist()).length;
 await p.fill('#payAmount','99999'); await p.locator('#payConfirmBtn').click(); await p.waitForTimeout(900);
 const w3=await wallet(); const h3=await hist();
 const toast=await p.evaluate(()=>[...document.querySelectorAll('.toast,.pay-toast,#toast')].map(e=>e.textContent.trim()).filter(Boolean).slice(-2));
 check('余额不足拒绝交易且不新增消息或扣款',Number(w3.balance)===467.5 && h3.length===beforeCount,{balance:w3.balance,len:h3.length,toast});
 check('红包/转账无 pageerror',errs.filter(e=>!/favicon/.test(e)).length===0,errs.slice(0,3));
 await p.screenshot({path:((process.env.STAGE11_OUT||'.')+'/chat-v19-pay.png')});
}catch(e){check('红包/转账套件执行',false,String(e));}
const fail=results.filter(r=>!r.ok);console.log(`\nSUMMARY total=${results.length} pass=${results.length-fail.length} fail=${fail.length}`);
await browser.close();process.exit(fail.length?1:0);
