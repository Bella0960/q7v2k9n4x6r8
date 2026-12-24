import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

const apple=process.env.ENGINE==='webkit', baseline=process.env.BASELINE==='1';
const server=await startPwaBuiltServer({root:process.env.DIST||'dist'});
const browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},reducedMotion:'no-preference',serviceWorkers:'block'});
 await ctx.route(/^https?:\/\//,r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
 await ctx.addInitScript(()=>{
  const params=new URLSearchParams(location.search);
  const fixture=params.get('fixture'),injected=fixture==='pause-r3'||fixture==='close-r3';
  if(!location.pathname.endsWith('/settings/settings.html'))return;
  if(!localStorage.getItem('appearance_settings'))localStorage.setItem('appearance_settings',JSON.stringify({motion:true}));
  const tracked=new WeakSet();
  window.r3Timeline={seen:[],paused:[],finished:[],start:performance.now(),frames:0,ends:[]};
  const original=Animation.prototype.finish;
  Animation.prototype.finish=function(){
   if(tracked.has(this))r3Timeline.finished.push({property:this.transitionProperty,at:performance.now(),target:this.effect?.target?.id});
   return original.call(this);
  };
  const scan=()=>{
   r3Timeline.frames++;
   const deck=document.getElementById('deck'),dir=document.getElementById('launchpad'),ui=document.getElementById('deckUi');
   const editor=document.querySelector('[data-v9-page="05"]')?.shadowRoot?.querySelector('#iconsPage.active');
   for(const n of [deck,dir,ui,editor]){
    if(!n||n===deck&&!deck.classList.contains('active')||n===dir&&!dir.classList.contains('hide')||n===ui&&!ui.classList.contains('active'))continue;
    getComputedStyle(n).opacity; // fixture samples actual style; it never overwrites product CSS
    for(const a of n.getAnimations()){
     if(!['opacity','transform','visibility'].includes(a.transitionProperty)||tracked.has(a))continue;
     tracked.add(a);
     r3Timeline.seen.push({target:n.id,property:a.transitionProperty,duration:a.effect.getTiming().duration});
     if(injected){a.pause();a.currentTime=0;r3Timeline.paused.push({target:n.id,property:a.transitionProperty});}
    }
   }
   if(editor&&deck&&!r3Timeline.stuck&&r3Timeline.paused.some(a=>a.target==='deck'&&a.property==='opacity')&&r3Timeline.paused.some(a=>a.target==='iconsPage'&&a.property==='visibility')){
    const block=editor.querySelector('[data-icon-item="聊天"]'),r=block.getBoundingClientRect(),hit=editor.getRootNode().elementFromPoint(r.x+r.width/2,r.y+r.height/2);
    r3Timeline.stuck={deck:Number(getComputedStyle(deck).opacity),visibility:getComputedStyle(editor).visibility,realClick:!!hit&&block.contains(hit)};
    if(fixture==='close-r3'){editor.classList.remove('active');r3Timeline.closed=true;}

   }
   if(performance.now()-r3Timeline.start<16000)setTimeout(scan,20);
  };
  if(injected)setTimeout(scan,20);
  else {
   function watch(root){root.addEventListener('transitionrun',ev=>{
    const node=ev.target;
    if(!['launchpad','deck','deckUi','iconsPage'].includes(node.id))return;
    for(const a of node.getAnimations()){
     if(!a.transitionProperty||tracked.has(a))continue;
     tracked.add(a);r3Timeline.seen.push({target:node.id,property:a.transitionProperty,duration:a.effect.getTiming().duration});
    }
   },true);}
   watch(document);
   const attach=Element.prototype.attachShadow;
   Element.prototype.attachShadow=function(opts){const shadow=attach.call(this,opts);watch(shadow);return shadow;};
  }
 });
 async function painted(p){return p.locator('#iconsPage.active').evaluate(el=>{
  const deck=document.getElementById('deck'),list=el.getRootNode(),row=el.querySelector('[data-icon-item="聊天"]');
  const r=row.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,hit=list.elementFromPoint(x,y);
  return {deck:Number(getComputedStyle(deck).opacity),editor:Number(getComputedStyle(el).opacity),visibility:getComputedStyle(el).visibility,realClick:!!hit&&row.contains(hit),x,y};
 });}
 async function tapRow(p){
  await p.waitForFunction(()=>{const deck=document.getElementById('deck'),el=document.querySelector('[data-v9-page="05"]')?.shadowRoot?.querySelector('#iconsPage.active');return el&&getComputedStyle(el).visibility==='visible'&&Number(getComputedStyle(el).opacity)>.98&&Number(getComputedStyle(deck).opacity)>.98;});
  const probe=await painted(p);assert.ok(probe.realClick,JSON.stringify(probe));
  const pick=p.waitForEvent('filechooser');
  await p.touchscreen.tap(probe.x,probe.y);
  assert.equal(await (await pick).element().getAttribute('id'),'iconItemFile');
 }

 async function actualTap(p,loc){
  if(!apple)return loc.tap();
  for(let i=0;i<90;i++){const b=await loc.boundingBox();if(b&&b.width>0&&b.height>0&&await loc.evaluate((e,b)=>e.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))&&!e.disabled&&!e.closest('[inert]'),b)){await p.waitForTimeout(65);const q=await loc.boundingBox();if(q&&Math.abs(b.x-q.x)<.5&&Math.abs(b.y-q.y)<.5&&Math.abs(b.width-q.width)<.5&&Math.abs(b.height-q.height)<.5){await p.touchscreen.tap(b.x+b.width/2,b.y+b.height/2);return;}}await p.waitForTimeout(75);}assert.fail('real visible stable Workbench touch target absent');
 }
 for(const path of baseline?[]:['direct','workbench']){
  const p=await ctx.newPage();p.setDefaultTimeout(9000);
  if(path==='workbench'){
   await p.goto(server.origin+'/theme-studio/workbench.html');
   const section=p.locator('summary[data-area="desktop"]');
   await actualTap(p,section);await p.waitForURL('**/theme-studio/workbench.html?area=desktop');
   await actualTap(p,p.locator('.area-rail button[data-area="assets"]'));await actualTap(p,p.locator('[data-workbench-panel="icons"]:visible'));
  }else await p.goto(server.origin+'/settings/settings.html?page=05&sub=icon-manager');
  await tapRow(p);
  const normal=await p.evaluate(()=>{
   const nodes=['deck','launchpad','deckUi'].map(x=>document.getElementById(x)).concat(document.querySelector('[data-v9-page="05"]').shadowRoot.querySelector('#iconsPage'));
   return Object.assign({runtime:{op:matchMedia('(prefers-reduced-motion: reduce)').matches,app:localStorage.getItem('appearance_settings'),deck:document.getElementById('deck').dataset,styles:nodes.map(n=>[n.id,getComputedStyle(n).transitionDuration,getComputedStyle(n).transitionProperty]),hidden:document.hidden,now:performance.now()}},r3Timeline);
  });
  assert.equal(normal.runtime.styles.find(a=>a[0]==='deck')[1],'0.4s',JSON.stringify(normal));
  assert.match(normal.runtime.styles.find(a=>a[0]==='iconsPage')[1],/0\.22s.*0\.32s/);
  assert.ok(normal.seen.some(a=>a.target==='deck'&&a.property==='opacity'&&a.duration>=300)||apple,JSON.stringify(normal));
  assert.ok(normal.finished.every(a=>a.at>=1600),'normal entry must not interrupt an animation during its signed time window');
  if(!apple)assert.equal(normal.finished.length,0,'Android path never finishes transitions');
  await p.close();
 }
 if(apple){
  const p=await ctx.newPage();p.setDefaultTimeout(9000);
  await p.goto(server.origin+'/settings/settings.html?page=05&sub=icon-manager&fixture=pause-r3');
  await p.waitForFunction(()=>r3Timeline.stuck,null,{polling:50});
  const stuck=await p.evaluate(()=>r3Timeline.stuck);
  assert.equal(stuck.deck,0);assert.equal(stuck.visibility,'hidden');assert.equal(stuck.realClick,false);
  if(baseline){
   await p.waitForTimeout(900);const after=await painted(p);assert.equal(after.realClick,false);assert.equal(after.visibility,'hidden');
   if(process.env.CAPTURE)await p.screenshot({path:process.env.CAPTURE,scale:'css'});
   console.log('PASS reproducible signed baseline repeatedly keeps actual icon destination unpainted when native transitions stall');
  }else{
   await tapRow(p);
   const fixed=await p.evaluate(()=>r3Timeline);
   assert.ok(fixed.finished.some(a=>a.target==='deck'&&a.property==='opacity'));
   assert.ok(fixed.finished.some(a=>a.target==='iconsPage'&&a.property==='visibility'));
   assert.ok(fixed.finished.every(a=>['launchpad','deck','deckUi','iconsPage'].includes(a.target)));
   if(process.env.CAPTURE)await p.screenshot({path:process.env.CAPTURE,scale:'css'});
  }
  if(!baseline){
   const cancelled=await ctx.newPage();
   await cancelled.goto(server.origin+'/settings/settings.html?page=05&sub=icon-manager&fixture=close-r3');
   await cancelled.waitForFunction(()=>r3Timeline.closed,null,{polling:50});
   await cancelled.waitForTimeout(800);
   assert.equal(await cancelled.evaluate(()=>r3Timeline.finished.length),0,'closed editor cancels the one-shot recovery');
   await cancelled.close();
  }
 }
 if(!baseline)console.log('PASS signed R3 direct link and real Workbench handset touches, normal transitions retain duration',apple?'WebKit':'Chromium');
} finally{await browser.close();await server.close();}
