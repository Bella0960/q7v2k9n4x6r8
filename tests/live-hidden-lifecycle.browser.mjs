import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit', browser=await(apple?webkit:chromium).launch({executablePath:apple?undefined:process.env.CHROMIUM_PATH});
const server=await startPwaBuiltServer();
try{
const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'no-preference'});
await ctx.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();
if(u.pathname==='/companion/live.html'){const response=await r.fetch();return r.fulfill({response,body:(await response.text()).replace('<head>','<head><meta name="mao-account-id" content="MAO-LIVEHOSTTEST01"><script>window.__MAO_ACCOUNT_SCOPE__={accountId:"MAO-LIVEHOSTTEST01",ready:true}</script>')});}return r.continue();});
await ctx.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-LIVEHOSTTEST01',role:'user',status:'active'}}}));
await ctx.addInitScript(()=>{if(!localStorage.getItem('_liveLifecycleSeed')){localStorage.setItem('_liveLifecycleSeed','1');localStorage.ai_custom_characters=JSON.stringify([{id:'live-role-a',name:'测试主播',persona:'合成测试主播'}]);localStorage.setItem('phone_current_contact','live-role-a');}
if(!location.pathname.endsWith('/companion/live.html'))return;
let visibility='visible';Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>visibility});Object.defineProperty(document,'hidden',{configurable:true,get:()=>visibility==='hidden'});window.__setLiveVisibility=x=>{visibility=x;document.dispatchEvent(new Event('visibilitychange'))};
});
// Keep the first visible and hidden observation windows in real time. Later
// transitions already use synthetic visibility/page lifecycle events; advance
// their existing timer intervals exactly, running every scheduled callback.
const p=await ctx.newPage();await p.clock.install();await p.goto(server.origin+'/companion/live.html?id=live-role-a');await p.locator('#viewerNum').waitFor();await p.waitForFunction(()=>document.querySelectorAll('.stage-dust i').length===14);
await p.evaluate(()=>{window.__liveWrites={viewer:0,chat:0,heart:0,gift:0};for(const [key,sel] of [['viewer','#viewerNum'],['chat','#chatStream'],['heart','#heartLayer'],['gift','#giftLayer']]){const e=document.querySelector(sel);if(e)new MutationObserver(m=>window.__liveWrites[key]+=m.filter(r=>r.type==='characterData'||r.addedNodes.length>0).length).observe(e,{characterData:true,childList:true,subtree:true});}});
const read=()=>p.evaluate(()=>({writes:{...window.__liveWrites},animations:[...document.querySelectorAll('.stage-dust i,.live-dot,.host-halo')].map(e=>getComputedStyle(e).animationPlayState),rows:document.querySelector('#chatStream')?.children.length||0}));
await p.waitForTimeout(7400);const active=await read();console.log('visible',JSON.stringify(active));assert.ok(active.writes.viewer>=1);assert.equal(active.animations.length,16);
await p.evaluate(()=>{window.__setLiveVisibility('hidden');for(const k in window.__liveWrites)window.__liveWrites[k]=0;});
await p.waitForTimeout(7800);const hidden=await read();console.log('hidden',JSON.stringify(hidden));
if(process.env.BASELINE==='1'){assert.ok(hidden.writes.viewer>=1);assert.ok(hidden.writes.chat+hidden.writes.heart>=1);assert.ok(hidden.animations.every(v=>v==='running'));}
else{assert.equal(hidden.writes.viewer,0);assert.equal(hidden.writes.chat,0);assert.equal(hidden.writes.heart,0);assert.ok(hidden.animations.every(v=>v==='paused'));await p.evaluate(()=>{for(let i=0;i<12;i++){window.__setLiveVisibility('visible');window.__setLiveVisibility('hidden');}window.__setLiveVisibility('visible');for(const k in window.__liveWrites)window.__liveWrites[k]=0;});
await p.clock.runFor(7400);const resume=await read();console.log('resume',JSON.stringify(resume));assert.ok(resume.writes.viewer>=1&&resume.writes.viewer<=3);assert.ok(resume.animations.every(v=>v==='running'));assert.equal(resume.writes.chat+resume.writes.heart,0,'quiet mode must not flood immediately after resume');
await p.evaluate(()=>{window.dispatchEvent(new Event('pagehide'));for(const k in window.__liveWrites)window.__liveWrites[k]=0;});
await p.clock.runFor(3900);const left=await read();assert.deepEqual(left.writes,{viewer:0,chat:0,heart:0,gift:0});assert.ok(left.animations.every(v=>v==='paused'));
await p.evaluate(()=>window.dispatchEvent(new Event('pageshow')));await p.clock.runFor(3800);const again=await read();assert.ok(again.writes.viewer>=1&&again.writes.viewer<=2);assert.ok(again.animations.every(v=>v==='running'));const tap=async sel=>{const point=await p.waitForFunction(sel=>{const e=document.querySelector(sel);if(!e)return null;const r=e.getBoundingClientRect(),x=(r.left+r.right)/2,y=(r.top+r.bottom)/2,h=document.elementFromPoint(x,y);return r.width&&r.height&&(h===e||e.contains(h))?{x,y}:null},sel);const {x,y}=await point.jsonValue();await p.touchscreen.tap(x,y)};
await tap('#likeBtn');await p.waitForFunction(()=>Number(document.querySelector('#likeCount').textContent)>0);await tap('#giftBtn');await p.locator('#giftSheet.open').waitFor();await p.waitForFunction(()=>document.querySelector('#giftSheet .gift-panel').getBoundingClientRect().bottom<=visualViewport.height+1);await tap('#giftGrid [data-gift="玫瑰"]');await p.locator('.gift-pop').waitFor();await p.waitForFunction(()=>document.querySelector('#chatStream').textContent.includes('送出了 玫瑰'));console.log('PASS live visibility and pagehide lifecycle, normal gift and like');
}
await ctx.close();
}finally{await browser.close();await server.close();}
