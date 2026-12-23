import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const engine=process.env.ENGINE||'chromium',apple=engine==='webkit';
const browser=await (apple?webkit:chromium).launch({executablePath:(apple?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH)||undefined});
const server=await startPwaBuiltServer();
const role='snow-fixture', count=500, snowKey='archive_v19_text_snow:fixture-account:'+role;
try {
  const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'no-preference'});
  await ctx.route(/^https?:\/\//,r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
  await ctx.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}}));
  await ctx.addInitScript(({role,count,snowKey})=>{
    if(!localStorage.getItem('__snow_fixture')){
      localStorage.setItem('__snow_fixture','1');
      localStorage.setItem('ai_custom_characters',JSON.stringify([{id:role,name:'落雪测试角色'}]));
      localStorage.setItem('chat_history_'+role,JSON.stringify(Array.from({length:count},(_,i)=>({
        mid:'snow'+i,role:'assistant',mode:'date',text:'茶杯旁有一张纸。\n\n“第'+i+'场。”\n\n他望着窗外。',time:1700000000000+i,
      }))));
      // Intentionally different values: an explicit shared role flag wins.
      localStorage.setItem('date_v5_scene_opts','{"snow":false}');
      localStorage.setItem(snowKey,'on');
    }
    addEventListener('DOMContentLoaded',()=>{
      const meta=document.createElement('meta');
      meta.name='mao-account-id';meta.content='fixture-account';document.head.append(meta);
    },{once:true});
    const probe=window.__snowProbe={signed:0,legacy:0,arcs:0,piles:0,textPiles:0,textLimit:0,maxArcs:0,maxPiles:0,storyRects:0,offset:0,scale:1,pending:0,maxPending:0};
    const request=window.requestAnimationFrame.bind(window),cancel=window.cancelAnimationFrame.bind(window),queued=new Set();
    window.requestAnimationFrame=function(fn){
      if(fn.name!=='snowFrame')return request(fn);
      let id=request(t=>{
        queued.delete(id);probe.pending=queued.size;
        const random=Math.random;
        if(probe.deterministic)Math.random=()=>[.5,.99,.99,.5,.5,.5][((probe.seedIx=(probe.seedIx||0)+1)-1)%6];
        try {fn(t*probe.scale+probe.offset)}
        finally {Math.random=random}
      });
      queued.add(id);probe.pending=queued.size;probe.maxPending=Math.max(probe.maxPending,probe.pending);
      return id;
    };
    window.cancelAnimationFrame=function(id){queued.delete(id);probe.pending=queued.size;return cancel(id)};
    const clear=CanvasRenderingContext2D.prototype.clearRect, arc=CanvasRenderingContext2D.prototype.arc;
    CanvasRenderingContext2D.prototype.clearRect=function(...args) {
      if(this.canvas.id==='snowCanvas'){probe.signed++;probe.arcs=0;probe.piles=0;probe.textPiles=0;}
      if(this.canvas.dataset.archiveTextSnow)probe.legacy++;
      return clear.apply(this,args);
    };
    CanvasRenderingContext2D.prototype.arc=function(...args){
      if(this.canvas.id==='snowCanvas'){
        probe.maxArcs=Math.max(probe.maxArcs,++probe.arcs);
        if(args[3]===Math.PI){probe.maxPiles=Math.max(probe.maxPiles,++probe.piles);if(args[1]<probe.textLimit-6)probe.textPiles++;}
      }
      return arc.apply(this,args);
    };
    const rect=Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect=function(){if(this.classList?.contains('msg-block'))probe.storyRects++;return rect.call(this)};
  },{role,count,snowKey});
  const page=await ctx.newPage();page.setDefaultTimeout(16000);
  await page.goto(server.origin+'/chat/date/date.html?id='+role);
  await page.waitForFunction(()=>window.__snowProbe.signed>4&&window.__snowProbe.arcs>0);
  assert.equal(await page.locator('#snowCanvas').count(),1);
  assert.equal(await page.locator('canvas[data-archive-text-snow]').count(),0);
  const ticks=()=>page.evaluate(()=>({...window.__snowProbe}));
  async function expectPaused(label) {
    await page.waitForTimeout(120);
    const before=await ticks();await page.waitForTimeout(140);const after=await ticks();
    assert.equal(after.pending,0,label);
    assert.equal(after.signed,before.signed,label);
    assert.equal(after.arcs,0,label);
  }
  await page.evaluate(()=>{dispatchEvent(new Event('pagehide'));});
  await expectPaused('pagehide');
  assert.deepEqual(await page.locator('#snowCanvas').evaluate(c=>[c.width,c.height]),[0,0]);
  await page.evaluate(()=>{dispatchEvent(new Event('pageshow'));});
  await page.waitForFunction(()=>window.__snowProbe.pending===1&&window.__snowProbe.arcs>0);
  await page.keyboard.press('Alt+ArrowRight');
  await expectPaused('drawer');
  await page.locator('#drawer summary').filter({hasText:'场景与背景'}).tap();
  const btn=page.locator('#snowToggle');
  assert.equal(await btn.getAttribute('aria-pressed'),'true');
  await btn.tap();
  assert.equal(await page.evaluate(k=>localStorage.getItem(k),snowKey),'off');
  await page.keyboard.press('Escape');
  await expectPaused('toggle OFF');
  assert.deepEqual(await page.locator('#snowCanvas').evaluate(c=>[c.width,c.height]),[0,0]);
  await page.reload();
  await page.waitForFunction(()=>window.__dateSnow);
  await expectPaused('reload keeps OFF');
  await page.keyboard.press('Alt+ArrowRight');
  await page.locator('#drawer summary').filter({hasText:'场景与背景'}).tap();
  await btn.tap();
  assert.equal(await page.evaluate(k=>localStorage.getItem(k),snowKey),'on');
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>window.__snowProbe.arcs>0);
  // Paint pixels, not just function calls, and keep the effect out of touch hit testing.
  const actualPixels=await page.locator('#snowCanvas').evaluate(c=>{
    const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
    return getComputedStyle(c).pointerEvents==='none'&&data.some((v,i)=>i%4===3&&v>0);
  });
  if(!actualPixels)await page.waitForFunction(()=>{
    const c=document.getElementById('snowCanvas');
    return c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4===3&&v>0);
  });
  assert.equal(await page.locator('#snowCanvas').evaluate(c=>getComputedStyle(c).pointerEvents),'none');

  // Stress recent and earlier chunks without altering the 500 persisted records.
  const before=await ticks();
  await page.evaluate(async()=>{
    const s=document.querySelector('#story');
    const p=window.__snowProbe;
    for(let n=0;n<40;n++){
      s.scrollTop=(n%8)/8*(s.scrollHeight-s.clientHeight);
      if(n===10)document.querySelector('#dateInput').dispatchEvent(new Event('input',{bubbles:true}));
      await new Promise(r=>requestAnimationFrame(r));
    }
    s.scrollTop=0;

  });
  await page.waitForTimeout(250);
  const after=await ticks();
  assert.ok(after.signed>before.signed&&after.legacy===0);
  assert.ok(after.storyRects-before.storyRects<650,'measure near viewport, not whole story');
  assert.equal(after.maxPending,1);
  assert.ok(after.maxArcs<=570&&after.maxPiles<=450,JSON.stringify(after));
  // Create a visible pile at a known x and accelerate only the animation
  // timestamp across its new 2s hold and 5s fade lifespan while real time is unchanged.
  await page.evaluate(()=>{const p=window.__snowProbe, composer=document.querySelector('#dateForm'), canvas=document.querySelector('#snowCanvas');
    p.textLimit=composer.getBoundingClientRect().top-canvas.getBoundingClientRect().top;p.scale=4;p.deterministic=true;});
  await page.waitForFunction(()=>window.__snowProbe.textPiles>0,{},{timeout:26000});
  const pileAt=await ticks();
  await page.evaluate(()=>{window.__snowProbe.offset+=7500;});
  await page.waitForFunction(old=>window.__snowProbe.signed>old&&window.__snowProbe.textPiles===0,pileAt.signed);
  assert.ok(pileAt.maxPiles>0&&pileAt.maxPiles<=450);
  // Mutation invalidates geometry without polling or creating an extra frame
  // loop. This is a transient synthetic fixture node; history is untouched.
  const beforeInsert=await ticks();
  await page.locator('#story').evaluate(story=>{
    const added=story.firstElementChild.cloneNode(true);
    story.prepend(added);
    requestAnimationFrame(()=>added.remove());
  });
  await page.waitForFunction(old=>window.__snowProbe.storyRects>old,beforeInsert.storyRects);
  const mounted=await page.locator('#story .msg-block').count();assert.ok(mounted>40&&mounted<count,'old pages load on demand without mounting all 500');assert.ok(await page.locator('#story .msg-block[data-idx="'+(count-1)+'"]').count());
  assert.equal(await page.evaluate(id=>JSON.parse(localStorage.getItem('chat_history_'+id)).length,role),count);
  console.log('PASS',engine,JSON.stringify({count,frames:after.signed-before.signed,rectReads:after.storyRects-before.storyRects,maxArcs:after.maxArcs,maxPiles:pileAt.maxPiles,maxRAF:after.maxPending}));
} finally { await browser.close();await server.close(); }
