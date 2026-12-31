// Entirely intercepted browser fixture. No site, listener, real credentials or outbound traffic.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import worker from '../worker.js';
import { createHarness } from './fixtures/admin-cloud-harness.mjs';

const h = createHarness();
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
try {
  await h.bootstrapAdmin();
  const user = await h.createActiveUser('frame_test');
  const env = {
    CLOUD_DB:{idFromName:id=>id,get:()=>({async fetch(req) {
      const r = await h.call(new URL(req.url).pathname,{cookie:req.headers.get('cookie')});
      return new Response(r.text,{status:r.status,headers:r.headers});
    }})},
    ASSETS:{fetch:async()=>new Response('<html><head></head><body id="private">synthetic</body></html>',
      {headers:{'content-type':'text/html'}})}
  };
  const ctx = await browser.newContext({serviceWorkers:'block'});
  const origin = 'https://app.example.test';
  let delivered = 0;
  await ctx.route('**/*',async route=>{
    const u = new URL(route.request().url());
    if (u.pathname==='/host') return route.fulfill({contentType:'text/html',
      body:'<iframe src="'+origin+'/index.html"></iframe>'});
    if (u.href!==origin+'/index.html') return route.abort();
    const response = await worker.fetch(new Request(u.href,{headers:{cookie:user.cookie}}),env);
    assert.equal(response.status,200);
    delivered++;
    return route.fulfill({status:200,headers:Object.fromEntries(response.headers),body:await response.text()});
  });
  const page=await ctx.newPage();
  await page.goto(origin+'/index.html');
  assert.equal(await page.locator('#private').count(),1);
  await page.goto(origin+'/host');
  assert.equal(await page.frameLocator('iframe').locator('#private').count(),1);
  await page.goto('https://foreign.example.test/host');
  assert.equal(delivered,3);
  assert.equal(await page.frameLocator('iframe').locator('#private').count(),0);
  console.log('PASS top-level and same-origin content visible, foreign frame rejected by Chromium');
} finally {
  await browser.close();
  h.db.close();
}
