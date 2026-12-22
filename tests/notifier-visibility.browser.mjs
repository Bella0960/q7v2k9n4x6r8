import { chromium, webkit } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const baselinePath = process.env.NOTIFIER_BASELINE_SOURCE;
const origin = process.env.NOTIFIER_ORIGIN || 'http://127.0.0.1:4593';
const engine = process.env.ENGINE || 'chromium';
const browser = await (engine === 'webkit' ? webkit.launch() : chromium.launch({executablePath:process.env.CHROMIUM_PATH, args:['--no-sandbox']}));
try {
  for (const base of baselinePath ? [true,false] : [false]) {
    const ctx = await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
    const page = await ctx.newPage();
    await page.route('**/*', route => {
      const url=route.request().url();
      if (!url.startsWith(origin) || /\/api\//.test(url)) return route.abort();
      if (base && url.includes('/shared/js/chat-notifier.js')) return route.fulfill({contentType:'application/javascript',body:fs.readFileSync(baselinePath,'utf8')});
      return route.continue();
    });
    // Controlled visibility lifecycle for deterministic comparison in both headless engines.
    await page.addInitScript(() => {
      let vis='visible';
      Object.defineProperty(document,'visibilityState',{get:()=>vis,configurable:true});
      const set=Storage.prototype.setItem,get=Storage.prototype.getItem;
      const before=Date.now()-360000;
      set.call(localStorage,'cloud_devices',JSON.stringify({contact:false}));
      const contacts=Array.from({length:48},(_,i)=>({id:'n'+i,name:'Synthetic '+i}));
      set.call(localStorage,'ai_custom_characters',JSON.stringify(contacts));
      for(const c of contacts) set.call(localStorage,'chat_history_'+c.id,JSON.stringify(Array.from({length:900},(_,i)=>({role:'assistant',time:before+i,text:'x'}))));
      const original=setInterval;
      window.__notifierProbe={reads:0,tick:null,inside:false,elapsed:0,vis:v=>{vis=v;document.dispatchEvent(new Event('visibilitychange',{bubbles:true}));}};
      Storage.prototype.getItem=function(k){if(window.__notifierProbe.inside)window.__notifierProbe.reads++; return get.call(this,k);};
      window.setInterval=function(fn,m,...args){
        if(m===1500 && fn.name==='tick'){
          const wrapped=(...a)=>{const p=window.__notifierProbe,t=performance.now();p.inside=true;try{return fn(...a)}finally{p.inside=false;p.elapsed+=performance.now()-t;}};
          window.__notifierProbe.tick=wrapped;
          return original(wrapped,m,...args);
        }
        return original(fn,m,...args);
      };
    });
    await page.goto(origin+'/profile/profile.html',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.__notifierProbe?.tick && window.ChatNotifier);
    await page.waitForFunction(()=>document.getElementById('navChatBadge')?.textContent==='99+');
    const hidden=await page.evaluate(()=>{
      const p=window.__notifierProbe; p.vis('hidden');p.reads=0;p.elapsed=0;
      localStorage.setItem('chat_history_n0',JSON.stringify([{role:'assistant',time:Date.now()+10,text:'后台新增消息'}]));
      for(let i=0;i<10;i++)p.tick();
      const state={reads:p.reads,elapsed:p.elapsed,popup:!!document.querySelector('.cn-popup')};
      return state;
    });
    if(base){assert.ok(hidden.reads>0);assert.equal(hidden.popup,true);}
    else{
      assert.equal(hidden.reads,0);assert.equal(hidden.popup,false);
      await page.evaluate(()=>window.__notifierProbe.vis('visible'));
      await page.waitForFunction(()=>document.querySelector('.cn-popup .cn-text')?.textContent==='后台新增消息');
      await page.evaluate(()=>{window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));window.__notifierProbe.tick();});
      assert.equal(await page.locator('.cn-popup').count(),1);
      assert.equal(await page.locator('#navChatBadge').innerText(),'99+');
    }
    console.log(JSON.stringify({engine,base,hidden}));
    await ctx.close();
  }
} finally { await browser.close(); }
