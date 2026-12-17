import {chromium} from 'playwright';
import assert from 'node:assert/strict';


// Check the running review server, including stale release failures. No routing or DOM edits.
const url='http://127.0.0.1:4410/settings/settings.html';
const browser=await chromium.launch();
try {
  await Promise.all([320,360,375,390,393,411,412,430,600,1280].map(async width=>{
    const height=width===320?640:844;
    const page=await browser.newPage({viewport:{width,height},isMobile:width<1000,hasTouch:true});
    page.setDefaultTimeout(6000);
    const calls=[];
    page.on('request',r=>{if(new URL(r.url()).pathname.startsWith('/api/accounts/')) calls.push(r.url())});
    const script=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/v9-real-bridge.js'));
    await page.goto(url);
    assert.equal((await script).status(),200);
    const enter=async()=>{await page.locator('.lp-item[data-idx="0"]').tap();await page.waitForTimeout(1500)};
    await enter();
    const host=page.locator('[data-v9-page="01"]');
    const q=s=>host.locator(s);
    const label=host.getByText('测试模式 · 原稿演示');
    assert.ok(await label.isVisible());
    for(const value of ['99.8','SAFE','Una.','004-891','VERIFIED']) assert.ok((await q('.page').innerText()).includes(value));
    assert.equal(await q('.device').count(),3);
    assert.equal(await q('.revoke').count(),2);
    assert.ok(await q('.page').evaluate(e=>e.scrollWidth<=e.clientWidth));
    const shot=async suffix=>{
      if(process.env.R3_OUT) await page.screenshot({path:process.env.R3_OUT+'/entry-'+width+suffix+'.png'});
    };
    await shot('');
    await q('#logoutButton').scrollIntoViewIfNeeded();
    const end=await q('#logoutButton').boundingBox();
    assert.ok(end.y+end.height<=height+1);
    await shot('-bottom');
    assert.deepEqual(calls,[]);
    if(width===390){
      await label.tap();
      await page.waitForURL(url+'?r3=live');
      await enter();
      assert.ok(calls.some(u=>u.endsWith('/me')));
      assert.ok(calls.some(u=>u.endsWith('/security')));
      assert.equal(await label.count(),0);
    }
    console.log('PASS',width);
    await page.close();
  }));
} finally {await browser.close()}
