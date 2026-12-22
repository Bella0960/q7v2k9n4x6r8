import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const engine=process.env.ENGINE||'chromium',apple=engine==='webkit';
const browser=await (apple?webkit:chromium).launch({executablePath:(apple?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH)||undefined});
const server=await startPwaBuiltServer();
try {
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'no-preference'});
 await ctx.route('**/*',r=>new URL(r.request().url()).origin===server.origin?r.continue():r.abort());
 await ctx.addInitScript(()=>{
    const p=window.__novelSnowProbe={clears:{library:0,studio:0,readers:0,author:0},pending:0,max:0};
    const request=window.requestAnimationFrame.bind(window),cancel=window.cancelAnimationFrame.bind(window),queued=new Set();
    window.requestAnimationFrame=function(fn){
      if(!['animate','snowFrame'].includes(fn.name))return request(fn);
      let id=request(t=>{queued.delete(id);p.pending=queued.size;fn(t)});
      queued.add(id);p.pending=queued.size;p.max=Math.max(p.max,p.pending);return id;
    };
    window.cancelAnimationFrame=function(id){queued.delete(id);p.pending=queued.size;return cancel(id)};
    const clear=CanvasRenderingContext2D.prototype.clearRect;
    CanvasRenderingContext2D.prototype.clearRect=function(...args){
      const name=this.canvas.closest('.page-view')?.dataset.page;
      if(this.canvas.id==='snowCanvas'&&name)p.clears[name]++;
      return clear.apply(this,args);
    };
 });
 const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const sample=()=>page.evaluate(()=>({p:structuredClone(window.__novelSnowProbe),bits:[...document.querySelectorAll('.page-view #snowCanvas')].map(c=>({name:c.closest('.page-view').dataset.page,pixels:c.width*c.height}))}));
 await page.goto(server.origin+'/novel/workshop.html');
 await page.waitForFunction(()=>window.__novelSnowProbe.clears.library>=3);await page.waitForTimeout(250);
 const initial=await sample();
 for(let i=0;i<3;i++) for(const name of ['studio','readers','author','library']){
   await page.locator('.global-nav [data-target="'+name+'"]').tap();
   await page.waitForSelector('.page-'+name+'.active');
   await page.waitForTimeout(100);
      const a=await sample();assert.equal(a.p.pending,1);
      for(const b of a.bits)assert.equal(b.pixels>0,b.name===name,b.name);
 }
 await page.waitForTimeout(250);const switched=await sample();
 const before=await sample();await page.waitForTimeout(250);const after=await sample();
 console.log('SAMPLE',engine,JSON.stringify({initial,switched,delta:Object.fromEntries(Object.keys(before.p.clears).map(k=>[k,after.p.clears[k]-before.p.clears[k]]))}));
  assert.equal(after.p.pending,1);assert.equal(after.p.max,1,'at most one queued snow frame across all pages');
  assert.ok(after.p.clears.library>before.p.clears.library);
  for(const name of ['studio','readers','author'])assert.equal(after.p.clears[name],before.p.clears[name],name);
  await page.evaluate(()=>dispatchEvent(new Event('pagehide')));await page.waitForTimeout(100);const paused=await sample();await page.waitForTimeout(200);assert.deepEqual(await sample(),paused);assert.equal(paused.p.pending,0);assert.ok(paused.bits.every(b=>b.pixels===0));
  await page.evaluate(()=>dispatchEvent(new Event('pageshow')));await page.waitForFunction(()=>window.__novelSnowProbe.pending===1);
  await page.waitForFunction(()=>{const c=document.querySelector('.page-library #snowCanvas');return c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4===3&&v>0)});
  assert.deepEqual(errors,[]);
 console.log('PASS',engine);
}finally{await browser.close();await server.close();}
