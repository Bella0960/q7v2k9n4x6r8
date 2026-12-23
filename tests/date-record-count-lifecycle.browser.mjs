import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',browser=await(apple?webkit:chromium).launch({executablePath:apple?undefined:process.env.CHROMIUM_PATH});
const server=await startPwaBuiltServer();
try{
const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
await ctx.route('**/*',r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
await ctx.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}}));
await ctx.addInitScript(()=>{if(!localStorage.getItem('_countFixture')){localStorage.setItem('_countFixture','1');localStorage.ai_custom_characters=JSON.stringify([{id:'scene-a',name:'测试赴约',persona:'测试'}]);}
if(!location.pathname.endsWith('/chat/date/date.html'))return;let hidden=false;Object.defineProperties(document,{visibilityState:{configurable:true,get:()=>hidden?'hidden':'visible'},hidden:{configurable:true,get:()=>hidden}});window.__dateCountHidden=v=>{hidden=v;document.dispatchEvent(new Event('visibilitychange'))};});
const p=await ctx.newPage();await p.goto(server.origin+'/chat/date/date.html?id=scene-a');await p.locator('#dateInput').waitFor();await p.locator('#recordCount').waitFor({state:'attached'});
await p.waitForTimeout(600);await p.evaluate(()=>{let n=0;new MutationObserver(rs=>n+=rs.length).observe(document.querySelector('#recordCount'),{childList:true,characterData:true,subtree:true});window.__recordProbe=()=>({writes:n,count:document.querySelector('#recordCount').textContent,story:document.querySelector('#story').querySelectorAll('.text-block').length})});
const read=()=>p.evaluate(()=>window.__recordProbe());
const begin=await read();await p.waitForTimeout(4500);const visible=await read();await p.evaluate(()=>window.__dateCountHidden(true));await p.waitForTimeout(4500);const hidden=await read();console.log('count samples',begin,visible,hidden);
if(process.env.BASELINE==='1'){assert.ok(visible.writes>begin.writes);assert.ok(hidden.writes>visible.writes);}
else{assert.equal(visible.writes,begin.writes);assert.equal(hidden.writes,visible.writes);
await p.evaluate(()=>{const el=document.createElement('div');el.id='count-probe-row';el.className='text-block';document.querySelector('#story').append(el);});await p.waitForTimeout(150);assert.equal((await read()).writes,hidden.writes);
await p.evaluate(()=>window.__dateCountHidden(false));await p.waitForFunction(()=>window.__recordProbe().count===String(window.__recordProbe().story).padStart(2,'0'));
const resume=await read();assert.equal(resume.writes,hidden.writes+1);await p.evaluate(()=>document.querySelector('#count-probe-row').remove());await p.waitForFunction(()=>window.__recordProbe().count===String(window.__recordProbe().story).padStart(2,'0'));assert.equal((await read()).writes,resume.writes+1);console.log('PASS record count writes only on visible content changes');}
await ctx.close();
}finally{await browser.close();await server.close();}
