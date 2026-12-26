// DIST=/path/to/dist node perf/frame-attribution.mjs
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import http from 'node:http';
import fs from 'node:fs/promises';
import worker from '../worker.js';
const direct=!!process.env.DIRECT;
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
 if(direct){
  if(req.headers.host!==new URL(origin).host)return res.writeHead(403).end();
  if(req.url.startsWith('/api/'))return res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify(req.url==='/api/accounts/me'?{ok:true,account:fixture}:{ok:false}));
 }
 const r=await worker.fetch(new Request('http://'+req.headers.host+req.url,{headers:req.headers,method:req.method}),env);
 if(direct)res.setHeader('cache-control','no-store');
 res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));
 }catch{res.writeHead(500).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
try {
 for(const engine of [chromium,webkit]){
  if(process.env.ENGINE && engine.name()!==process.env.ENGINE)continue;
  const browser=await engine.launch(direct?{proxy:{server:origin,bypass:'127.0.0.1'}}:{});
  try{
   const ctx=await browser.newContext({...devices[engine===chromium?'Pixel 7':'iPhone 13'],viewport:{width:390,height:844},serviceWorkers:'block'});
   await ctx.addCookies([{name:'mao_synthetic',value:'1',url:origin}]);
   if(!direct)await ctx.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(u.origin!==origin)return r.abort();
    if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:fixture}});
    if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});
    return r.continue();
   });
   await ctx.addInitScript(trace=>{
    const now=()=>performance.timeOrigin+performance.now();
    for(const event of ['pointerdown','click'])addEventListener(event,()=>sessionStorage[event]=now(),true);
    if(!location.pathname.endsWith('/r21.html'))return;
    const t=()=>Math.round(performance.now());
    const stats=window.sample={init:t(),frames:[],events:[],tasks:[]};
    if(trace){
     for(const event of ['DOMContentLoaded','load'])addEventListener(event,()=>stats.events.push([event,t()]));
     document.addEventListener('load',e=>{
      if(e.target.tagName==='SCRIPT')stats.events.push([e.target.src.split('/').pop().split('?')[0],t()]);
     },true);
     for(const type of ['longtask','long-animation-frame']){
      if(PerformanceObserver.supportedEntryTypes.includes(type))new PerformanceObserver(l=>{
       for(const e of l.getEntries())stats.tasks.push([type,Math.round(e.startTime),Math.round(e.duration),
        e.scripts?.map(x=>[x.sourceURL.split('/').pop().split('?')[0],x.sourceFunctionName,x.invoker,Math.round(x.duration),Math.round(x.forcedStyleAndLayoutDuration)])]);
      }).observe({type,buffered:true});
     }
     const desc=Object.getOwnPropertyDescriptor(Element.prototype,'innerHTML');
     Object.defineProperty(Element.prototype,'innerHTML',{...desc,set(html){
      const start=t();
      desc.set.call(this,html);
      const end=t();
      if(this.id==='chatStream'||end-start>=10)stats.events.push([this.id||this.tagName,start,end,html.length]);
     }});
    }
    const frame=()=>{
     const time=t();
     if(trace)performance.mark('chatFrame'+stats.frames.length);
     stats.frames.push(time);
     if(window.MaoV21Chat?.current()?.id && window.chatLoadedRange?.()?.list.length===3000){
      stats.detect=time;
      requestAnimationFrame(()=>{
       stats.ready=t();
       stats.offset=Math.round(performance.timeOrigin-sessionStorage.pointerdown);
       stats.readyMs=stats.ready+stats.offset;
      });
     }else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
   },!!process.env.TRACE);
   const p=await ctx.newPage(),errors=[];
   p.setDefaultTimeout(90000);
   p.on('pageerror',e=>errors.push(e.message));
   const cdp=engine===chromium?await ctx.newCDPSession(p):null;
   const rate=Number(process.env.RATE||4);
   if(cdp)await cdp.send('Emulation.setCPUThrottlingRate',{rate});
   const trace=!!process.env.TRACE;
   const folder=process.env.OUT||'/tmp';
   async function open(id){
    const events=[];
    const collect=({value})=>events.push(...value);
    if(cdp&&trace){
     cdp.on('Tracing.dataCollected',collect);
     await cdp.send('Tracing.start',{categories:'devtools.timeline,blink.user_timing,toplevel,disabled-by-default-devtools.timeline.stack',transferMode:'ReportEvents'});
    }
    await p.locator(row(id)).first().tap();
    const last=p.locator('#p-chat.active #chatStream [data-archive-message="2999"]').first();
    await last.waitFor({state:'visible'});
    await p.waitForFunction(()=>window.sample?.readyMs!=null);

    const data=await p.evaluate(()=>{
     const nav=performance.getEntriesByType('navigation')[0];
     const {responseStart,domInteractive,domContentLoadedEventEnd,loadEventEnd}=nav;
     const bounds=document.querySelector('#chatStream [data-archive-message="2999"]').getBoundingClientRect();
     return {...sample,check:Math.round(performance.now()),nav:[responseStart,domInteractive,domContentLoadedEventEnd,loadEventEnd].map(Math.round),
      bounds:[bounds.top,bounds.bottom].map(Math.round),paints:performance.getEntriesByType('paint').map(e=>[e.name,Math.round(e.startTime)])};
    });
    if(cdp&&trace){
     const done=new Promise(resolve=>cdp.once('Tracing.tracingComplete',resolve));
     await cdp.send('Tracing.end');await done;
     cdp.off('Tracing.dataCollected',collect);
     await fs.writeFile(folder+'/'+id+'.json',JSON.stringify(events));
    }
    await p.screenshot({path:folder+'/'+engine.name()+'-'+id+'.png',scale:'css'});
    const shot=await p.evaluate(()=>Math.round(performance.now()));
    console.log(JSON.stringify({engine:engine.name(),id,trace,direct,rate:cdp?rate:1,...data,shot}));
   }
   await p.goto(origin+'/chat/v21/home.html',{waitUntil:'domcontentloaded'});
   await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready);
   await p.evaluate(()=>{
    if(!sessionStorage.fixture){
     const roles=Array.from({length:80},(_,i)=>({id:'r'+i,name:'角色'+i,createdAt:i+1}));
     localStorage.ai_custom_characters=JSON.stringify(roles);
     for(const {id} of roles){
      localStorage['chat_history_'+id]=JSON.stringify(Array.from({length:['r0','r1'].includes(id)?3000:80},(_,i)=>({
       mid:id+'-'+i,role:i%2?'assistant':'user',type:'text',text:id+' 历史消息 '+i,time:1700000000000+i*1000
      })));
     }
     sessionStorage.fixture='1';
    }
   });

   const row=id=>'[data-conversation="'+id+'"] .conversation';
   await p.reload();await p.locator(row('r0')).waitFor();
   for(const id of ['r0','r1']){
    assert.equal(await p.locator('[data-conversation]').count(),80);
    await open(id);
    await p.waitForFunction(id=>window.MaoV21Chat?.current()?.id===id&&window.chatLoadedRange?.().list.length===3000,id);
    assert.ok((await p.locator('#chatStream').textContent()).includes(id+' 历史消息 2999'));
    await p.locator('#p-chat .chat-head button').first().tap();
    await p.locator(row('r0')).waitFor();
   }
   assert.deepEqual(errors,[]);
  }finally{await browser.close();}
 }
}finally{server.close();}
