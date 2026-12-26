// DIST=/path/to/dist node perf/home-entry.mjs
import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {startServer,context,seed} from './entry-fixture.mjs';

const {server,origin}=await startServer();
try {
 for(const engine of [chromium,webkit]){
  if(process.env.ENGINE && engine.name()!==process.env.ENGINE)continue;
  const browser=await engine.launch({proxy:{server:origin,bypass:'127.0.0.1'}});
  try{
   const ctx=await context(browser,engine===webkit,origin);
   await ctx.addInitScript(()=>{
    const now=()=>Math.round(performance.timeOrigin+performance.now());
    addEventListener('pointerdown',()=>sessionStorage.entryTap=now(),true);
   });
   const p=await ctx.newPage(),errors=[];
   p.on('pageerror',e=>errors.push(e.message));
   p.setDefaultTimeout(30000);
   if(engine===chromium)await (await ctx.newCDPSession(p)).send('Emulation.setCPUThrottlingRate',{rate:4});
   await p.goto(origin+'/index.html',{waitUntil:'domcontentloaded'});
   await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready);
   await seed(p);
   const row=id=>'[data-conversation="'+id+'"] .conversation';

   const chat='[data-drag="app_chat"]',settings='[data-drag="app_settings"]';

   async function tap(selector){
    await p.waitForLoadState("domcontentloaded");
    // The settings tile lives on the second home page. Use the actual page dot.
    if(selector===settings){
     const page=await p.locator(settings).evaluate(el=>el.closest('.home-page').dataset.page);
     if(await p.evaluate(n=>{const s=document.querySelector('#homeScreen');return Math.abs(s.scrollLeft-n*s.clientWidth)>3;},Number(page))){
      await tap('.page-dots [data-page="'+page+'"]');
      await p.waitForFunction(n=>{const s=document.querySelector('#homeScreen');return Math.abs(s.scrollLeft-n*s.clientWidth)<3;},Number(page));
     }
    }
    const point=await p.waitForFunction(sel=>{
     const el=document.querySelector(sel);
     if(!el||el.closest('[inert]')||document.documentElement.classList.contains('nf-enter'))return false;
     const b=el.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;
     return b.width&&b.height&&el.contains(document.elementFromPoint(x,y))?{x,y}:false;
    },selector);
    const {x,y}=await point.jsonValue();
    await p.touchscreen.tap(x,y);
   }
   async function go(from,to){
    await tap(from);
    await p.locator(to).first().waitFor({state:'visible'});
    return p.evaluate(()=>{
     const start=Number(sessionStorage.entryTap);
     return {start,visible:Math.round(performance.timeOrigin+performance.now())-start,dispatch:Math.round(performance.timeOrigin-start)};
    });
   }
   for(const pass of ['first','repeat']){
    const data={engine:engine.name(),pass};
    await p.locator('.page-dots [data-page="1"]').waitFor();
    const list=await go(chat,row('r0'));
    assert.equal(await p.locator('[data-conversation]').count(),80);
    const desktop=await go('.r21-desktop-return','.page-dots [data-page="1"]');
    data.list=[list.dispatch,list.visible,desktop.start-list.start];
    const menu=await go(settings,'.lp-item[data-idx="0"]');
    data.desktop=[desktop.visible,menu.start-desktop.start,desktop.dispatch];
    const home=await go('.lp-title','.page-dots [data-page="1"]');
    data.settings=[menu.dispatch,menu.visible,home.start-menu.start];
    data.returnMs=home.visible;
    console.log(JSON.stringify(data));
    if(pass==='repeat')break;

    await p.waitForLoadState('domcontentloaded');
   }
   assert.deepEqual(errors,[]);
  }finally{await browser.close();}

 }
}finally{server.close();}
