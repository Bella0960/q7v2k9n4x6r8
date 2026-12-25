/* Actual original-v2 bytes and formal built page at synchronized animation frames.
 * Original has external sample portraits; block them and all network. No data changes.
 */
import assert from 'node:assert/strict';import {chromium,webkit,devices} from 'playwright';import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';import {readFile} from 'node:fs/promises';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer(),browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
const archive=await readFile('docs/architecture/round5-core-integration/sources/our-space-enhanced-preview-v2.html','utf8');
const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'no-preference'});
await ctx.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/reference.html')return r.fulfill({body:archive,contentType:'text/html'});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});return r.continue()});
const ref=await ctx.newPage(),p=await ctx.newPage(),sel=['.blob-1','.blob-2','.ecg-svg'];
const state=page=>page.evaluate(sel=>{const rect=e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height,bottom:r.bottom}},read=s=>{const e=document.querySelector(s),c=getComputedStyle(e),a=e.getAnimations()[0];return{rect:rect(e),bg:c.backgroundImage,transform:c.transform,duration:c.animationDuration,name:c.animationName,bottom:parseFloat(c.bottom),dash:c.strokeDashoffset,time:a?.currentTime??null,play:a?.playState??'none'}};return{phone:rect(document.querySelector('.phone')),ambient:read('.ambient-bg'),info:read('.info-bar'),ecgWrap:read('.ecg-wrap'),anim:sel.map(read),gap:document.querySelector('.info-bar').getBoundingClientRect().top-document.querySelector('.ecg-wrap').getBoundingClientRect().bottom}},sel);
const screenshot=async(page,name)=>{if(process.env.PROOF_DIR)await page.screenshot({path:process.env.PROOF_DIR+'/'+(apple?'wpe':'chrome')+'-'+name+'.png',scale:'css'})};
const phase=async(page,ms)=>{await page.evaluate(({sel,ms})=>{for(const s of sel){const a=document.querySelector(s).getAnimations()[0];a.pause();a.currentTime=ms}}, {sel,ms});await page.waitForTimeout(40);return state(page)};
function sameSignature(a,b){for(let i=0;i<3;i++){assert.equal(b.anim[i].name,a.anim[i].name);assert.equal(b.anim[i].duration,a.anim[i].duration);if(i===2)assert.equal(b.anim[i].bg,a.anim[i].bg);else{assert.match(b.anim[i].bg,/radial-gradient\((?:ellipse\s+)?closest-side/);assert.match(b.anim[i].bg,/0\) 100%/);}assert.equal(b.anim[i].transform,a.anim[i].transform);assert.equal(b.anim[i].dash,a.anim[i].dash)}}
const close=(a,b)=>assert.ok(Math.abs(a-b)<=1.1,a+' vs '+b);
async function stablePaused(page){
 await page.waitForFunction(sel=>document.documentElement.classList.contains('couple-motion-paused')&&sel.every(s=>document.querySelector(s).getAnimations()[0]?.playState==='paused'),sel);
 // WPE can reconcile its animation clock on the next compositor sample even
 // after reporting paused. Require two identical sampled phases/geometry,
 // then test a separate hold interval; never permit continuing motion.
 let previous=await state(page);
 for(let i=0;i<5;i++){await page.waitForTimeout(100);const now=await state(page);assert.ok(now.anim.every(a=>a.play==='paused'));if(now.anim.every((a,j)=>Math.abs(a.time-previous.anim[j].time)<=1.1&&a.transform===previous.anim[j].transform&&a.dash===previous.anim[j].dash))return now;previous=now}
 throw Error('paused animation failed to settle');
}
function assertHeld(a,b){for(let i=0;i<3;i++){assert.equal(b.anim[i].play,'paused');close(a.anim[i].time,b.anim[i].time);assert.equal(a.anim[i].transform,b.anim[i].transform);assert.equal(a.anim[i].dash,b.anim[i].dash)}}

try{
 await ref.goto(server.origin+'/reference.html');await p.goto(server.origin+'/couple/couple.html');await p.waitForFunction(()=>window.__maoCoupleAdapterReady===true&&getComputedStyle(document.documentElement).getPropertyValue('--mao-safe-bottom').trim()!=='');
 for(const ms of [200,7000,15000]){const a=await phase(ref,ms),b=await phase(p,ms);sameSignature(a,b);close(a.ambient.rect.w,b.ambient.rect.w);close(a.ambient.rect.h,b.ambient.rect.h);close(a.ecgWrap.bottom-a.info.bottom,b.ecgWrap.bottom-b.info.bottom);close(b.ecgWrap.bottom-b.info.bottom,100);close(a.gap,b.gap);assert.ok(b.gap>=0);console.log('SYNC',ms,JSON.stringify({originalGap:a.gap,formalGap:b.gap,originalECG:a.ecgWrap.rect,formalECG:b.ecgWrap.rect,pink:b.anim[0].transform,gray:b.anim[1].transform,dash:b.anim[2].dash}));await screenshot(ref,'original-'+ms);await screenshot(p,'fixed-'+ms)}
 // Isolate only signed background+heart trace by hiding other layers in this
 // test session, never editing production. Pixels outside both ECG bands must match.
 for(const q of [ref,p])await q.addStyleTag({content:'.phone > :not(.ambient-bg):not(.ecg-wrap){display:none!important}'});
 await phase(ref,7000);await phase(p,7000);await screenshot(ref,'original-bg');await screenshot(p,'fixed-bg');
 // New actual page: no debug styles, normal running visible animation.
 await p.reload();await p.waitForFunction(()=>window.__maoCoupleAdapterReady===true&&getComputedStyle(document.documentElement).getPropertyValue('--mao-safe-bottom').trim()!=='');
 for(const width of [360,375,390,393,412,430,600,768]){await p.setViewportSize({width,height:844});await p.waitForFunction(w=>Math.abs(document.querySelector('.phone').getBoundingClientRect().width-w)<=1,width);const b=await state(p);close(b.ambient.rect.w,b.phone.w);close(b.ambient.rect.h,b.phone.h);close(b.ecgWrap.bottom-b.info.bottom,100);assert.ok(b.gap>=0);assert.ok(b.info.rect.bottom<=b.phone.bottom);console.log('WIDTH',width,'phone',b.phone.w,b.phone.h,'gap',b.gap,'safe',b.info.bottom-30)}
 await p.setViewportSize({width:390,height:664});await p.waitForFunction(()=>Math.abs(document.querySelector('.phone').getBoundingClientRect().height-innerHeight)<=1.1);let b=await state(p);close(b.ecgWrap.bottom-b.info.bottom,100);assert.ok(b.gap>=0);assert.ok(b.info.rect.bottom<=b.phone.bottom);
 await p.setViewportSize({width:390,height:844});await p.waitForFunction(()=>Math.abs(document.querySelector('.phone').getBoundingClientRect().height-innerHeight)<=1.1);
 await p.evaluate(()=>document.documentElement.style.setProperty('--mao-safe-bottom','48px'));b=await state(p);close(b.info.bottom,78);close(b.ecgWrap.bottom,178);assert.ok(b.gap>=0);
 await p.evaluate(()=>document.documentElement.style.setProperty('--mao-safe-bottom','26px'));
 const start=await state(p);assert.ok(start.anim.every(a=>a.play==='running'));await screenshot(p,'live-start');await p.waitForTimeout(3200);const run=await state(p);assert.ok(run.anim.every((a,i)=>a.time>start.anim[i].time+100));assert.notEqual(run.anim[0].transform,start.anim[0].transform);assert.notEqual(run.anim[1].transform,start.anim[1].transform);await screenshot(p,'live-later');
 // Controlled document lifecycle event in both real engines, not claimed physical iPhone.
 await p.evaluate(()=>{let hidden=true;Object.defineProperty(document,'hidden',{configurable:true,get:()=>hidden});window.testVisible=value=>{hidden=!value;document.dispatchEvent(new Event('visibilitychange'))};document.dispatchEvent(new Event('visibilitychange'))});
 const hidden=await stablePaused(p);await p.waitForTimeout(450);const still=await state(p);assertHeld(hidden,still);await p.evaluate(()=>testVisible(true));await p.waitForTimeout(350);const resume=await state(p);assert.ok(resume.anim.every((a,i)=>a.play==='running'&&a.time>still.anim[i].time+50));assert.ok(resume.anim.every((a,i)=>a.time-still.anim[i].time<1000));console.log('LIFECYCLE hidden paused fixed phases',still.anim.map(a=>a.time),'resume',resume.anim.map(a=>a.time));
 await p.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));const restored=await stablePaused(p);await p.waitForTimeout(450);const held=await state(p);assertHeld(restored,held);
 await p.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));await p.waitForTimeout(200);assert.ok((await state(p)).anim.every(a=>a.play==='running'));
 await p.emulateMedia({reducedMotion:'reduce'});await p.waitForFunction(sel=>document.documentElement.classList.contains('couple-motion-paused')&&sel.every(s=>document.querySelector(s).getAnimations()[0]?.playState==='paused'),sel);assert.ok((await state(p)).anim.every(a=>a.play==='paused'));
 await p.emulateMedia({reducedMotion:'no-preference'});await p.waitForFunction(()=>!document.documentElement.classList.contains('couple-motion-paused'));assert.ok((await state(p)).anim.every(a=>a.play==='running'));
 console.log('PASS soft gradient with original synchronized transforms/durations and ECG, safe-area relative spacing, 8 widths/short height, normal visible motion, hidden/pagehide/reduced-motion zero phase advancement',apple?'WebKit':'Chromium');
}finally{await browser.close();await server.close()}
