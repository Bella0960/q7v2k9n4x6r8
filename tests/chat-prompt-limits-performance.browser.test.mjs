import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

test('prompt limits update in place without rebuilding hidden chat history', {timeout:180000}, async()=>{
 const server=await startPwaBuiltServer({root:'dist'});
 try{for(const [name,engine] of [['chromium',chromium],['webkit',webkit]]){
  const browser=await engine.launch(name==='chromium'?{headless:true,executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}:{headless:true});
  try{
   const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block',reducedMotion:'reduce'});
   await context.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});return r.continue()});
   await context.addInitScript(()=>{
    if(localStorage.getItem('__prompt_limits_perf_seed'))return;
    localStorage.setItem('__prompt_limits_perf_seed','1');
    localStorage.setItem('myProfile',JSON.stringify({nickname:'本人'}));
    localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'perf500',name:'测试五百'},{id:'perf3000',name:'测试三千'},{id:'untouched',name:'另一角色'}]));
    for(const [id,n] of [['perf500',500],['perf3000',3000]]){
     localStorage.setItem('chat_history_'+id,JSON.stringify(Array.from({length:n},(_,i)=>({mid:id+'_'+i,role:i%2?'assistant':'user',type:'text',text:'合成文本 '+i,timestamp:1700000000000+i*1000}))));
    }
   });
   const page=await context.newPage();page.setDefaultTimeout(15000);
   for(const [id,n] of [['perf500',500],['perf3000',3000]]){
    const name=id==='perf500'?'测试五百':'测试三千';
    await page.goto(server.origin+'/chat/v21/r21.html?chat='+id+'&name='+encodeURIComponent(name)+'&type=role',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(({id,n})=>window.MaoV21Chat?.current()?.id===id&&window.chatLoadedRange?.()?.list.length===n&&document.querySelector('#p-chat.active'),{id,n});
    await page.locator('#p-chat.active .chat-head > button:last-child').click();
    const panel=page.locator('#p-chatSettings.active');await panel.waitFor();
    const folder=panel.locator('.folder-head').filter({hasText:'角色与记忆'});
    if(!await folder.evaluate(el=>el.parentElement.classList.contains('open')))await folder.click();
    const row=panel.locator('.setting-row').filter({hasText:'上下文条数'});
    const summary=panel.locator('.setting-row').filter({hasText:'记忆总结'});
    await row.waitFor();
    await page.evaluate(id=>{
     window.__promptPerf={original:localStorage.getItem('chat_history_'+id),refresh:0,events:[],node:document.querySelector('#p-chatSettings .folder'),stream:document.querySelector('#chatStream')};
     const saved=window.MaoV21Chat.refresh;
     window.MaoV21Chat.refresh=function(...args){window.__promptPerf.refresh++;return saved.apply(this,args)};
     window.addEventListener('mao:chat-setting-change',e=>{if(e.detail?.id===id)window.__promptPerf.events.push(e.detail.key)});
    },id);
    const timings=[];
    for(let i=0;i<5;i++){
     const value=i%2?'50 条':'10 条';
     await row.click();
     const option=page.locator('#overlay .setting-row').filter({hasText:value});
     timings.push(await option.evaluate(el=>new Promise(resolve=>{const start=performance.now();el.click();requestAnimationFrame(()=>resolve(performance.now()-start))})));
     await page.waitForFunction(()=>!document.querySelector('#overlay').classList.contains('active'));
     assert.match(await row.innerText(),new RegExp(value.split(' ')[0]));
    }
    await summary.click();
    await page.locator('#overlay .setting-row').filter({hasText:'最近 100 条记录'}).click();
    assert.match(await summary.innerText(),/最近 100 条记录/);
    const result=await page.evaluate(id=>({refresh:window.__promptPerf.refresh,unchanged:window.__promptPerf.original===localStorage.getItem('chat_history_'+id),sameFolder:window.__promptPerf.node===document.querySelector('#p-chatSettings .folder'),sameStream:window.__promptPerf.stream===document.querySelector('#chatStream'),events:window.__promptPerf.events,context:window.MaoV21Chat.chatSettings(id).contextCount,summary:window.MaoV21Chat.chatSettings(id).summaryLimit,other:localStorage.getItem('v21_chat_settings_untouched')}),id);
    assert.deepEqual(result,{refresh:0,unchanged:true,sameFolder:true,sameStream:true,events:['contextCount','contextCount','contextCount','contextCount','contextCount','memorySummary'],context:10,summary:100,other:null});
    const sorted=timings.sort((a,b)=>a-b);
    console.log(JSON.stringify({syntheticMessages:n,engine:name,optionToNextFrameMs:{median:sorted[2],max:sorted[4]},refreshCalls:result.refresh}));
   }
   await context.close();
  }finally{await browser.close();}
 }}finally{await server.close();}
});
