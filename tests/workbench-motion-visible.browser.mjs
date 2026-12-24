// Visual progress, not just CSS declarations: finite native animations are sampled
// at several real animation frames in both engine simulations.
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer(),browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
try{const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'no-preference'});
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});return r.continue();});
 await ctx.addInitScript(()=>{window.__motionProof=[];document.addEventListener('animationstart',e=>{if(!['workbench-enter','beautyEditorialReveal'].includes(e.animationName)||!(e.target instanceof Element))return;
 const el=e.target,record={name:e.animationName,frames:[]};window.__motionProof.push(record);const start=performance.now();function frame(){const cs=getComputedStyle(el),t=performance.now()-start;record.frames.push({time:t,opacity:Number(cs.opacity),transform:cs.transform,clip:cs.clipPath,visible:el.getBoundingClientRect().height>0});if(t<900&&el.isConnected&&record.frames.length<65)setTimeout(frame,16);}frame();},true);});
 const p=await ctx.newPage();p.setDefaultTimeout(20000);
 function visiblyMoves(r,threshold=.06){const f=r.frames.filter(f=>f.visible);return f.length>=3&&Math.max(...f.map(x=>x.opacity))-Math.min(...f.map(x=>x.opacity))>threshold&&new Set(f.map(x=>x.transform+'|'+x.clip)).size>1&&f[f.length-1].opacity>.95;}
 await p.goto(server.origin+'/theme-studio/workbench.html?area=overview');await p.locator('.object-spread').waitFor();await p.waitForTimeout(1050);
 const running=()=>p.evaluate(()=>document.getAnimations().filter(a=>a.playState==='running').length);
 assert.equal(await running(),0,'entry animation ended');
 const initial=await p.evaluate(()=>window.__motionProof.length);
 await p.locator('[data-area="chat"]').tap();await p.locator('#area-chat').waitFor();await p.waitForTimeout(1050);
 const opened=await p.evaluate(()=>window.__motionProof.slice());
 assert.ok(opened.slice(initial).some(r=>r.name==='workbench-enter'&&visiblyMoves(r)), 'actual area motion visible');assert.equal(await running(),0);
 for(let i=0;i<3;i++){await p.locator('[data-area="overview"]').tap();await p.locator('[data-area="chat"]').tap();await p.locator('#area-chat').waitFor();}
 await p.waitForTimeout(800);assert.equal(await p.locator('[data-area-panel]:not([hidden])').count(),1);assert.equal(await running(),0);
 await p.goto(server.origin+'/beauty/beauty.html?workbench=1&panel=css');await p.locator('#tabCss:not(.hide)').waitFor();await p.waitForTimeout(1050);const cssPage=await p.evaluate(()=>window.__motionProof);assert.ok(cssPage.some(r=>r.name==='beautyEditorialReveal'&&visiblyMoves(r)),'independent CSS page actually animates');
 await p.locator('#btnLeft').tap();await p.locator('#editView.show').waitFor();await p.waitForTimeout(1050);const cssEditor=await p.evaluate(()=>window.__motionProof);assert.ok(cssEditor.slice(cssPage.length).some(r=>r.name==='beautyEditorialReveal'&&visiblyMoves(r)),'real new editor transition');assert.equal(await running(),0);
 await p.locator('#btnLeft').tap();await p.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))});await p.waitForTimeout(50);assert.equal(await running(),0,'hidden cancels finite work');
 await p.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))});await p.emulateMedia({reducedMotion:'reduce'});await p.waitForTimeout(100);await p.locator('#btnLeft').tap();await p.waitForTimeout(80);assert.equal(await running(),0,'reduce motion is honored, separate from normal');
 assert.equal(await p.locator('#editView.show').count(),1,'still functional without motion');
 console.log('PASS visibly interpolated cover/chapter/editor motion, touch toggles, settled zero animations, hidden stop and reduced-motion mode',apple?'WebKit':'Chromium');await ctx.close();
}finally{await browser.close();await server.close()}
