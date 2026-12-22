import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',browser=await(apple?webkit:chromium).launch({executablePath:apple?undefined:process.env.CHROMIUM_PATH});
const server=await startPwaBuiltServer();
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
 await ctx.route('**/*',r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
 await ctx.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}}));
 await ctx.addInitScript(()=>{
   const RealDate=Date;let now=new RealDate(2026,11,31,23,58,30).getTime();window.Date=class extends RealDate{constructor(...arg){super(...(arg.length?arg:[now]))}static now(){return now}};
   let hidden=false;Object.defineProperties(document,{hidden:{configurable:true,get:()=>hidden},visibilityState:{configurable:true,get:()=>hidden?'hidden':'visible'}});
   window.__timeHidden=v=>{hidden=v;document.dispatchEvent(new Event('visibilitychange'))};
   const originalSet=setTimeout,originalClear=clearTimeout,oldInterval=setInterval,tracked=new Map(),old=[];
   window.setTimeout=function(fn,ms,...rest){if(fn?.name!=='updateDesktopDateWidgets')return originalSet.call(window,fn,ms,...rest);let id;id=originalSet(()=>{tracked.delete(id);fn(...rest)},ms);tracked.set(id,{fn,ms});return id};
   window.clearTimeout=function(id){tracked.delete(id);return originalClear.call(window,id)};
   window.setInterval=function(fn,ms,...rest){const src=String(fn);if(src.includes('pad(d.getHours())')||src.includes('renderedDay === dayKey')||src.includes('!eventEl.isContentEditable'))old.push({ms,name:fn.name});return oldInterval.call(window,fn,ms,...rest)};
   window.__timeState=()=>({old:old.slice(),timers:[...tracked.values()].map(x=>x.ms),small:document.getElementById('clTime')?.textContent,large:document.getElementById('clgTime')?.textContent,month:document.getElementById('calMonth')?.textContent,day:document.querySelector('#calGrid .today')?.textContent,days:document.getElementById('ctDays')?.textContent});
   window.__advanceClock=(ms,fire=true)=>{now+=ms;if(fire){let x=[...tracked.entries()][0];if(x){clearTimeout(x[0]);x[1].fn()}}};
   if(!localStorage.getItem('__desktop_date_fixture')){localStorage.setItem('__desktop_date_fixture','1');localStorage.setItem('ds_layout_v14',JSON.stringify({v:14,pages:[['clock'],['calendar','countdown'],['app_library'],['clock-lg']],dock:['app_chat'],removed:['app_envelope']}));localStorage.setItem('ds_countdown_v1',JSON.stringify({event:'合成目标',target:'2027-01-02'}))}
 });
 const page=await ctx.newPage();page.setDefaultTimeout(15000);await page.goto(server.origin+'/index.html');const read=()=>page.evaluate(()=>window.__timeState());
 await page.locator('[data-drag="clock"]').waitFor();await page.waitForTimeout(350);const first=await read();console.log('initial',first);
 if(process.env.BASELINE==='1'){assert.deepEqual(first.old.map(x=>x.ms).sort((a,b)=>a-b),[1000,60000,60000]);await ctx.close();}
 else{
   await page.waitForFunction(()=>window.__timeState().timers.length===1&&document.getElementById('clTime').textContent==='23:58');assert.deepEqual((await read()).old,[]);
   assert.ok((await read()).timers[0]>=30000&&(await read()).timers[0]<=30100);
   assert.equal((await read()).large,'--:--');assert.equal((await read()).day,undefined);
   await page.evaluate(()=>window.__advanceClock(60000));assert.equal((await read()).small,'23:59');
   async function go(index){await page.locator('.page-dots .dot').nth(index).tap();await page.waitForFunction(i=>{const h=document.getElementById('homeScreen');return Math.abs(h.scrollLeft-i*h.clientWidth)<2},index);await page.waitForTimeout(200)}
   await go(1);await page.waitForFunction(()=>window.__timeState().day==='31');const date=await read();console.log('dates only',date);assert.equal(date.month,'DECEMBER');assert.equal(date.days,'2');assert.ok(date.timers[0]>=30000&&date.timers[0]<=30100);
   await page.evaluate(()=>window.__advanceClock(30000));let midnight=await read();console.log('midnight',midnight);assert.equal(midnight.day,'1');assert.equal(midnight.month,'JANUARY');assert.equal(midnight.days,'1');assert.ok(midnight.timers[0]>=86400000);
   await page.evaluate(()=>window.__timeHidden(true));assert.deepEqual((await read()).timers,[]);
   await page.evaluate(()=>window.__advanceClock(86400000,false));assert.equal((await read()).day,'1');
   await page.evaluate(()=>window.__timeHidden(false));assert.equal((await read()).day,'2');assert.equal((await read()).days,'0');
   await go(2);await page.waitForFunction(()=>window.__timeState().timers.length===0);
   await go(3);await page.waitForFunction(()=>window.__timeState().large==='00:00'&&window.__timeState().timers.length===1);
   await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));assert.deepEqual((await read()).timers,[]);await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await page.waitForTimeout(50);assert.deepEqual((await read()).timers,[]);
   await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')));assert.equal((await read()).timers.length,1);
   console.log('PASS visible-only shared desktop date timers, minute/day boundaries, hidden/resume, true page navigation');await ctx.close();
 }
}finally{await browser.close();await server.close();}
