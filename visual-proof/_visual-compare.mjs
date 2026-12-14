import { chromium } from 'playwright';
const BASE = 'http://127.0.0.1:5173/settings/settings.html';
const VIEWPORTS = [[375,844],[390,844],[430,844],[1280,900]];
const br = await chromium.launch({ headless: true, args: ['--no-sandbox', '--no-proxy-server', '--force-color-profile=srgb'] });
let pass=0, fail=0;
const check=(n,ok,x='')=>{console.log((ok?'PASS':'FAIL')+' '+n+(x?' :: '+x:''));ok?pass++:fail++;};

for (const [w,h] of VIEWPORTS) {
  const c = await br.newContext({ viewport:{width:w,height:h}, isMobile:w<500, hasTouch:w<500, serviceWorkers:'block' });
  await c.route('**/*', r => { const u=r.request().url(); if(!u.startsWith('http://127.0.0.1:5173/')) return r.abort(); if(u.includes('/api/')) return r.fulfill({status:200,contentType:'application/json',body:'{}'}); return r.continue(); });
  const p = await c.newPage();
  const errs=[]; p.on('pageerror',e=>errs.push(e.message.slice(0,80)));
  await p.goto(BASE,{waitUntil:'domcontentloaded'}); await p.waitForTimeout(500);
  await p.screenshot({path:`visual-proof/v9-r3-launch-${w}.png`});
  // 关键子屏：贴纸(11)、账户(01)、外观(05)
  for (const [idx,key] of [[10,'11'],[0,'01'],[4,'05']]) {
    await p.evaluate(i=>document.querySelectorAll('.lp-item')[i].click(),idx);
    await p.waitForTimeout(1300);
    await p.screenshot({path:`visual-proof/v9-r3-${key}-${w}.png`});
    const r = await p.evaluate(k=>{const sr=document.querySelector('.v9-shadow-host[data-v9-page="'+k+'"]').shadowRoot;const host=sr.host;const b=getComputedStyle(sr.querySelector('.page,body,:host > div')||host);return {mounted:window.__V9_MOUNT__.mounted.includes(k),bg:b.backgroundColor,overflow:sr.querySelector('.page')?.scrollWidth>sr.querySelector('.page')?.clientWidth}},key);
    check(`${w} 屏${key}挂载`, r.mounted);
    await p.evaluate(()=>backToIndex&&backToIndex()); await p.waitForTimeout(1250);
  }
  check(`${w} 零JS错误`, errs.length===0, errs.join('|'));
  await c.close();
}
console.log('RESULT pass='+pass+' fail='+fail);
await br.close();
