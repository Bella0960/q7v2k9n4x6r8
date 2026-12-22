import assert from 'node:assert/strict';import {chromium,webkit,devices} from 'playwright';import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',baseline=process.env.BASELINE==='1';
const server=await startPwaBuiltServer({root:process.env.DIST||'dist'}),browser=apple?null:await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try{for(const n of (process.env.COUNTS||'800,5000').split(',').map(Number)){
 const profile=apple?mkdtempSync(join(tmpdir(),'memory-index-wpe-')):null,opts={...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'};
 const ctx=apple?await webkit.launchPersistentContext(profile,opts):await browser.newContext(opts);
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-MEMINDEX0001',role:'user',status:'active'}}});return r.continue()});
 await ctx.addInitScript(({n})=>{
  if(!sessionStorage.getItem('memory_index_fixture')){
   sessionStorage.setItem('memory_index_fixture','1');
   localStorage.ai_custom_characters=JSON.stringify([{id:'a',name:'合成记忆甲'},{id:'b',name:'合成记忆乙'}]);
   localStorage.phone_current_contact='a';
   localStorage.chat_history_a=JSON.stringify(Array.from({length:n},(_,i)=>({mid:'hist-'+i,role:i%2?'user':'assistant',text:'合成记录甲-'+String(i).padStart(5,'0'),time:1700000000000+i*1000})));
   localStorage.chat_history_b=JSON.stringify([{mid:'hist-b',role:'user',text:'独立乙记录',time:1700000000000}]);
   localStorage.chat_memories_a=JSON.stringify(Array.from({length:200},(_,i)=>({id:'mem-'+i,content:'合成长期记忆甲-'+i,status:'confirmed',category:'detail'})));
   localStorage.chat_memories_b=JSON.stringify([{id:'mem-b',content:'独立乙长期记忆',status:'confirmed',category:'detail'}]);
  }
  if(!location.pathname.includes('/memory-space/'))return;
  const p=window.__memoryIndexMetrics={history:0,library:0,stats:0};
  const d=Object.getOwnPropertyDescriptor(Element.prototype,'innerHTML');
  Object.defineProperty(Element.prototype,'innerHTML',{...d,set(v){if(Object.hasOwn(p,this.id))p[this.id]++;return d.set.call(this,v)}});
 },{n});
 const page=await ctx.newPage();await page.goto(server.origin+'/index.html');await page.locator('[data-drag=app_memory]').tap();await page.waitForURL('**/memory-space/memory-original-plus-v5.html');await page.locator('[data-role="a"]').waitFor();
 const stat=()=>page.evaluate(()=>({hidden:document.querySelector('#maoIndex').hidden,history:document.querySelectorAll('#history .record').length,library:document.querySelectorAll('#library .record').length,metrics:{...window.__memoryIndexMetrics}}));
 const initial=await stat();console.log(JSON.stringify({n,engine:apple?'webkit':'chromium',stage:'initial',...initial}));
 assert.equal(initial.hidden,true);if(baseline){assert.equal(initial.history,40);assert.equal(initial.library,200);}else{assert.equal(initial.history,0);assert.equal(initial.library,0);assert.deepEqual(initial.metrics,{history:0,library:0,stats:0});}
 await page.locator('.mao-index-trigger').tap();await page.locator('#browse>summary').tap();await page.locator('#manage>summary').tap();
 const open=await stat();assert.equal(open.history,40);assert.equal(open.library,200);
 await page.locator('#query').fill('合成记录甲-00000');await page.waitForFunction(()=>document.querySelectorAll('#history .record').length===1);assert.ok((await page.locator('#history').textContent()).includes('合成记录甲-00000'));
 await page.locator('#query').fill('');await page.locator('#more').tap();await page.waitForFunction(()=>document.querySelectorAll('#history .record').length===80);
 await page.locator('.mao-index-trigger').tap();const closed=await stat();if(!baseline){assert.equal(closed.history,0);assert.equal(closed.library,0);}
 await page.locator('[data-role="b"]').tap();await page.locator('.mao-index-trigger').tap();
 assert.equal((await stat()).history,1);assert.equal((await stat()).library,1);assert.ok((await page.locator('#library').textContent()).includes('独立乙长期记忆'));assert.ok(!(await page.locator('#library').textContent()).includes('长期记忆甲'));
 const integrity=await page.evaluate(()=>[JSON.parse(localStorage.chat_history_a).length,JSON.parse(localStorage.chat_memories_a).length]);
 assert.deepEqual(integrity,[n,200]);await ctx.close();if(profile)rmSync(profile,{recursive:true,force:true});
}}finally{await browser?.close();await server.close()}
