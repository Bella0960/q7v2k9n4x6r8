// ENGINE=chromium DIST=dist node perf/early-entry.mjs
// Hold just one parser-blocking desktop dependency until the real tap is observed.
import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {startServer,context,seed} from './entry-fixture.mjs';
const target=process.env.TARGET||'chat';
assert.ok(['chat','settings'].includes(target));
assert.ok(['chromium','webkit'].includes(process.env.ENGINE));
let release,requested=false,navigations=0;
const held=new Promise(r=>{release=r;});
const {server,origin}=await startServer(async req=>{
 if(req.url.startsWith(target==='chat'?'/chat/v21/home.html':'/settings/settings.html'))navigations++;
 if(req.url.startsWith('/desktop/js/script.js')){requested=true;await held;}
});
try {
 for(const engine of [chromium,webkit]){
  if(engine.name()!==process.env.ENGINE)continue;
  const browser=await engine.launch({proxy:{server:origin,bypass:'127.0.0.1'}});
  try{
   const ctx=await context(browser,engine===webkit,origin);
   await ctx.addInitScript(target=>{
    addEventListener('click',e=>{
     if(e.target.closest('[data-drag="app_'+target+'"]')){
      sessionStorage.earlyHit=document.readyState;
      sessionStorage.earlyAt=performance.timeOrigin+performance.now();
     }
    },true);
   },target);
   const p=await ctx.newPage(),errors=[];
   p.on('pageerror',e=>errors.push(e.message));
   p.setDefaultTimeout(30000);
   if(engine===chromium)await (await ctx.newCDPSession(p)).send('Emulation.setCPUThrottlingRate',{rate:4});
   try{
    await p.goto(origin+'/index.html',{waitUntil:'commit'});
    const tile=p.locator('[data-drag="app_'+target+'"]');
    await tile.waitFor({state:'visible',timeout:8000});
    await p.waitForFunction(()=>typeof maoDesktopTileNavigation==='function');
    await seed(p);
    assert.ok(requested);
    const box=await tile.boundingBox();
    const meta=await tile.evaluate(el=>{
     const b=el.getBoundingClientRect();
     return [el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)),document.readyState];
    });
    assert.deepEqual(meta,[true,'loading']);
    const url=target==='chat'?'**/chat/v21/home.html':'**/settings/settings.html';
    const x=box.x+box.width/2,y=box.y+box.height/2;
    if(process.env.GESTURES){
     assert.equal(engine,chromium);
     const cdp=await ctx.newCDPSession(p);
     const touch=(type,dx=0)=>cdp.send('Input.dispatchTouchEvent',{
      type,touchPoints:type==='touchEnd'?[]:[{x:x+dx,y,id:1}]
     });
     await tile.evaluate(el=>el.click());
     await touch('touchStart');await p.waitForTimeout(400);await touch('touchEnd');
     await touch('touchStart');await touch('touchMove',18);await touch('touchEnd');
     await p.evaluate(()=>document.body.classList.add('home-editing'));
     await p.touchscreen.tap(x,y);
     await p.evaluate(()=>document.body.classList.remove('home-editing'));
     await p.waitForTimeout(150);
     assert.equal(navigations,0);
    }
    await p.touchscreen.tap(x,y);
    const entered=await p.waitForURL(url,{waitUntil:'commit',timeout:3000}).then(()=>true,()=>false);
    release();
    await p.waitForLoadState('domcontentloaded');
    const hit=await p.evaluate(()=>sessionStorage.earlyHit);
    assert.equal(hit,'loading');
    let visible=null,dispatch=null;
    if(entered){
     const selector=target==='chat'?'[data-conversation="r0"] .conversation':'.lp-item[data-idx="0"]';
     await p.locator(selector).first().waitFor();
     visible=await p.evaluate(()=>Math.round(performance.timeOrigin+performance.now()-sessionStorage.earlyAt));
     dispatch=await p.evaluate(()=>Math.round(performance.timeOrigin-sessionStorage.earlyAt));
     if(target==='chat')assert.equal(await p.locator('[data-conversation]').count(),80);
    }
    console.log(JSON.stringify({engine:engine.name(),target,entered,hit,box,visible,dispatch,navigations}));
    assert.equal(navigations,entered?1:0);
    if(!process.env.BASELINE||engine===webkit)assert.ok(entered);
   }finally{release();}
   assert.deepEqual(errors,[]);
  }finally{await browser.close();}

 }
}finally{server.close();}
