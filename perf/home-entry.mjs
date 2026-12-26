// DIST=/path/to/dist node perf/home-entry.mjs
import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {startServer,context,seed} from './entry-fixture.mjs';
const snow=process.env.SNOW!=='off';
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
    window.entry={draws:0};
    const clear=CanvasRenderingContext2D.prototype.clearRect;
    CanvasRenderingContext2D.prototype.clearRect=function(){
     if(this.canvas.dataset.archiveTextSnow){
      entry.first??=now();
      entry.draws++;
     }
     return clear.apply(this,arguments);
    };
    addEventListener('input',e=>{if(e.target.id==='messageInput')entry.input=now();},true);
   });
   const p=await ctx.newPage(),errors=[];
   p.on('pageerror',e=>errors.push(e.message));
   p.setDefaultTimeout(30000);
   if(engine===chromium)await (await ctx.newCDPSession(p)).send('Emulation.setCPUThrottlingRate',{rate:4});
   await p.goto(origin+'/index.html',{waitUntil:'domcontentloaded'});
   await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready);
   await seed(p);
   const row=id=>'[data-conversation="'+id+'"] .conversation';
   await p.evaluate(on=>localStorage.setItem('v21_chat_settings_r0',JSON.stringify({textSnow:on})),snow);
   const chat='[data-drag="app_chat"]',settings='[data-drag="app_settings"]';
   const stamp=()=>p.evaluate(()=>Math.round(performance.timeOrigin+performance.now()));
   async function tap(selector){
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
     return {start,visible:Math.round(performance.timeOrigin+performance.now())-start,draws:entry.draws};
    });
   }
   for(const pass of process.env.ONCE ? ['first'] : ['first','repeat']){
    const data={engine:engine.name(),snow,pass};
    await p.locator('.page-dots [data-page="1"]').waitFor();
    const list=await go(chat,row('r0'));
    assert.equal(await p.locator('[data-conversation]').count(),80);
    const room=await go(row('r0'),'#p-chat.active [data-archive-message="2999"]');
    data.list=[list.visible,room.start-list.start,list.draws];
    await p.waitForFunction(()=>window.chatLoadedRange?.()?.list.length===3000);
    await tap('#messageInput');
    await p.keyboard.insertText('test');
    assert.equal(await p.inputValue('#messageInput'),'test');
    const state=await p.evaluate(()=>({
     ...entry,id:MaoV21Chat.current().id,len:chatLoadedRange().list.length,on:chatSnowEnabled(),
     last:document.querySelector('#chatStream [data-archive-message="2999"]').textContent
    }));
    assert.equal(state.id,'r0');assert.equal(state.len,3000);assert.equal(state.on,snow);
    assert.match(state.last,/r0 历史消息 2999/);
    data.chat=[room.visible,state.input-room.start,state.first?state.first-room.start:null,state.draws];
    await p.locator('#messageInput').fill('');
    await p.waitForTimeout(350);
    data.later=await p.evaluate(()=>{
     addEventListener('pagehide',()=>{
      const c=document.querySelector('[data-archive-text-snow]');
      sessionStorage.entryHide=JSON.stringify([c?.width,c?.height]);
     });
     return entry.draws;
    });
    if(!snow)assert.equal(data.later,0);
    const back=await go('#p-chat .chat-head button',row('r0'));
    data.hide=await p.evaluate(()=>sessionStorage.entryHide);
    const desktop=await go('.r21-desktop-return','.page-dots [data-page="1"]');
    data.back=[back.visible,desktop.start-back.start];
    const menu=await go(settings,'.lp-item[data-idx="0"]');
    data.desktop=[desktop.visible,menu.start-desktop.start,desktop.draws];
    await tap('.lp-item[data-idx="0"]');
    await p.locator('#deckUi.active #backBtn').waitFor();
    data.settings=[menu.visible,(await stamp())-menu.start,menu.draws];
    console.log(JSON.stringify(data));
    if(process.env.ONCE||pass==='repeat')break;
    await p.waitForTimeout(1200);
    await tap('#backBtn');
    await p.locator('#launchpad:not([inert]) .lp-title').waitFor();
    await p.waitForTimeout(800);
    await go('.lp-title',chat);await p.waitForTimeout(800);
   }
   assert.deepEqual(errors,[]);
  }finally{await browser.close();}

 }
}finally{server.close();}
