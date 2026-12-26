// DIST=/path/to/dist node perf/chat-switch.mjs
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import http from 'node:http';
import {execFileSync} from 'node:child_process';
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
    const parse=JSON.parse,stats={long,parses:0,parseMs:0,stacks:{}};
    JSON.parse=function(s,...args){
     if(typeof s!=='string'||s.length<2500)return parse.call(this,s,...args);
     const t=performance.now(),v=parse.call(this,s,...args);
     stats.parseMs+=performance.now()-t;
     stats.parses++;
     if(trace){
      const key=new Error().stack.split('\n').slice(1,5).join(' ').replace(/https?:[^ ]+\//g,'');
      stats.stacks[key]=(stats.stacks[key]||0)+1;
     }
     return v;
    };
    window.sample=stats;
    const get=Storage.prototype.getItem;
    stats.reads={};
    Storage.prototype.getItem=function(k){
     const key=String(k).replace(/^.*?(ai_custom_characters|myProfile|chat_history_|v21_chat_settings_|phone_groups|user_masks)/,'$1').replace(/^chat_history_.+$/,'history');
     if(/^(history|ai_custom_characters|myProfile|v21_chat_settings_|phone_groups|user_masks)/.test(key))stats.reads[key]=(stats.reads[key]||0)+1;
     return get.apply(this,arguments);
    };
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
   const log=(op,data)=>console.log(JSON.stringify({engine:engine.name(),op,...data}));
   async function tap(op,selector,target){
    await p.locator(selector).first().tap();
    await p.locator(target).first().waitFor({state:'visible'});
    await p.waitForFunction(()=>window.sample?.readyMs!=null);
    const data=await p.evaluate(async()=>{
     const frames=[];
     for(let i=0;i<3;i++){
      const begin=performance.now();
      await new Promise(requestAnimationFrame);
      frames.push(Math.round(performance.now()-begin));
     }
     return {...sample,publishers:document.querySelectorAll('#composeRoleIndex .role-item').length,ms:Math.round(performance.timeOrigin+performance.now()-sessionStorage.pointerdown),
      click:Math.round(sessionStorage.click-sessionStorage.pointerdown),nodes:document.getElementsByTagName('*').length};
    });
    if(cdp){
      const metrics=(await cdp.send('Performance.getMetrics')).metrics;
      for(const {name,value} of metrics)if(['LayoutDuration','RecalcStyleDuration','ScriptDuration'].includes(name))data[name]=Math.round(value*1000);
    }
    if(cdp)data.heapMiB=+( (await cdp.send('Runtime.getHeapUsage')).usedSize/1048576).toFixed(1);
    if(!cdp && process.platform==='linux'){
     // Dedicated Linux worker only. Report the renderer RSS, never JS heap.
     const processes=execFileSync('ps',['-eo','pid=,ppid=,rss=,comm='],{encoding:'utf8'})
       .trim().split('\n').map(line=>line.trim().split(/\s+/));
     const children=new Set([String(process.pid)]);
     let size;
     do {
       size=children.size;
       for(const [pid,parent] of processes)if(children.has(parent))children.add(pid);
     }while(size!==children.size);
     const renderers=processes.filter(([pid,,rss,name])=>children.has(pid)&&name==='WPEWebProcess'&&Number(rss)>0);
     if(renderers.length===1)data.rendererRssMiB=+(Number(renderers[0][2])/1024).toFixed(1);
    }
    log(op,data);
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
   for(const id of process.env.COMPOSER_ONLY ? [] : ['r0','r1']){
    assert.equal(await p.locator('[data-conversation]').count(),80);
    await tap('open-'+id,row(id),'#p-chat.active #chatStream [data-archive-message="2999"]');
    await p.waitForFunction(id=>window.MaoV21Chat?.current()?.id===id&&window.chatLoadedRange?.().list.length===3000,id);
    assert.ok((await p.locator('#chatStream').textContent()).includes(id+' 历史消息 2999'));
    if(id==='r1'){
     const scroll=await p.evaluate(async()=>{
      const s=document.querySelector('#chatStream'),gaps=[];
      let prev=performance.now();
      for(let i=0;i<40;i++){
       s.scrollTop=Math.max(0,s.scrollTop-240);
       await new Promise(requestAnimationFrame);
       const now=performance.now();gaps.push(now-prev);prev=now;
      }
      gaps.sort((a,b)=>a-b);
      return {p50:gaps[19],p95:gaps[37],max:gaps[39],start:chatLoadedRange().start,rows:s.querySelectorAll('[data-archive-message]').length};
     });
     log('scroll',scroll);assert.ok(scroll.rows>28);
    }
    await tap('return','#p-chat .chat-head button',row('r0'));
   }
   if(process.env.COMPOSER_ONLY){
    await p.goto(origin+'/chat/v21/r21.html?page=moments');
    await p.locator('#p-moments.active .rootnav button[onclick*="composeMoment"]').tap();
    const roles=p.locator('#p-composeMoment.active #composeRoleIndex .role-item');
    await roles.first().waitFor();
    assert.equal(await roles.count(),81);
    assert.equal(await p.evaluate(()=>window.__R4_MOMENT_PUBLISHER__.id),'me');
    await roles.nth(2).tap();
    assert.equal(await p.evaluate(()=>window.__R4_MOMENT_PUBLISHER__.id),'r1');
    log('composer',{roles:81,selected:'r1'});
   }
   assert.deepEqual(errors,[]);
  }finally{await browser.close();}
 }
}finally{server.close();}
