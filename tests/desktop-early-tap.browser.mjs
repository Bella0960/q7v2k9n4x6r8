import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',browser=await (apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH});
try{
 const roots=[process.env.BASE,'dist'].filter(Boolean);
 for(const root of roots){
  const server=await startPwaBuiltServer({root}),ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block'});
  let release,held=false,chatNavigation=0;const gate=new Promise(r=>release=r);
  try{
   await ctx.route('**/*',async r=>{
     const url=new URL(r.request().url());if(url.origin!==server.origin)return r.abort();
     if(url.pathname==='/desktop/js/script.js'&&!held){held=true;await gate;}
     if(url.pathname==='/chat/v21/home.html'&&r.request().isNavigationRequest())chatNavigation++;
     try{await r.continue();}catch{}
   });
   await ctx.addInitScript(()=>{window.__earlyTargets=[];document.addEventListener('click',e=>window.__earlyTargets.push(e.target.closest('[data-drag]')?.dataset.drag||''),true)});
   const p=await ctx.newPage();p.setDefaultTimeout(12000);
   await p.goto(server.origin+'/index.html',{waitUntil:'commit'});
   const tile=p.locator('[data-drag="app_chat"]');await tile.waitFor({state:'visible'});
   await p.waitForFunction(()=>typeof maoDesktopTileNavigation==='function'&&document.readyState==='loading');
   assert.equal(held,true);
   async function tap(){
     const pos=await tile.evaluate(t=>{const r=t.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return {x,y,hit:t.contains(document.elementFromPoint(x,y))}});
     assert.equal(pos.hit,true,'target is actually visible and hit-testable');await p.touchscreen.tap(pos.x,pos.y);
   }
   await p.evaluate(()=>document.body.classList.add('home-editing'));await tap();
   assert.equal(new URL(p.url()).pathname,'/index.html');assert.equal(chatNavigation,0);
   await p.evaluate(()=>{document.body.classList.remove('home-editing');document.querySelector('[data-drag="app_chat"]').dataset.href='https://example.invalid/no';});await tap();
   assert.equal(new URL(p.url()).pathname,'/index.html');assert.equal(chatNavigation,0);
   await tile.evaluate(t=>t.dataset.href='chat/v21/home.html');
   if(!apple){
     await p.evaluate(()=>{const m=document.createElement('meta');m.name='mao-account-id';m.content='MAO-SYNTHETIC';m.id='test-unready-account';document.head.appendChild(m);});
     await tap();assert.equal(chatNavigation,0,'early Android launch waits for authenticated account scope');
     await p.locator('#test-unready-account').evaluate(m=>m.remove());
   }
   await tap();
   if(apple||root==='dist'){await p.waitForURL(u=>u.pathname==='/chat/v21/home.html',{waitUntil:'commit',timeout:3500});assert.equal(chatNavigation,1);}
   else{await p.waitForFunction(()=>window.__earlyTargets.filter(x=>x==='app_chat').length>=3);assert.equal(chatNavigation,0);assert.equal(new URL(p.url()).pathname,'/index.html');}
   console.log(JSON.stringify({root,engine:apple?'webkit':'chromium',held,chatNavigation,afterTap:new URL(p.url()).pathname}));
  }finally{release();await ctx.close();await server.close();}
 }
}finally{await browser.close();}
