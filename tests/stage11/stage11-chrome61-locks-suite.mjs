// Ported Stage 11 browser regression suite. Run with STAGE11_BASE and optional STAGE11_OUT / STAGE11_BROWSER.
import { chromium } from 'playwright';
const BASE=process.env.STAGE11_BASE||'http://127.0.0.1:4188',EXE=process.env.STAGE11_BROWSER||undefined;
const results=[];function check(name,ok,detail){results.push({name,ok:!!ok,detail});console.log((ok?'PASS ':'FAIL ')+name+(ok?'':' :: '+JSON.stringify(detail).slice(0,500)));}
const browser=await chromium.launch({headless:true,...(EXE?{executablePath:EXE}:{})});
const sseFor=t=>(String(t).match(/[\s\S]{1,4}/g)||['']).map(x=>'data: '+JSON.stringify({choices:[{delta:{content:x}}]})+'\n\n').join('')+'data: [DONE]\n\n';
async function openChat(ua,stripLocks){
 const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,userAgent:ua});
 await ctx.addInitScript((strip)=>{if(strip){try{Object.defineProperty(Navigator.prototype,'locks',{configurable:true,get:function(){return undefined;}});}catch(e){}}if(localStorage.getItem('__c61seed'))return;localStorage.setItem('__c61seed','1');localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'r1',name:'林晚',persona:'插画师',replyBubbleMode:'single'}]));localStorage.setItem('myProfile',JSON.stringify({nickname:'阿毛'}));localStorage.setItem('chat_history_r1','[]');localStorage.setItem('workData',JSON.stringify({balance:100,history:[]}));localStorage.setItem('api_settings',JSON.stringify({apiKey:'sk-test',baseUrl:'https://mock-maomao.test/v1',model:'mock'}));},stripLocks);
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
 await p.route('https://mock-maomao.test/**',route=>route.fulfill({status:200,headers:{'Access-Control-Allow-Origin':'*','Content-Type':'text/event-stream'},body:sseFor('旧浏览器回复成功。')}));
 return {ctx,p,errs};
}
try{
 const UA61='Mozilla/5.0 (Linux; Android 8.1.0; MI PAD 4) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/61.0.3163.100 Safari/537.36';
 const t=await openChat(UA61,true);
 await t.p.goto(BASE+'/chat/chat/chat-detail.html?id=r1',{waitUntil:'domcontentloaded'});await t.p.waitForSelector('#chat-input');await t.p.waitForTimeout(1500);
 const locksInfo=await t.p.evaluate(async()=>{const l=navigator.locks;const q=l&&typeof l.query==='function'?await l.query():null;return {present:!!l,hasRequest:!!(l&&l.request),native:/\[native code\]/.test(String(l&&l.request)),query:q};});
 check('Chrome61 无原生 Web Locks 时加载兼容锁管理器',locksInfo.present&&locksInfo.hasRequest&&!locksInfo.native,locksInfo);
 // cross-tab mutual exclusion
 await t.p.evaluate(()=>{window.__lockEvents=[];window.__holdPromise=navigator.locks.request('stage11-cross-tab',async lock=>{window.__lockEvents.push('page1-acquired');await new Promise(r=>{window.__releaseHold=r;});window.__lockEvents.push('page1-released');return 'held-done';});});
 await t.p.waitForTimeout(120);
 const p2=await t.ctx.newPage();
 await p2.goto(BASE+'/chat/date/date.html',{waitUntil:'domcontentloaded'});await p2.waitForTimeout(500);
 const second=await p2.evaluate(async()=>{let got='not-called';await navigator.locks.request('stage11-cross-tab',{ifAvailable:true},lock=>{got=lock?'acquired':'busy';return got;});return got;});
 check('兼容锁跨页面互斥：已占用时 ifAvailable 返回 busy',second==='busy',second);
 await t.p.evaluate(()=>window.__releaseHold());
 await t.p.waitForTimeout(200);
 const after=await p2.evaluate(async()=>{let got='';await navigator.locks.request('stage11-cross-tab',lock=>{got='acquired';return got;});return got;});
 check('兼容锁释放后可被其他页面获取',after==='acquired',after);
 await p2.close();
 // send chat under Chrome61
 await t.p.fill('#chat-input','Chrome61 发送测试');await t.p.locator('.send-pair-send').click();
 await t.p.waitForTimeout(2200);
 const h=await t.p.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_r1')||'[]'));
 check('Chrome61 环境下 V19 消息发送与回复落库',h.some(m=>m.role==='user'&&m.text==='Chrome61 发送测试')&&h.some(m=>m.role==='assistant'&&String(m.text).includes('旧浏览器回复成功')),h.map(m=>m.role+':'+m.text));
 // redpacket under Chrome61
 await t.p.locator('#plus-action-btn').click();await t.p.waitForTimeout(350);
 await t.p.locator('#archiveV19Matrix [data-archive-action="redpacket"]').click();await t.p.waitForTimeout(350);
 await t.p.fill('#payAmount','10');await t.p.locator('#payConfirmBtn').click();await t.p.waitForTimeout(1800);
 const w=await t.p.evaluate(()=>JSON.parse(localStorage.getItem('workData')||'{}'));
 const h2=await t.p.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_r1')||'[]'));
 check('Chrome61 环境下红包扣款与卡片落库',Number(w.balance)===90&&h2.some(m=>m.type==='redpacket'),{balance:w.balance,types:h2.map(m=>m.type||m.role)});
 check('Chrome61 兼容模式无 pageerror',t.errs.filter(e=>!/favicon/.test(e)).length===0,t.errs.slice(0,3));
 await t.ctx.close();
 // modern UA missing locks remains fail-closed (no polyfill)
 const modern=await openChat('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',true);
 await modern.p.goto(BASE+'/chat/date/date.html',{waitUntil:'domcontentloaded'});await modern.p.waitForTimeout(500);
 const modernLocks=await modern.p.evaluate(()=>typeof navigator.locks);
 check('现代浏览器缺失 Web Locks 时不伪装兼容（保持 fail-closed）',modernLocks==='undefined',modernLocks);
 await modern.ctx.close();
 const native=await openChat('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',false);
 await native.p.goto(BASE+'/chat/chat/chat-detail.html?id=r1',{waitUntil:'domcontentloaded'});await native.p.waitForTimeout(1000);
 const nativeInfo=await native.p.evaluate(()=>({native:/\[native code\]/.test(String(navigator.locks&&navigator.locks.request)),mode:!!window.__MAO_LEGACY_WEB_LOCKS__}));
 check('现代 Chrome 保留原生 Web Locks',nativeInfo.native&&!nativeInfo.mode,nativeInfo);
 await native.ctx.close();
}catch(e){check('Chrome61 兼容锁套件执行',false,String(e));}
const fail=results.filter(r=>!r.ok);console.log(`\nSUMMARY total=${results.length} pass=${results.length-fail.length} fail=${fail.length}`);
await browser.close();process.exit(fail.length?1:0);
