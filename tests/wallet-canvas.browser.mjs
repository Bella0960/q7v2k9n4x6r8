import assert from 'node:assert/strict';
import {chromium, webkit} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

const server = await startPwaBuiltServer({navigationAccountFixture:true});
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch({executablePath:engine.executablePath()});
    try {
      for (const width of [390, 768, 1180, 1440]) {
        const mobile = width < 1440;
        const page = await browser.newPage({viewport:{width,height:820}, hasTouch:mobile, isMobile:mobile, serviceWorkers:'block'});
        await page.route('**/*', r=>new URL(r.request().url()).origin===server.origin?r.continue():r.abort());
        for (const name of ['wallet','wallet-satisfied-v1','family-cards','close-pay','shop','shop-admin','finance','takeout']) {
          await page.goto(server.origin+'/wallet/'+name+'.html',{waitUntil:'domcontentloaded'});
          const expected = name==='wallet-satisfied-v1'?'rgb(242, 242, 247)':'rgb(247, 247, 249)';
          if (name==='family-cards') assert.equal(await page.locator('.top-title').textContent(),'钱包 / 权益');
          if (!mobile) {
            if (name==='wallet') assert.equal(await page.locator('body').evaluate(b=>getComputedStyle(b).backgroundColor),'rgb(229, 229, 229)');
            continue;
          }
          if (name==='shop') {
            await page.locator('[onclick^="openDetail("]').first().evaluate(el=>el.click());
            assert.ok(await page.locator('#detailView').isVisible());
          }
          const result = await page.evaluate(()=>{
            const colors=()=>[document.documentElement,document.body].map(el=>getComputedStyle(el).backgroundColor);
            const initial=colors();
            const scroll=document.querySelector('#detailView') ? document.scrollingElement : [...document.querySelectorAll('body *')].find(el=>el.clientHeight>100 && /auto|scroll/.test(getComputedStyle(el).overflowY)) || document.scrollingElement;
            const filler=document.createElement('div');
            filler.style.cssText='min-height:300vh;flex-shrink:0';
            (scroll===document.scrollingElement?document.body:scroll).append(filler);
            scroll.scrollTop=scroll.scrollHeight;
            return {colors:[...initial,...colors()],bottom:scroll.scrollTop>0 && scroll.scrollHeight-scroll.scrollTop-scroll.clientHeight<2};
          });
          assert.deepEqual(result.colors,Array(4).fill(expected),engine.name()+width+name);
          assert.ok(result.bottom,engine.name()+width+name);
          console.log(engine.name(),width,name,'PASS');
        }
        await page.close();
      }
    } finally { await browser.close(); }
  }
} finally { await server.close(); }
