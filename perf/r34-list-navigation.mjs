// Run paired built revisions in alternating order. No network service or user data.
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from '../tests/helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',browser=await (apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH});
const origins=[process.env.BASE,'dist'].filter(Boolean);
try{
 for(let n=0;n<Number(process.env.N||4);n++)for(const root of n%2?[...origins].reverse():origins){
  const server=await startPwaBuiltServer({root}),ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],deviceScaleFactor:1,viewport:{width:390,height:844},serviceWorkers:'block'});
  try{
   await ctx.addInitScript(()=>document.addEventListener('click',()=>sessionStorage.__tapClock=Date.now(),true));
   const p=await ctx.newPage();p.setDefaultTimeout(12000);
   async function tapAt(sel){
     const handle=await p.waitForFunction(s=>{
       const e=document.querySelector(s),r=e?.getBoundingClientRect();if(!r?.width||!r.height||e.closest('[inert]'))return;
       const x=r.left+r.width/2,y=r.top+r.height/2;
       return e.contains(document.elementFromPoint(x,y))?{x,y}:null;
     },sel);
     const pos=await handle.jsonValue();await p.touchscreen.tap(pos.x,pos.y);
   }
   if(!apple){const c=await ctx.newCDPSession(p);await c.send('Emulation.setCPUThrottlingRate',{rate:4});await c.send('Network.emulateNetworkConditions',{offline:false,latency:120,downloadThroughput:500000,uploadThroughput:150000});}
   await p.goto(server.origin+'/index.html');
   await p.evaluate(()=>{localStorage.ai_custom_characters=JSON.stringify(Array.from({length:30},(_,i)=>({id:'bench'+i,name:'Bench '+i,createdAt:i+1})));for(let i=0;i<30;i++)localStorage['chat_history_bench'+i]=JSON.stringify([{role:'assistant',text:'hello',time:1700000000000}]);});
   for(const mode of ['cold','warm']){
    // Separate the independently reproduced pre-load lost tap from steady navigation.
    await p.waitForFunction(()=>document.readyState==='complete');
    await tapAt('[data-drag="app_chat"]');
    const row=p.locator('[data-conversation="bench0"] .conversation');
    await row.waitFor({state:'visible'});
    const ms=await p.evaluate(()=>Date.now()-Number(sessionStorage.__tapClock));
    await p.waitForFunction(()=>document.querySelectorAll('#conversationList .conversation').length===30);
    const gaps=await p.evaluate(async()=>{const sc=document.getElementById('conversationList').parentElement,a=[];let prev=performance.now();for(let i=0;i<16;i++){sc.scrollTop=40*(i<=8?i:16-i);await new Promise(r=>requestAnimationFrame(r));const t=performance.now();a.push(Math.round(t-prev));prev=t;}return a;});
    await p.waitForFunction(()=>performance.getEntriesByType('navigation')[0]?.domContentLoadedEventEnd>0);
    await tapAt('.r21-desktop-return');await p.waitForURL(u=>u.pathname==='/index.html',{waitUntil:'commit'});
    await p.locator('[data-drag="app_chat"]').waitFor({state:'visible'});
    const backMs=await p.evaluate(()=>Date.now()-Number(sessionStorage.__tapClock));
    assert.ok(ms>=0&&backMs>=0);
    console.log(JSON.stringify({root,engine:apple?'webkit':'chromium-4x-weak',n,mode,listMs:ms,backMs,scrollMax:Math.max(...gaps),gaps}));
   }
  }finally{await ctx.close();await server.close();}
 }
}finally{await browser.close();}
