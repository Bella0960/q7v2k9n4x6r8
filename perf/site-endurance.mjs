// Reuse one page and browser process. Forced collection is outside the timers.
// Chrome DevTools heap samples are renderer JS only, not physical-device RSS.
import { chromium, devices } from 'playwright';
import assert from 'node:assert/strict';
import { startPwaBuiltServer } from '../tests/helpers/pwa-built-server.mjs';

const b=await chromium.launch();
const s=await startPwaBuiltServer({root:process.env.DIST||'dist'});
try{
  const p=await b.newPage({...devices['Pixel 7'],viewport:{width:390,height:844},deviceScaleFactor:1,serviceWorkers:'block'});
  const session=await p.context().newCDPSession(p);
  const routes=[
    ['chat','.r21-desktop-return'],['shop','.back-btn[onclick*="index.html"]'],
    ['inspect','#backHome'],['forum','#backButton'],['music','button[onclick*="index.html"]'],
  ];
  const problems=[];
  p.setDefaultTimeout(9000);
  p.on('pageerror',e=>problems.push(e.message));
  await p.addInitScript(()=>{
    document.addEventListener('click',()=>sessionStorage.enduranceClick=Date.now(),true);
  });
  await p.goto(s.origin+'/index.html');
  async function ready(selector){
    await p.waitForFunction(selector=>{
      const el=document.querySelector(selector),r=el?.getBoundingClientRect();
      return performance.getEntriesByType('navigation')[0]?.domContentLoadedEventEnd && r?.width &&
        !el.disabled && !el.closest('[inert]') && el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    },selector);
    return p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(Date.now()-Number(sessionStorage.enduranceClick))))));
  }
  for(let i=0;i<50;i++){
    const [id,back]=routes[i%routes.length],tile='[data-drag="app_'+id+'"]';
    await p.locator(tile).tap();
    const open=await ready(back);
    await p.locator(back).first().tap();
    const home=await ready(tile);
    assert.equal(new URL(p.url()).pathname,'/index.html');
    assert.ok(open>0&&home>0);
    const sample={i,id,open,home,release:s.release,version:b.version()};
    if(i%5===4){
      await session.send('HeapProfiler.collectGarbage');
      sample.heap=(await session.send('Runtime.getHeapUsage')).usedSize;
      sample.counters=await session.send('Memory.getDOMCounters');
    }
    console.log(JSON.stringify(sample));
  }
  assert.deepEqual(problems,[]);
}finally{await b.close();await s.close();}
