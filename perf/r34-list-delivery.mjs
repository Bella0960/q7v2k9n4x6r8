// Controlled cold-delivery experiment: only the two real list helpers use
// compressed, rate-limited HTTP. Not a simulation of a whole mobile network.
import http from 'node:http';
import {gzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from '../tests/helpers/pwa-built-server.mjs';
const engine=process.env.ENGINE==='webkit'?'webkit':'chromium',apple=engine==='webkit';
const browser=await (apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH});
const roots=[process.env.BASE,'dist'].filter(Boolean);
const sleep=ms=>new Promise(ok=>setTimeout(ok,ms));
async function delivery(root){
 const backing=await startPwaBuiltServer({root}),counts=new Map();
 const server=http.createServer(async(req,res)=>{
   try{
    const url=new URL(req.url,backing.origin);if(url.origin!==backing.origin){res.writeHead(400).end();return;}
    const r=await fetch(url),h=Object.fromEntries(r.headers),body=Buffer.from(await r.arrayBuffer());delete h['content-length'];delete h['transfer-encoding'];delete h['connection'];delete h['content-encoding'];
    if(!/^\/shared\/js\/chat-v21-(?:bridge|p0)(?:\.r34)?\.js$/.test(url.pathname)){res.writeHead(r.status,h).end(body);return;}
    const compressed=gzipSync(body);counts.set(url.pathname,(counts.get(url.pathname)||0)+compressed.length);
    await sleep(100);res.writeHead(r.status,{...h,'Content-Encoding':'gzip','Content-Length':compressed.length});
    for(let i=0;i<compressed.length;i+=2048){if(res.destroyed)return;res.write(compressed.subarray(i,i+2048));await sleep(20);}
    res.end();
   }catch(e){if(!res.headersSent)res.writeHead(500);res.end();}
 });
 await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok);});
 return {origin:'http://127.0.0.1:'+server.address().port,counts,close:async()=>{await new Promise(ok=>{server.close(ok);server.closeAllConnections()});await backing.close();}};
}
try{
 for(let n=0;n<Number(process.env.N||4);n++)for(const root of n%2?[...roots].reverse():roots){
  const s=await delivery(root),ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],deviceScaleFactor:1,viewport:{width:390,height:844},serviceWorkers:'block'});
  try{
   await ctx.addInitScript(()=>document.addEventListener('click',e=>{if(e.target.closest('[data-drag="app_chat"]'))sessionStorage.__listClick=Date.now()},true));
   const p=await ctx.newPage();p.setDefaultTimeout(12000);
   if(!apple){const c=await ctx.newCDPSession(p);await c.send('Emulation.setCPUThrottlingRate',{rate:4});}
   await p.goto(s.origin+'/index.html');
   await p.evaluate(()=>{localStorage.ai_custom_characters=JSON.stringify(Array.from({length:30},(_,i)=>({id:'role'+i,name:'Role '+i,createdAt:i+1})));for(let i=0;i<30;i++)localStorage['chat_history_role'+i]=JSON.stringify([{role:'assistant',text:'fixture',time:1700000000000}]);});
   const xy=await p.locator('[data-drag="app_chat"]').evaluate(t=>{const r=t.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;if(!t.contains(document.elementFromPoint(x,y)))throw Error('desktop button is not hit-testable');return{x,y}});
   await p.touchscreen.tap(xy.x,xy.y);
   const ready=await (await p.waitForFunction(()=>{const row=document.querySelector('[data-conversation="role0"] .conversation'),r=row?.getBoundingClientRect();if(!r?.height||!row.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)))return;return Date.now()-Number(sessionStorage.__listClick);})).jsonValue();
   await p.waitForLoadState('load');assert.equal(s.counts.size,2);
   console.log(JSON.stringify({root,engine,n,ready,helperCompressedBytes:[...s.counts.values()].reduce((a,b)=>a+b,0)}));
  }finally{await ctx.close();await s.close();}
 }
}finally{await browser.close();}
