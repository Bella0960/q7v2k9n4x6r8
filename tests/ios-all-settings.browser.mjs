// Exercise the whole Settings surface on a local, exact built QA snapshot.
// Chromium Android: ENGINE=android node tests/ios-all-settings.browser.mjs
// WebKit iPhone: node tests/ios-all-settings.browser.mjs; reduced motion: MOTION=reduce
// Browser-initiated clicks; adjacent slots are programmatic scroll, not physical iOS gestures.
import assert from 'node:assert/strict';
import {webkit,chromium,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const android=process.env.ENGINE==='android';
const reduced=process.env.MOTION==='reduce';
const browser=await (android?chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}):webkit.launch());
const server=await startPwaBuiltServer({root:process.env.DIST||'dist'});
const base=server.origin;
const context=await browser.newContext({...devices[android?'Pixel 7':process.env.DEVICE||'iPhone 13'],reducedMotion:reduced?'reduce':'no-preference',serviceWorkers:'block'});
const fixture={id:'MAO-TESTTESTTEST0001',username:'QA Synthetic',role:'user',status:'active'};
let active=false;
await context.route('**/*',r=>{
 const u=new URL(r.request().url());if(u.origin!==base)return r.abort();if(!u.pathname.startsWith('/api/'))return r.continue();
 if(u.pathname==='/api/admin/bootstrap/status')return r.fulfill({json:{ok:true,qaEnrollmentReady:true,signInReady:true,initialized:true,identityMode:'delegated',qaIdentityCore:true}});
 if(u.pathname==='/api/accounts/login'&&r.request().method()==='POST'){active=true;return r.fulfill({json:{ok:true,account:fixture}});}
 if(u.pathname==='/api/accounts/me')return r.fulfill(active?{json:{ok:true,account:fixture}}:{status:401,json:{ok:false,error:{code:'AUTH_REQUIRED'}}});
 return r.fulfill({status:404,json:{ok:false}});
});
const cases=[
 ['01','#nameTrigger','#glass','#glassClose'],
 ['02','#providerTrigger','#holo','#holoClose'],
 ['03','#openService','#servicePage','button[data-back="servicePage"]'],
 ['04','#openPermissions','#permissionsPage','button[data-close-sub]'],
 ['05','#motionSwitch',null,null],
 ['06','#addRuleButton','#editorOverlay','button[data-close-editor]:not(.glass-backdrop)'],
 ['07','#previewButton','#previewOverlay','button[data-close-preview]:not(.glass-backdrop)'],
 ['08','#addService','#serviceOverlay','button[data-close]:not(.overlay-close-area)'],
 ['09','#languageRow','#languageGlass','button[data-close-glass]:not(.glass-backdrop)'],
 ['10','#videoBgBtn','#videoOverlay','button[data-close="videoOverlay"]'],
 ['11','#addBtn','#createOverlay','button[data-close="createOverlay"]'],
 ['12','#chooseModuleBtn','#moduleOverlay','button[data-close="moduleOverlay"]'],
 ['13','#copyBtn','#reportOverlay','#closeReport']
];
const page=await context.newPage();page.setDefaultTimeout(18000);
const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&/V9.*script error/i.test(m.text()))errors.push(m.text());});
const results=[];
const tap=async el=>el.tap();
const waitIndex=async idx=>page.waitForFunction(i=>currentIdx===i&&!isAnimating&&window.__V9_MOUNT__?.mounted.includes(PAGE_LABELS[i]),idx);
try{
 await page.goto(base+'/account/index.html',{waitUntil:'domcontentloaded'});
 await page.waitForLoadState('domcontentloaded');
 await page.locator('#welcomePanel [data-panel=loginPanel]').first().evaluate(el=>el.click());
 await page.locator('#loginIdentifier').fill(fixture.id);
 await page.locator('#loginPassword').fill('synthetic-local-only');
 await page.locator('#loginForm button[type=submit]').evaluate(el=>el.click());
 await page.waitForURL(u=>u.pathname==='/index.html'||u.pathname==='/',{waitUntil:'domcontentloaded'});
 await tap(page.locator('[data-drag="app_settings"]'));
 await page.waitForURL('**/settings/settings.html',{waitUntil:'domcontentloaded'});
 // Exercise adjacent navigation separately from the per-page index/control test.
 await tap(page.locator('.lp-item[data-idx="0"]'));
 await waitIndex(0);
 const scroll=async n=>{await page.locator('#deck').evaluate((el,i)=>el.scrollTo({left:el.clientWidth*i,behavior:'instant'}),n);await waitIndex(n);};
 for(let i=1;i<13;i++) await scroll(i);
 for(let i=11;i>=0;i--) await scroll(i);
 console.log('ALL 01–13 ADJACENT SLOTS BOTH DIRECTIONS: programmatic browser scrolling, native Safari swipe not claimed');
 for(const [i,[key,action,panel,close]] of cases.entries()){
  try{
   if(await page.locator('#deck').evaluate(el=>el.classList.contains('active'))){
    await tap(page.locator('#deckUi > #backBtn'));
    await page.waitForFunction(()=>!opened&&!isAnimating);
   }
   await tap(page.locator('.lp-item[data-idx="'+i+'"]'));
   await waitIndex(i);
   const host=page.locator('.screen[data-integrated-page="'+key+'"] .v9-shadow-host');
   const m=await host.evaluate(h=>{const r=h.getBoundingClientRect(); const section=h.closest('.screen');
    return {w:r.width,h:r.height,buttons:h.shadowRoot?.querySelectorAll('button').length,inert:section.inert,animation:getComputedStyle(section).animationName};});
   assert.ok(m.w>50&&m.h>100&&m.buttons>2&&!m.inert, JSON.stringify(m));
   if(i>0) assert.equal(m.animation,reduced?'none':'contentIn');
   const button=host.locator(action);
   if(panel) {
    await tap(button);
    const overlay=host.locator(panel);
    await page.waitForFunction(([k,p])=>document.querySelector('[data-v9-page="'+k+'"]').shadowRoot.querySelector(p)?.getAttribute('aria-hidden')==='false',[key,panel]);
    await overlay.waitFor({state:'visible'});
    const box=await overlay.boundingBox();
    assert.ok(box&&box.width>0&&box.height>0);
    await tap(overlay.locator(close).filter({visible:true}).first());
    await page.waitForFunction(([k,p])=>document.querySelector('[data-v9-page="'+k+'"]').shadowRoot.querySelector(p)?.getAttribute('aria-hidden')==='true',[key,panel]);
   }else{
    const orig=await button.getAttribute('aria-pressed');
    await tap(button);
    const updated=await button.getAttribute('aria-pressed');
    assert.notEqual(updated,orig);
    await tap(button);
    assert.equal(await button.getAttribute('aria-pressed'),orig);
   }
   results.push([key,'PASS',m.buttons,m.animation]);console.log('PAGE',key,'PASS',m.buttons,m.animation);
  }catch(e){results.push([key,'FAIL',e.message.split('\n')[0]]);console.log('PAGE',key,'FAIL',String(e.message).slice(0,850));}
 }
 console.log('RESULT',JSON.stringify({android,reduced,results,errors}));
 assert.ok(results.length===13&&results.every(x=>x[1]==='PASS')&&errors.length===0);
}finally{await browser.close();await server.close();}
