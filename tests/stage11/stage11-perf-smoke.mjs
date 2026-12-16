// Stage 11 performance smoke on the current build. Run with STAGE11_BASE, optional STAGE11_OUT.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
const BASE=process.env.STAGE11_BASE||'http://127.0.0.1:4188';
const OUT=process.env.STAGE11_OUT||'.';
const ROLES=[{id:'r1',name:'林晚',persona:'自由插画师',tone:'自然简短',replyBubbleMode:'single',worldBookIds:['wb1'],createdAt:1}];
const BASE_SEED={ai_custom_characters:JSON.stringify(ROLES),myProfile:JSON.stringify({name:'阿毛',nickname:'阿毛'}),phone_worldbooks:JSON.stringify([{id:'wb1',title:'白猫团子',content:'林晚养了一只白猫。'}]),chat_worldbooks_r1:JSON.stringify(['wb1']),phone_groups:'[]',chat_history_r1:JSON.stringify(Array.from({length:20},(_,i)=>({role:i%2?'assistant':'user',text:'这是第 '+(i+1)+' 条消息，用于性能测量。',time:Date.now()-(20-i)*60000}))),maomao_diary_entries_v1:'[]'};
const HUGE=JSON.stringify(Array.from({length:120},(_,i)=>({role:i%2?'assistant':'user',text:'历史消息 '+(i+1)+'：用于 120 条长列表性能测量。',time:Date.now()-(120-i)*60000})));
const browser=await chromium.launch({headless:true});
async function measure(label,route,extraSeed={},viewport={width:390,height:844},cycles=3){
 const samples=[];
 for(let i=0;i<cycles;i++){
  const ctx=await browser.newContext({viewport,isMobile:true,hasTouch:true,deviceScaleFactor:2});
  await ctx.addInitScript(seed=>{if(localStorage.getItem('__perfseed'))return;localStorage.setItem('__perfseed','1');for(const[k,v]of Object.entries(seed))localStorage.setItem(k,v);},{...BASE_SEED,...extraSeed});
  const page=await ctx.newPage();
  const cdp=await ctx.newCDPSession(page);
  await cdp.send('Performance.enable');
  await page.addInitScript(()=>{window.__lt=[];try{new PerformanceObserver(l=>{for(const e of l.getEntries())window.__lt.push(Math.round(e.duration));}).observe({entryTypes:['longtask']});}catch(e){}});
  const t0=Date.now();
  await page.goto(BASE+route,{waitUntil:'domcontentloaded',timeout:30000});
  await page.waitForTimeout(1600);
  const data=await page.evaluate(()=>({lt:window.__lt||[],dom:document.getElementsByTagName('*').length,ready:Math.round(performance.getEntriesByType('navigation')[0]?.domContentLoadedEventEnd||0),load:Math.round(performance.getEntriesByType('navigation')[0]?.loadEventEnd||0)}));
  const heap=await cdp.send('Runtime.getHeapUsage');
  samples.push({...data,heapMB:+(heap.usedSize/1048576).toFixed(2),wall:Date.now()-t0});
  await ctx.close();
 }
 const med=k=>samples.map(s=>s[k]).sort((a,b)=>a-b)[Math.floor(samples.length/2)];
 const ltTotal=samples.map(s=>s.lt.reduce((a,b)=>a+b,0)).sort((a,b)=>a-b);
 const result={label,route,samples,median:{ready:med('ready'),load:med('load'),ltCount:samples.map(s=>s.lt.length).sort((a,b)=>a-b)[1],ltTotal:ltTotal[1],heapMB:med('heapMB'),dom:med('dom')}};
 console.log(label,JSON.stringify(result.median));
 return result;
}
const out=[];
out.push(await measure('390-home','/index.html'));
out.push(await measure('390-chat-list','/chat/chat/chat.html'));
out.push(await measure('390-chat-detail','/chat/chat/chat-detail.html?id=r1'));
out.push(await measure('390-chat-detail-120','/chat/chat/chat-detail.html?id=r1',{chat_history_r1:HUGE}));
// repeated navigation: 8 cycles, one context
const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
await ctx.addInitScript(seed=>{if(localStorage.getItem('__perfseed'))return;localStorage.setItem('__perfseed','1');for(const[k,v]of Object.entries(seed))localStorage.setItem(k,v);},BASE_SEED);
const page=await ctx.newPage(); const cdp=await ctx.newCDPSession(page); await cdp.send('Performance.enable');
const nav=[]; const routes=['/index.html','/chat/chat/chat.html','/chat/chat/chat-detail.html?id=r1','/profile/profile.html'];
for(let i=0;i<8;i++){
 await page.goto(BASE+routes[i%routes.length],{waitUntil:'domcontentloaded'});
 await page.waitForTimeout(450);
 const dom=await page.evaluate(()=>document.getElementsByTagName('*').length);
 const heap=await cdp.send('Runtime.getHeapUsage');
 nav.push({cycle:i+1,route:routes[i%routes.length],dom,heapMB:+(heap.usedSize/1048576).toFixed(2)});
}
console.log('nav8',JSON.stringify(nav));
out.push({label:'nav8',samples:nav});
// 390 chat detail listener stability (open/close plus panel via DOM clicks)
await page.goto(BASE+'/chat/chat/chat-detail.html?id=r1',{waitUntil:'domcontentloaded'}); await page.waitForTimeout(1000);
const list=await page.evaluate(async()=>{
 const counts=()=>({win:typeof getEventListeners==='function'?getEventListeners(window).length:null,doc:typeof getEventListeners==='function'?getEventListeners(document).length:null,dom:document.getElementsByTagName('*').length});
 const before=counts();
 for(let i=0;i<20;i++){const b=document.querySelector('[data-action="plus"],[data-action="toggle-plus"],#plusBtn,.chat-plus-btn'); if(b){b.click();await new Promise(r=>setTimeout(r,30));b.click();await new Promise(r=>setTimeout(r,30));}}
 return {before,after:counts()};
});
console.log('listeners',JSON.stringify(list)); out.push({label:'listeners',...list});
await ctx.close();
fs.mkdirSync(OUT,{recursive:true});
fs.writeFileSync(path.join(OUT,'stage11-perf-smoke.json'),JSON.stringify({build:new Date().toISOString(),base:BASE,results:out},null,2));
await browser.close();
