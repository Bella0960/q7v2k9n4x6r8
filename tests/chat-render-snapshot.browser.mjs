import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',baseline=process.env.BASELINE==='1';
const server=await startPwaBuiltServer({root:process.env.DIST||'dist'}),browser=apple?null:await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try {for(const n of (process.env.COUNTS||'800,1600,5000').split(',').map(Number)){
 const profile=apple?mkdtempSync(join(tmpdir(),'mao-snapshot-wpe-')):null, opts={...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'};
 const ctx=apple?await webkit.launchPersistentContext(profile,opts):await browser.newContext(opts);
 let releaseModel;const gate=new Promise(r=>releaseModel=r);let modelCalls=0;
 await ctx.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-SNAPTEST0001',role:'user',status:'active'}}});if(u.pathname.startsWith('/__snapshot_model/')){modelCalls++;await gate;return r.fulfill({status:200,contentType:'text/event-stream',body:'data: '+JSON.stringify({choices:[{delta:{content:'合成快照回复。'}}]})+'\n\ndata: [DONE]\n\n'});}return r.continue()});
 await ctx.addInitScript(({n})=>{
  const p=window.__snapProbe={active:false,parse:0,stringify:0,read:0};
  const jp=JSON.parse,js=JSON.stringify,get=Storage.prototype.getItem;
  JSON.parse=function(v,...a){if(p.active&&typeof v==='string'&&v.length>10000&&/"mid"\s*:\s*"snap-/.test(v))p.parse++;return jp.call(this,v,...a)};
  JSON.stringify=function(v,...a){if(p.active&&Array.isArray(v)&&v.length>100&&String(v[0]?.mid||'').startsWith('snap-'))p.stringify++;return js.call(this,v,...a)};
  Storage.prototype.getItem=function(k){if(p.active&&String(k).endsWith('chat_history_A'))p.read++;return get.call(this,k)};
  if(sessionStorage.getItem('_snap_seeded'))return;sessionStorage.setItem('_snap_seeded','1');
  const config={id:'mock',name:'mock',provider:'custom',baseUrl:location.origin+'/__snapshot_model/v1',apiKey:'synthetic-only',model:'fixture',maxTokens:512};
  localStorage.api_profiles_v1=JSON.stringify([config]);localStorage.api_active_profile='mock';localStorage.api_settings=JSON.stringify(config);
  localStorage.ai_custom_characters=JSON.stringify([{id:'A',name:'合成同名角色',persona:'合成测试角色',createdAt:1},{id:'B',name:'合成同名角色',persona:'另一个角色',createdAt:2}]);
  localStorage.v21_chat_settings_A=JSON.stringify({textSnow:false});
  localStorage.chat_history_A=JSON.stringify(Array.from({length:n},(_,i)=>({mid:'snap-'+i,role:i%2?'user':'assistant',type:'text',text:'合成快照历史 '+i,time:1700000000000+i*1000})));
  localStorage.chat_history_B=JSON.stringify([{mid:'other-snapshot',role:'assistant',type:'text',text:'另角色独立历史',time:1700000000000}]);
 },{n});
 const page=await ctx.newPage();await page.goto(server.origin+'/chat/v21/r21.html?chat=A&type=role&name='+encodeURIComponent('合成同名角色'));
 await page.waitForFunction(n=>MaoV21Chat?.current()?.id==='A'&&window.chatLoadedRange?.()?.list.length===n&&document.querySelector('#chatStream').textContent.includes('合成快照历史 '+(n-1)),n);
 await page.waitForTimeout(300);
 const measure=async(kind,change)=>page.evaluate(({kind,change})=>{
  const rt=MaoV21Chat,s=document.querySelector('#chatStream'),p=window.__snapProbe;
  const prior=s.querySelector('[data-archive-message="'+(window.chatLoadedRange().end-1)+'"]');
  let h=JSON.parse(localStorage.chat_history_A);
  if(change==='append')h.push({mid:'snap-appended',role:'user',type:'text',text:'合成追加',time:Date.now()});
  if(change==='edit-prefix'){h[h.length-2].text='改旧正文';h.push({mid:'snap-appended-2',role:'user',type:'text',text:'合成再追加',time:Date.now()});}
  if(change==='same-length')h[h.length-1].text='同长度改正文';
  if(change==='pretty')h.push({mid:'snap-pretty',role:'assistant',type:'text',text:'非标准空白追加',time:Date.now()});
  if(change==='invalid')h.push(null);
  if(change!=='stable'&&change!=='untrusted')localStorage.chat_history_A=JSON.stringify(h,null,change==='pretty'?2:0);
  if(change==='untrusted')h[h.length-2].text='未持久预览';
  Object.assign(p,{active:true,parse:0,stringify:0,read:0});
  if(change==='untrusted')rt.refresh({append:true,raw:h});else rt.refresh({append:true,follow:true});
  p.active=false;
  return {kind,read:p.read,parse:p.parse,stringify:p.stringify,retained:prior?.isConnected===true,rows:s.querySelectorAll('[data-archive-message]').length,window:window.chatLoadedRange().list.length,text:s.textContent};
 },{kind,change});
 const check=(m,retain)=>{console.log(JSON.stringify({n,engine:apple?'webkit':'chromium',kind:m.kind,read:m.read,parse:m.parse,stringify:m.stringify,retained:m.retained,rows:m.rows}));assert.equal(m.retained,retain);if(!baseline&&['stable','append','edit-prefix','same-length','pretty'].includes(m.kind)){assert.equal(m.stringify,0);assert.equal(m.parse,1);assert.equal(m.read,1);}};
 let m=await measure('stable','stable');check(m,true);assert.equal(m.window,n);assert.equal(m.rows,28);if(baseline)assert.equal(m.stringify,2);
 m=await measure('append','append');check(m,true);assert.equal(m.window,n+1);assert.ok(m.text.includes('合成追加'));if(baseline)assert.equal(m.stringify,2);
 m=await measure('edit-prefix','edit-prefix');check(m,false);assert.equal(m.window,n+2);assert.ok(m.text.includes('改旧正文')&&m.text.includes('合成再追加'));
 m=await measure('same-length','same-length');check(m,false);assert.ok(m.text.includes('同长度改正文'));
 m=await measure('pretty','pretty');check(m,baseline);assert.ok(m.text.includes('非标准空白追加'));assert.equal(m.window,n+3);
 m=await measure('invalid','invalid');check(m,baseline);assert.equal(m.window,n+3);
 m=await measure('untrusted','untrusted');check(m,false);assert.ok(m.text.includes('未持久预览'));assert.ok(!(await page.evaluate(()=>localStorage.chat_history_A)).includes('未持久预览'));
 await page.evaluate(()=>{localStorage.chat_history_A=JSON.stringify(JSON.parse(localStorage.chat_history_A).filter(Boolean));MaoV21Chat.refresh()});
 assert.equal(await page.locator('#chatStream').getByText('未持久预览',{exact:true}).count(),0);
 // The real send path invokes the persisted callback before the view refresh.
 // Hold the synthetic model so a stale user snapshot cannot be hidden by the later reply.
 if(!baseline){
   await page.evaluate(()=>{window.__pendingSend=MaoV21Chat.sendText('真实发送快照测试',{onUserPersisted:()=>{const h=JSON.parse(localStorage.chat_history_A).filter(Boolean);h[h.length-2].text='用户回调最新正文';localStorage.chat_history_A=JSON.stringify(h)}})});
   await page.waitForFunction(()=>document.querySelector('#chatStream').textContent.includes('真实发送快照测试')&&document.querySelector('#chatStream').textContent.includes('用户回调最新正文'));
   releaseModel();await page.waitForFunction(()=>document.querySelector('#chatStream').textContent.includes('合成快照回复。'));
   const result=await page.evaluate(()=>window.__pendingSend);assert.ok(result.ok);assert.ok(modelCalls>=1);
 }
 await page.goto(server.origin+'/chat/v21/r21.html?chat=B&type=role&name='+encodeURIComponent('合成同名角色'));
 await page.waitForFunction(()=>MaoV21Chat?.current()?.id==='B'&&document.querySelector('#chatStream').textContent.includes('另角色独立历史'));
 assert.equal(await page.locator('#chatStream [data-archive-message]').count(),1);
 await ctx.close();if(profile)rmSync(profile,{recursive:true,force:true});
}}finally{await browser?.close();await server.close()}
