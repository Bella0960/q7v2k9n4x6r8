import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import worker from '../worker.js';

const {chromium,webkit,devices}=await import(process.env.PLAYWRIGHT_PACKAGE||'playwright');
const engine=process.env.ENGINE||'chromium', testCase=process.env.CASE||'success';
const slow=process.env.SLOW==='1', baseline=process.env.BASELINE||'';
const accountId='MAO-AAAAAAAAAAAA', token='synthetic-translation-only';
const role='translation-role-a', name='团子测试角色', other='translation-role-b', otherName='另一位测试角色';
const route='/chat/v21/r21.html', marker='合成历史记录末尾', count=['tabs','reload','no-locks'].includes(testCase)?2:300;
const localOnly='/__synthetic-translate/';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const scopedHistory='chat_history_'+role;
const calls=[], completed=[], active=new Map(); let peak=0, releaseTabs;
const tabsBarrier=new Promise(resolve=>{releaseTabs=resolve;});
const htmlTypes={'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.jpg':'image/jpeg'};
const dist=path.resolve(process.env.DIST||'dist');
const files=new Map(), override=new Map();
for(const source of baseline?['shared/js/chat-v21-p0.js','shared/js/chat-v21-chat-runtime.js','shared/js/phone/chat-history-atomic.js']:[]){
  override.set('/'+source,execFileSync('git',['show',baseline+':'+source]));
}
const environment={ASSETS:{async fetch(req){
  const url=new URL(req.url);const file=url.pathname==='/'?'/index.html':url.pathname;
  const disk=path.resolve(dist,'.'+file);
  if(!disk.startsWith(dist+path.sep))return new Response('',{status:403});
  try{if(!files.has(disk))files.set(disk,await fs.readFile(disk));}catch{return new Response('',{status:404});}
  const delayed=slow&&file.endsWith('/qrcode-generator.js');
  if(delayed)await sleep(250);
  return new Response(override.get(file)||files.get(disk),{headers:{'content-type':htmlTypes[path.extname(file)]||'application/octet-stream','cache-control':delayed?'no-store':'public,max-age=86400'}});
}},CLOUD_DB:{idFromName:n=>n,get:()=>({async fetch(req){
  if(new URL(req.url).pathname==='/api/accounts/me'){
    if(!req.headers.get('cookie')?.includes('MAO_SESSION='+token))return Response.json({ok:false,error:{code:'LOGIN_REQUIRED'}},{status:401});
    return Response.json({ok:true,account:{id:accountId,role:'user',status:'active'}});
  }
  return Response.json({ok:false});
}})}};
const server=createServer(async(req,res)=>{try{
  if(req.url.startsWith(localOnly)&&req.method==='POST'){
    let data='';for await(const part of req)data+=part;
    const text=JSON.parse(data).messages?.at(-1)?.content;
    const label=text?.match(/numbered (\d+)/)?.[1];
    assert.ok(label,'fixture received unexpected or Chinese text');
    const request={label,aborted:false};calls.push(request);
    active.set(request,true);peak=Math.max(peak,active.size);
    res.once('close',()=>{if(!res.writableEnded){request.aborted=true;active.delete(request);}});
    if(testCase==='tabs')await Promise.race([tabsBarrier,sleep(8500)]);
    else await sleep(testCase==='reload'?4200:['guard','scope','anchor','reenter','reenter-late'].includes(testCase)?1800:350);
    if(request.aborted)return;
    active.delete(request);completed.push(label);
    if(testCase==='fail'||testCase==='manual')return res.writeHead(503,{'content-type':'application/json'}).end('{}');
    const body=JSON.stringify({choices:[{delta:{content:'合成译文：'+label}}]});
    return res.writeHead(200,{'content-type':'text/event-stream'}).end('data: '+body+'\n\ndata: [DONE]\n\n');
  }
  const response=await worker.fetch(new Request('http://'+req.headers.host+req.url,{method:req.method,headers:req.headers}),environment,{waitUntil(){}});
  const headers=Object.fromEntries(response.headers);if(slow&&req.url.includes('/qrcode-generator.js'))headers['cache-control']='no-store';
  res.writeHead(response.status,headers).end(Buffer.from(await response.arrayBuffer()));
}catch(error){console.error(error);res.writeHead(500).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await (engine==='webkit'?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--host-resolver-rules=MAP * ~NOTFOUND,EXCLUDE 127.0.0.1']}));
const eventually=async(fn,label)=>{for(let i=0;i<150;i++){if(await fn())return;await sleep(60);}throw Error(label);};
const exact=(page,label)=>page.locator('#chatStream [data-archive-message="'+label+'"]');
// The chat opens on the latest 28 rows. Exercise real prepend/anchor
// behavior until the requested row exists before scrolling it into view.
async function pageBackTo(page,index) {
  for(let i=0;i<=count;i++){
    const start=await page.evaluate(()=>window.chatLoadedRange().start);
    if(start<=index) {
      await exact(page,index).waitFor({state:'attached'});
      return;
    }
    // Translation commits can restore the anchor before the next scroll
    // event. A translation refresh seeks six rows before its anchor,
    // whereas an ordinary prepend brings in 18. Check the whole range.
    await page.waitForFunction(start=>{
      const current=window.chatLoadedRange().start;
      if(current!==start)return true;
      document.getElementById('chatStream').scrollTop=0;
      return false;
    },start);
    const loaded=await page.evaluate(()=>{
      const {start,end}=window.chatLoadedRange();
      const rows=[...document.querySelectorAll('#chatStream [data-archive-message]')];
      return {start,end,rows:rows.map(e=>Number(e.dataset.archiveMessage))};
    });
    assert.ok(loaded.start>=0 && loaded.start<start);
    assert.deepEqual(loaded.rows,Array.from({length:loaded.end-loaded.start},(_,i)=>loaded.start+i));
  }
  assert.fail('failed to prepend history to '+index);
}
const history=(page,label)=>page.evaluate(({scopedHistory,label})=>JSON.parse(localStorage.getItem(scopedHistory)).find(x=>x.mid==='t-'+label)?.translation??null,{scopedHistory,label});
const enter=async(page)=>{
  await Promise.all([page.waitForURL('**/chat/v21/r21.html*',{waitUntil:'commit'}),page.getByText(name,{exact:true}).first().tap()]);
  await page.waitForFunction(({role,marker})=>window.MaoV21Chat?.current()?.id===role&&document.querySelector('#p-chat.active #chatStream')?.textContent.includes(marker),{role,marker});
  return page.evaluate(()=>{
    const nav=performance.getEntriesByType('navigation')[0];
    return Math.round(performance.now()-nav.responseStart);
  });
};
const leave=page=>Promise.all([page.waitForURL('**/chat/v21/home.html*'),page.locator('#p-chat.active .chat-head').getByRole('button',{name:'[ BACK ]',exact:true}).tap()]);
try{
  const anon=await fetch(origin+route,{redirect:'manual'});assert.equal(anon.status,302);
  const context=await browser.newContext({...devices[engine==='webkit'?'iPhone 13':'Pixel 7'],serviceWorkers:'block',proxy:{server:'http://127.0.0.1:1',bypass:'127.0.0.1,localhost'}});
  await context.addCookies([{name:'MAO_SESSION',value:token,url:origin,httpOnly:true}]);
  await context.addInitScript(noLocks=>{
    if(noLocks){Object.defineProperty(navigator,'locks',{configurable:true,value:undefined});return;}
    const locks=navigator.locks;
    if(!locks)return;
    const request=locks.request.bind(locks);
    locks.request=(key,opts,handler)=>{
      if(typeof handler==='function'&&String(key).startsWith('maomao:auto-translation:')){
        return request(key,opts,lock=>{
          if (!lock) window.__translationLeaseWaits=(window.__translationLeaseWaits||0)+1;
          return handler(lock);
        });
      }
      return handler?request(key,opts,handler):request(key,opts);
    };
  },testCase==='no-locks');
  const errors=[];
  const openPage=async()=>{const p=await context.newPage();p.on('pageerror',error=>errors.push(error.message));p.setDefaultTimeout(15000);return p;};
  const page=await openPage();
  await page.goto(origin+'/index.html');await page.waitForFunction(accountId=>window.__MAO_ACCOUNT_SCOPE__?.accountId===accountId,accountId);
  await page.evaluate(({role,name,other,otherName,marker,count,localOnly})=>{
    localStorage.setItem('ai_custom_characters',JSON.stringify([{id:role,name,createdAt:1},{id:other,name:otherName,createdAt:2}]));
    localStorage.setItem('chat_history_'+role,JSON.stringify(Array.from({length:count},(_,i)=>({
      mid:'t-'+i,role:i===count-1?'user':'assistant',type:'text',text:i===count-1?marker:'This is synthetic conversation history numbered '+i+'.',
      time:Date.now()-100000+i*1000
    }))));
    localStorage.setItem('chat_history_'+other,JSON.stringify([{mid:'t-0',role:'assistant',text:'另一个角色的消息。',type:'text'}]));
    const baseUrl=location.origin+localOnly+'v1';
    localStorage.setItem('api_profiles_v1',JSON.stringify([{id:'p1',provider:'custom',baseUrl,apiKey:'synthetic-only',model:'fixture-model'}]));
    localStorage.setItem('api_active_profile','p1');
    localStorage.setItem('api_settings',JSON.stringify({baseUrl,apiKey:'synthetic-only',model:'fixture-model'}));
  },{role,name,other,otherName,marker,count,localOnly});
  await Promise.all([page.waitForURL('**/chat/v21/home.html*'),page.locator('[data-drag="app_chat"]').tap()]);
  const tab=testCase==='tabs'?await openPage():null;
  if(tab){await tab.goto(origin+'/chat/v21/home.html');await tab.waitForFunction(()=>!!navigator.locks);await page.bringToFront();}
  const firstMs=await enter(page);
  const switchTo=(which,title)=>page.evaluate(({which,title})=>v21OpenConversation(which,'role',title),{which,title});
  if(testCase==='no-locks'){
    assert.equal(await page.evaluate(()=>typeof navigator.locks),'undefined');
    await sleep(1300);
    assert.equal(calls.length,0);
    assert.equal(await history(page,0),null);
    assert.equal(await page.locator('#p-chat.active .msg').count(),2);
  }else if(testCase==='tabs'){
    await eventually(()=>active.size===1,'page A must be translating before B');
    await tab.bringToFront();
    await enter(tab);
    try{await eventually(()=>tab.evaluate(()=>window.__translationLeaseWaits>0),'second real tab did not attempt the lease before release');}
    catch(error){ console.log('tab contention diagnostics',calls,active.size,await tab.evaluate(async()=>({hidden:document.hidden,locks:await navigator.locks.query(),contended:window.__translationLeaseWaits,scope:window.__MAO_ACCOUNT_SCOPE__?.ready})));throw error; }
    assert.equal(calls.length,1);assert.equal(active.size,1);
    releaseTabs();
    await eventually(async()=>Boolean(await history(tab,0)),'translation did not persist across tabs');
    await tab.locator('#chatStream .r13-trans-box').waitFor();
    assert.deepEqual(completed,['0']);assert.equal(peak,1);assert.equal(calls.length,1);
    assert.ok(await tab.evaluate(()=>window.__translationLeaseWaits>0),'second real tab never contended for the first tab’s held lease');
  }else if(testCase==='reload'){
    await eventually(()=>active.size===1,'initial request must be active');
    await page.reload({waitUntil:'commit'});
    if(baseline){
      await sleep(5700);
      const dispatchRecord=await page.evaluate(()=>Object.values(JSON.parse(localStorage.getItem('v21_auto_translation_attempts_MAO-AAAAAAAAAAAA')||'{}')).find(x=>x.mid==='t-0')||null);
      const stored=await history(page,0);
      assert.equal(calls.length,1);
      assert.equal(stored,null);
      assert.ok(dispatchRecord);
      console.log('BASELINE hard reload stayed untranslated',engine,{providerCalls:calls.length,previousAborted:calls[0].aborted,dispatchRecord});
    }else{
    try{await eventually(async()=>Boolean(await history(page,0)),'no translation after reload');}
    catch(error){
      console.log('reload debug',calls,completed,errors,await page.evaluate(async()=>({hidden:document.hidden,ready:document.readyState,state:window.MaoV21Chat?.current?.()?.id,installErr:window.__r4InstallErr,wrapped:window.renderChat?.__r5AutoWrapped,visible:[...document.querySelectorAll('#chatStream [data-archive-message]')].map(x=>[x.dataset.archiveMessage,x.getBoundingClientRect().top]),target:window.MaoV21Chat?.autoTranslationTarget?.('t-0','This is synthetic conversation history numbered 0.'),cooldown:localStorage.getItem('v21_auto_translation_attempts_MAO-AAAAAAAAAAAA'),diag:window.MaoV21Chat?.translationDiagnostics?.().slice(-4),waits:window.__translationLeaseWaits,locks:await navigator.locks?.query()})));
      throw error;
    }
    assert.equal(completed.length,1);
    assert.equal(peak,1,'mock server observed two overlapping live requests');
    assert.equal(calls.length,2);assert.equal(calls[0].aborted,true);
    }
  }else if(testCase==='reenter'||testCase==='reenter-late'){
    await eventually(()=>calls.length>=2&&active.size===2,'two real requests not pending');
    const label=calls[0].label;
    await switchTo(other,otherName);
    if(testCase==='reenter-late'){
      await eventually(()=>active.size===0,'away requests did not settle');
      await sleep(150);assert.equal(await history(page,label),null);
    }
    await switchTo(role,name);
    await eventually(async()=>Boolean(await history(page,label)),'same role re-entry left a stale cooldown');
    assert.equal(calls.filter(x=>x.label===label).length,testCase==='reenter'?1:2);
  }else if(testCase==='guard'||testCase==='scope'){
    const first=await page.evaluate(({role,accountId})=>{
      navigator.locks.request('maomao:chat-history:'+encodeURIComponent(accountId)+':'+role,()=>new Promise(resolve=>{window.__releaseTranslationLock=resolve;}));
      const saved=ChatHistoryAtomic.replaceIfUnchanged;
      ChatHistoryAtomic.replaceIfUnchanged=function(...args){window.__translationQueued=true;return saved.apply(this,args);};
      return true;
    },{role,accountId});assert.ok(first);
    await page.waitForFunction(()=>window.__releaseTranslationLock&&window.__translationQueued);
    if(testCase==='scope') await page.evaluate(()=>{document.querySelector('meta[name="mao-account-id"]').content='MAO-BBBBBBBBBBBB';});
    else await switchTo(other,otherName);
    await page.evaluate(()=>__releaseTranslationLock());
    await sleep(800);
    assert.equal(await page.evaluate(scopedHistory=>JSON.parse(localStorage.getItem(scopedHistory)).some(x=>x.translation),scopedHistory),false);
    assert.equal(await page.evaluate(other=>JSON.parse(localStorage.getItem('chat_history_'+other)).some(x=>x.translation),other),false);
  }else if(testCase==='anchor'){
    await pageBackTo(page,96);
    await exact(page,100).evaluate(el=>el.scrollIntoView({block:'center'}));
    await eventually(()=>calls.some(x=>/^(99|100|101)$/.test(x.label)&&active.has(x)),'need a pending older result');
    const upstream=calls.find(x=>/^(99|100|101)$/.test(x.label)&&active.has(x)).label;
    await exact(page,145).evaluate(el=>el.scrollIntoView({block:'center'}));
    const before=(await exact(page,145).boundingBox()).y;
    await exact(page,upstream).locator('.r13-trans-box').waitFor({state:'attached'});
    const after=(await exact(page,145).boundingBox()).y;
    assert.ok(Math.abs(after-before)<=2,'binding failed to keep the visible message stationary');
  }else if(testCase==='fail'||testCase==='manual'){
    await sleep(1600);const firstCalls=calls.length;
    console.log('failure cohort',engine,slow,Boolean(baseline),{firstCalls,peak,errors:errors.length,firstMs});
    if(!baseline){assert.ok(firstCalls>=1&&firstCalls<24);assert.ok(peak>=1&&peak<=2);assert.deepEqual(errors,[]);}
    if(testCase==='manual'){
      await pageBackTo(page,0);
      await page.locator('#chatStream').evaluate(el=>{el.scrollTop=0;});
      await eventually(()=>completed.includes('2'),'visible older row did not finish automatic attempt');
      const box=await exact(page,2).boundingBox();
      await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
      await page.locator('#overlay.active #r12Menu').waitFor();await page.mouse.up();
      const before=calls.filter(x=>x.label==='2').length;
      await page.locator('#r12Menu').getByRole('button',{name:/翻译/}).tap();
      await eventually(()=>calls.filter(x=>x.label==='2').length===before+1,'manual action did not retry');
    }
  }else{
    await page.locator('#chatStream .r13-trans-box').first().waitFor({state:'attached'});
    assert.ok(!calls.some(x=>x.label==='2'),'offscreen archived row reached provider before being viewed');
    await pageBackTo(page,0);
    await page.locator('#chatStream').evaluate(el=>{el.scrollTop=0;});
    await eventually(async()=>Boolean(await history(page,2)),'older visible row did not translate');
    await page.evaluate(async role=>{
      const added=[{mid:'t-9876',role:'assistant',type:'text',text:'A fresh incoming message numbered 9876.',time:Date.now()+1},{mid:'new-chinese',role:'assistant',type:'text',text:'这是一条新的中文消息。',time:Date.now()+2}];
      assertSide(await ChatHistoryAtomic.appendManyIf(role,added,null,[]));
      MaoV21Chat.refresh({append:true});
      function assertSide(result){if(!result.ok)throw Error('fixture history write failed');}
    },role);
    await eventually(async()=>Boolean(await history(page,9876)),'offscreen new foreign did not translate');
    assert.equal(calls.filter(x=>x.label==='9876').length,1);
    assert.equal(await page.evaluate(scopedHistory=>JSON.parse(localStorage.getItem(scopedHistory)).at(-1)?.translation,scopedHistory),undefined);
    await leave(page);
    const reopenMs=await enter(page);
    assert.ok(await history(page,9876),'translation disappeared on reopen');
    // A pending return can seek directly to the saved MID before paging.
    await page.waitForFunction(()=>!sessionStorage.getItem('v21_chat_return_state'));
    assert.equal(await page.evaluate(()=>window.chatLoadedRange().list.length),302);
    await pageBackTo(page,0);
    assert.equal(await page.locator('#p-chat.active .msg').count(),302);
    console.log('first / reopen readiness',firstMs,reopenMs);
  }
  if(!baseline)assert.deepEqual(errors,[]);
  console.log('PASS',engine,testCase,{calls:calls.length,peak,firstMs});
  await context.close();
}finally{await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
