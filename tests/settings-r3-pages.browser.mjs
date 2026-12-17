import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const server=await startPwaBuiltServer(), browser=await chromium.launch();
const panels={
  '03':['servicePage','bindingsPage'],
  '04':['permissionsPage','devicesPage'],
  '05':['scopePage','wallpaperPage','iconsPage','fontsPage','statusPage','desktopPage'],
  '09':['soundPage','hapticPage','longPressPage','rolePage']
};
async function check(width,standalone){
  const p=await browser.newPage({viewport:{width,height:width===320?640:844},isMobile:width<1000,hasTouch:true,serviceWorkers:'block'});
  p.setDefaultTimeout(8000);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.name));
  await p.route('**/*',r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
  if(standalone)await p.addInitScript(()=>{
    const native=window.matchMedia.bind(window);
    window.matchMedia=q=>native(q.replaceAll('(display-mode: standalone)','(min-width:0px)'));
    Object.defineProperty(navigator,'standalone',{value:true});
  });
  try {
    await p.goto(server.origin+'/settings/settings.html');
    assert.equal(await p.locator('.subpage[id^="sub-"]').count(),20);
    for(let n=2;n<=13;n++){
      const k=String(n).padStart(2,'0');
      await p.locator('.lp-item[data-idx="'+(n-1)+'"]').tap();
      const host=p.locator('[data-v9-page="'+k+'"]');
      await host.locator('style').first().waitFor({state:'attached'});
      await p.waitForTimeout(1150);
      assert.ok(await host.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && Math.abs(el.getBoundingClientRect().x)<2),k+' host '+width);
      for(const [i,id] of (panels[k]||[]).entries()){
        const open=k==='03'?['#openService','#openBindings'][i]:k==='04'?['#openPermissions','#openDevices'][i]:k==='05'?'[data-open="'+id+'"]':'[data-open-sub="'+id+'"]';
        await host.locator(open).first().tap();
        const sub=host.locator('#'+id);
        await p.waitForTimeout(500);
        assert.ok(await sub.evaluate(e=>e.classList.contains('active')&&e.scrollWidth<=e.clientWidth+1),id+' '+width);
        await sub.locator('[data-back],[data-close-sub],[data-close]').first().tap();
        await p.waitForTimeout(450);
        assert.ok(!(await sub.evaluate(e=>e.classList.contains('active'))),id);
      }
      console.log('PASS',width,standalone,k);
      await p.locator('#deckUi > #backBtn').tap();
      await p.waitForTimeout(950);
    }
    assert.deepEqual(errors,[]);
  } finally {await p.close()}
}
try {
  for(const mode of [false,true]) for(const widths of [[320,360,375,390,393],[411,412,430,600,1280]]){
    for(const result of await Promise.allSettled(widths.map(w=>check(w,mode))))if(result.status==='rejected'){console.error(result.reason);process.exitCode=1}
  }
}finally{await browser.close();await server.close()}
