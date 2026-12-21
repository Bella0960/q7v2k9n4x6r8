import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit';
const b=await (apple?webkit:chromium).launch(apple?{}:{executablePath:process.env.CHROMIUM_PATH||undefined});
const s=await startPwaBuiltServer({root:process.env.DIST||'dist'});
try{
 const c=await b.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
 await c.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}}));
 await c.route(u=>u.origin!==new URL(s.origin).origin,r=>r.abort());
 await c.addInitScript(()=>{
  if(!localStorage.ai_custom_characters)localStorage.ai_custom_characters=JSON.stringify([{id:'R',name:'验收角色',createdAt:1}]);
  if(!localStorage.chat_history_R)localStorage.chat_history_R=JSON.stringify(Array.from({length:800},(_,i)=>({mid:'R'+i,role:i%2?'user':'assistant',type:'text',text:'合成 '+i,time:1700000000000+i*1000})));
 });
 const p=await c.newPage();p.setDefaultTimeout(12000);
 await p.goto(s.origin+'/chat/v21/r21.html?chat=R&name='+encodeURIComponent('验收角色')+'&type=role');
 await p.waitForFunction(()=>document.querySelectorAll('#chatStream .msg').length===800);
 await p.evaluate(()=>{
  let globalScans=0; const orig=document.querySelectorAll;
  document.querySelectorAll=function(query){if(String(query).startsWith('.ticket-title,.ticket-foot'))globalScans++;return orig.call(this,query);};
  window.__scans=()=>globalScans;
  const label=document.createElement('span');label.className='msg-meta';label.id='synthetic-label';label.textContent='FILE';
  document.querySelector('#chatStream .msg:last-of-type').append(label);
 });
 const label=p.locator('#synthetic-label');
 await label.evaluate(async el=>{await new Promise(r=>queueMicrotask(r));});
 assert.equal(await label.getAttribute('data-translate-ready'),'1');
 const scans=await p.evaluate(()=>window.__scans());
 assert.equal(scans,0,'chat-only mutation must not scan full screen');
 // Trusted user-facing click behavior remains in both directions.
 await label.evaluate(el=>el.click());await p.waitForFunction(()=>document.getElementById('synthetic-label').textContent.includes('文件'));
 await label.evaluate(el=>el.click());await p.waitForFunction(()=>document.getElementById('synthetic-label').textContent==='FILE');
 await label.evaluate(el=>{el.textContent='DATE';});
 await label.evaluate(el=>el.click());await p.waitForFunction(()=>document.getElementById('synthetic-label').textContent.includes('日期'));
 const n=await p.evaluate(()=>{const el=document.createElement('span');el.id='synthetic-global-title';el.className='sysheader';el.innerHTML='<span>SETTINGS</span>';document.querySelector('#p-home').append(el);return window.__scans()});
 assert.equal(await p.locator('#synthetic-global-title span').getAttribute('data-translate-ready'),'1');
 assert.ok(await p.evaluate(()=>window.__scans())>n,'elsewhere retains previous global label behavior');
 const appendCount=await p.evaluate(()=>{
  const row=document.createElement('div');row.id='synthetic-append';row.className='msg';
  row.innerHTML='<span class="msg-meta">FILE</span>';
  document.getElementById('chatStream').append(row);
  return window.__scans();
 });
 assert.equal(await p.locator('#synthetic-append span').getAttribute('data-translate-ready'),'1');
 assert.equal(await p.evaluate(()=>window.__scans()),appendCount);
 await p.locator('#synthetic-append').evaluate(el=>el.remove());
 assert.equal(await p.locator('#chatStream .msg').count(),800);
 assert.equal(await p.locator('#p-chat').getAttribute('aria-hidden'),'false');
 console.log('PASS scoped chat translations and unchanged global label observer, 800 rows, '+(apple?'WebKit':'Chromium'));
}finally{await b.close();await s.close();}
