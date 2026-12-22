import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',baseline=process.env.BASELINE==='1';
const server=await startPwaBuiltServer({root:process.env.DIST||'dist'}),browser=apple?null:await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
const apps=[
 ['memory','app_memory','#phoneTheme.phone','.mao-index-trigger'],
 ['travel','app_dreamtravel','.phone-shell','.bottom-nav'],
 ['wallet','app_wallet','#app-root.phone-frame','.quick-add-btn']
];
try {for(const width of (process.env.WIDTHS||'360,393,430,600,768').split(',').map(Number)){
 const height=width===600?960:width===768?1024:844;
 const profile=apple?mkdtempSync(join(tmpdir(),'shellfit-wpe-')):null;
 const opts={...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width,height},screen:{width,height},serviceWorkers:'block',reducedMotion:'reduce'};
 const ctx=apple?await webkit.launchPersistentContext(profile,opts):await browser.newContext(opts);
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-SHELLFIT0001',role:'user',status:'active'}}});return r.continue()});
 const page=await ctx.newPage();page.setDefaultTimeout(20000);
 for(const [name,tile,shell,control] of apps.filter(a=>!process.env.APPS||process.env.APPS.split(',').includes(a[0]))){
  await page.goto(server.origin+'/index.html');
  const button=page.locator('[data-drag="'+tile+'"]');
  const parent=await button.evaluate(e=>e.closest('.home-page')?.dataset.page);
  if(parent!=='0'){await page.locator('.page-dots [data-page="'+parent+'"]').tap();await page.waitForFunction(tile=>{const e=document.querySelector('[data-drag="'+tile+'"]'),r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));},tile);}
  const target=await button.getAttribute('data-href');if(process.env.DIRECT==='1')await page.goto(server.origin+'/'+target);else{await button.tap();await page.waitForURL('**/'+target);}await page.locator(shell).waitFor();await page.locator(control).waitFor();if(!baseline)await page.waitForFunction(()=>window.__maoSafeAreaReady===true&&!!document.documentElement.style.getPropertyValue('--mao-viewport-height'));await page.waitForTimeout(450);if(name==='wallet')await page.waitForFunction(()=>{const e=document.querySelector('#wallet-page');const t=getComputedStyle(e).transform;return t==='none'||Math.abs(new DOMMatrix(t).m42)<1;});
  const measure=()=>page.evaluate(({shell,control})=>{const e=document.querySelector(shell),r=e.getBoundingClientRect(),b=document.querySelector(control),c=b?.getBoundingClientRect();return {w:innerWidth,h:innerHeight,vv:visualViewport.height,sw:document.documentElement.scrollWidth,x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom,control:c?{top:c.top,bottom:c.bottom,left:c.left,right:c.right}:null,cssHeight:getComputedStyle(e).height,minH:getComputedStyle(e).minHeight,maxH:getComputedStyle(e).maxHeight,elemVar:getComputedStyle(e).getPropertyValue('--mao-viewport-height'),actualVar:document.documentElement.style.getPropertyValue('--mao-viewport-height'),ready:window.__maoSafeAreaReady===true};},{shell,control});
  const normal=await measure();
  await page.evaluate(()=>{const vv=visualViewport;window.__toolbarOriginal=Object.getOwnPropertyDescriptor(vv,'height');Object.defineProperty(vv,'height',{configurable:true,value:innerHeight-120});vv.dispatchEvent(new Event('resize'));});
  await page.waitForTimeout(250);
  const short=await measure();
  if(name==='travel'&&Math.abs(short.bottom-short.vv)>1)console.log('RULES',await page.evaluate(()=>{const e=document.querySelector('.phone-shell'),matched=[];function walk(rules){for(const r of rules){if(r.conditionText){try{if(matchMedia(r.conditionText).matches)walk(r.cssRules)}catch{};continue}if(!r.selectorText||!r.style?.height)continue;try{if(e.matches(r.selectorText))matched.push([r.selectorText,r.style.height,r.style.getPropertyPriority('height')])}catch{}}}for(const ss of [...document.styleSheets])try{walk(ss.cssRules)}catch{}return {matched,inline:e.style.cssText,html:document.documentElement.style.cssText,visible:document.visibilityState,animations:[...e.getAnimations(),...document.body.getAnimations()].map(a=>({state:a.playState,time:a.currentTime,name:a.animationName,duration:a.effect?.getTiming()?.duration})),parent:document.body.getBoundingClientRect().height};}));
  console.log(JSON.stringify({engine:apple?'webkit':'chromium',width,name,normal,short}));
  if(!baseline){
   for(const q of [normal,short]){assert.ok(Math.abs(q.x)<=1&&Math.abs(q.y)<=1,name+' origin');assert.ok(Math.abs(q.width-q.w)<=1&&q.sw<=q.w+1,name+' width');assert.ok(q.bottom<=q.vv+1&&q.bottom>=q.vv-1,name+' visible bottom '+JSON.stringify(q));if(q.control)assert.ok(q.control.bottom<=q.vv+1,name+' control clipped');}
  }
  await page.evaluate(()=>{const vv=visualViewport;if(window.__toolbarOriginal)Object.defineProperty(vv,'height',window.__toolbarOriginal);else delete vv.height;vv.dispatchEvent(new Event('resize'));});
  await page.waitForTimeout(100);const restored=await measure();
  if(!baseline)assert.ok(Math.abs(restored.bottom-normal.bottom)<=1,name+' toolbar restore');
 }
 await ctx.close();if(profile)rmSync(profile,{recursive:true,force:true});
}} finally {await browser?.close();await server.close()}
