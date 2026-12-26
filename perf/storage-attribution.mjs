// DIST=/path/to/dist node perf/storage-attribution.mjs
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import http from 'node:http';
import fs from 'node:fs/promises';
import worker from '../worker.js';
const root=process.env.DIST||'dist';
const fixture={id:'MAO-TESTTESTTEST0001',username:'QA Synthetic',role:'user',status:'active'};
const env={ASSETS:{async fetch(req){
 const u=new URL(req.url), name=u.pathname.replace(/^\//,'')||'index.html';
 if(name.includes('..'))return new Response(null,{status:400});
 const types={html:'text/html',js:'text/javascript',mjs:'text/javascript',css:'text/css',json:'application/json',png:'image/png',svg:'image/svg+xml',woff2:'font/woff2',webp:'image/webp'};
 try{return new Response(await fs.readFile(root+'/'+name),{headers:{'content-type':types[name.split('.').at(-1)]||'application/octet-stream','access-control-allow-origin':'*'}})}catch{return new Response(null,{status:404});}
}},CLOUD_DB:{idFromName:()=>1,get:()=>({fetch:async r=>new URL(r.url).pathname==='/api/accounts/me'&&r.headers.get('cookie')?.includes('mao_synthetic=1')?Response.json({ok:true,account:fixture}):Response.json({ok:false},{status:401})})}};
const server=http.createServer(async(req,res)=>{
 try{
 const r=await worker.fetch(new Request('http://'+req.headers.host+req.url,{headers:req.headers,method:req.method}),env);
 res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));
 }catch{res.writeHead(500).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
try {
 for(const engine of [chromium,webkit]){
  if(process.env.ENGINE && engine.name()!==process.env.ENGINE)continue;
  const browser=await engine.launch();
  try{
   const ctx=await browser.newContext({...devices[engine===chromium?'Pixel 7':'iPhone 13'],viewport:{width:390,height:844},serviceWorkers:'block'});
   await ctx.addCookies([{name:'mao_synthetic',value:'1',url:origin}]);
   await ctx.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(u.origin!==origin)return r.abort();
    if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:fixture}});
    if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});
    return r.continue();
   });
   await ctx.addInitScript(trace=>{
    const now=()=>performance.timeOrigin+performance.now();
    for(const event of ['pointerdown','click'])addEventListener(event,()=>sessionStorage[event]=now(),true);
    const long=PerformanceObserver.supportedEntryTypes.includes('longtask')?[]:null;
    if(long)new PerformanceObserver(l=>long.push(...l.getEntries().map(e=>Math.round(e.duration)))).observe({type:'longtask',buffered:true});
    const stats=window.sample={long};
    if(trace){
     const buckets=stats.cost={};
     let pending;
     const parse=JSON.parse;
     JSON.parse=function(raw,...args){
      const hit=pending;
      pending=null;
      if(!hit || !raw || hit.raw!==raw)return parse.call(this,raw,...args);
      const t=performance.now();
      try{return parse.call(this,raw,...args);}
      finally{hit.bucket.parseMs+=performance.now()-t;hit.bucket.parses++;}
     };
     const native=Storage.prototype.getItem;
     Storage.prototype.getItem=function(key){
         pending=null;
         const match=typeof key==='string' && /(?:^|__)(chat_history_|v21_chat_settings_)r[0-9]+$/.exec(key);
         if(!match)return native.apply(this,arguments);
         const group=match[1]==='chat_history_'?'history':'settings';
         const bucket=buckets[group]??={calls:0,hits:0,chars:0,getMs:0,parses:0,parseMs:0};
         const start=performance.now();
         const raw=native.apply(this,arguments);
         bucket.getMs+=performance.now()-start;
         bucket.calls++;
         if(raw!=null){
          bucket.hits++;bucket.chars+=raw.length;
          pending={bucket,raw};
         }
         return raw;
     };
    }
    let maxGap=0;
    let last=performance.now();
    const frame=()=>{
      const t=performance.now();
      maxGap=Math.max(maxGap,t-last);last=t;
      const path=location.pathname;
      const ready=path.endsWith('/r21.html') ? window.MaoV21Chat?.current()?.id && window.chatLoadedRange?.()?.list.length===3000 :
        document.querySelector('[data-conversation="r0"]');
      if(!ready || !document.body)requestAnimationFrame(frame);
      else requestAnimationFrame(()=>{
       stats.readyMs=Math.round(now()-sessionStorage.pointerdown);
       if(trace)stats.atReady=structuredClone(stats.cost);
       stats.frameGap=Math.round(maxGap);
      });
    };
    requestAnimationFrame(frame);
   },!!process.env.TRACE);
   const p=await ctx.newPage(),errors=[];
   p.setDefaultTimeout(90000);
   p.on('pageerror',e=>errors.push(e.message));
   const cdp=engine===chromium?await ctx.newCDPSession(p):null;
   if(cdp)await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
   if(cdp)await cdp.send('Performance.enable');
   const log=(op,data)=>console.log(JSON.stringify({engine:engine.name(),version:browser.version(),probe:!!process.env.TRACE,op,...data}));
   async function tap(op,selector,target){
    await p.locator(selector).first().tap();
    await p.locator(target).first().waitFor({state:'visible'});
    await p.waitForFunction(()=>window.sample?.readyMs!=null);
    const data=await p.evaluate(()=>({...sample,visibleCheckMs:Math.round(performance.timeOrigin+performance.now()-sessionStorage.pointerdown)}));
    if(process.env.TRACE){
     assert.ok(data.atReady?.history?.calls);
     if(op==='return')assert.equal(data.atReady.history.parses,80);
     else assert.ok(data.atReady.settings.calls>0);
    }
    log(op,data);
   }
   await p.goto(origin+'/chat/v21/home.html',{waitUntil:'domcontentloaded'});
   await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready);
   await p.evaluate(withSettings=>{
    if(!sessionStorage.fixture){
     const roles=Array.from({length:80},(_,i)=>({id:'r'+i,name:'角色'+i,createdAt:i+1}));
     localStorage.ai_custom_characters=JSON.stringify(roles);
     for(const {id} of roles){
      localStorage['chat_history_'+id]=JSON.stringify(Array.from({length:['r0','r1'].includes(id)?3000:80},(_,i)=>({
       mid:id+'-'+i,role:i%2?'assistant':'user',type:'text',text:id+' 历史消息 '+i,time:1700000000000+i*1000
      })));
     }
     if(withSettings)for(const id of ['r0','r1'])localStorage.setItem('v21_chat_settings_'+id,JSON.stringify({remark:'角色'+id.slice(1)}));
     sessionStorage.fixture='1';
    }
   },!!process.env.SETTINGS);

   const row=id=>'[data-conversation="'+id+'"] .conversation';
   await p.reload();await p.locator(row('r0')).waitFor();
   for(const id of process.env.REPLAY ? [] : ['r0','r1']){
    assert.equal(await p.locator('[data-conversation]').count(),80);
    await tap('open-'+id,row(id),'#p-chat.active #chatStream [data-archive-message="2999"]');
    await p.waitForFunction(id=>window.MaoV21Chat?.current()?.id===id&&window.chatLoadedRange?.().list.length===3000,id);
    assert.ok((await p.locator('#chatStream').textContent()).includes(id+' 历史消息 2999'));
    await tap('return','#p-chat .chat-head button',row('r0'));
   }
   if(process.env.REPLAY){
    assert.ok(!process.env.TRACE);
    const times=await p.evaluate(()=>{
     function measure(keys,reps){
      const t=performance.now();
      let hits=0;
      for(let n=0;n<reps;n++)for(const key of keys)if(localStorage.getItem(key)!=null)hits++;
      return {hits,reps,msPerBatch:(performance.now()-t)/reps};
     }
     return {
      history:measure(Array.from({length:80},(_,i)=>'chat_history_r'+i),10),
      settings:measure(Array(21).fill('v21_chat_settings_r0'),200)
     };
    });
    assert.equal(times.history.hits,800);
    assert.equal(times.settings.hits,process.env.SETTINGS?4200:0);
    log('warm-scope-replay',times);
   }
   assert.deepEqual(errors,[]);
  }finally{await browser.close();}
 }
}finally{server.close();}
