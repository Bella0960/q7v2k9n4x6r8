import assert from 'node:assert/strict';
import { chromium,webkit,devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit';
const browser=apple?await webkit.launch():await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
const server=await startPwaBuiltServer();
const account={id:'MAO-FORUMQA0001',role:'user',status:'active'};
const widths=(process.env.FORUM_WIDTH?[Number(process.env.FORUM_WIDTH)]:[360,375,390,393,412,430,600,768]);
const labels=['讨论','发现','消息','我的'];
try {
  for(const width of widths) {
    const height=width>=600?960:844;
    const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width,height},screen:{width,height},serviceWorkers:'block',reducedMotion:'reduce'});
    const communityRequests=[];
    await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(/^\/api\/(?:admin\/)?community(?:\/|$)/.test(u.pathname)){communityRequests.push(u.pathname);return r.fulfill({status:404,body:'not available'})}if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account}});return r.continue()});
    await ctx.addInitScript(()=>{if(!location.pathname.endsWith('/forum/forum.html'))return;window.__testForumViewport=(l,v)=>{Object.defineProperty(window,'innerHeight',{configurable:true,get:()=>l});Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>v});window.dispatchEvent(new Event('resize'));visualViewport.dispatchEvent(new Event('resize'))}});
    const page=await ctx.newPage(), errors=[];page.on('pageerror',e=>errors.push(e.message));
    try {
      const url=server.origin+'/forum/forum.html';
      await page.goto(url,{waitUntil:'domcontentloaded'});
      const nav=page.getByRole('navigation',{name:'论坛导航'}),hit=page.locator('.maomao-global-home-indicator-hit-target');
      await hit.waitFor();await nav.waitFor();
      const metrics=()=>page.evaluate(()=>{const n=document.querySelector('.bottom-nav'),b=n.getBoundingClientRect(),h=document.querySelector('.maomao-global-home-indicator-hit-target').getBoundingClientRect();const tabRects=[...n.querySelectorAll('button')].map(t=>{const r=t.getBoundingClientRect();return{bottom:r.bottom,hit:t.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}});return{navBottom:b.bottom,visible:Math.min(innerHeight,visualViewport.height),height:h.height,width:h.width,hitTop:h.top,hitBottom:h.bottom,tabRects,overflow:document.documentElement.scrollWidth>innerWidth,barBottom:getComputedStyle(document.querySelector('.maomao-global-home-indicator')).bottom}});
      async function assertVisible(){await page.waitForFunction(()=>Math.abs(document.querySelector('.bottom-nav').getBoundingClientRect().bottom-Math.min(innerHeight,visualViewport.height))<=1);const m=await metrics();assert.ok(m.tabRects.every(t=>t.hit&&t.bottom<=m.visible+1),JSON.stringify(m));assert.equal(m.overflow,false);assert.deepEqual(await nav.getByRole('button').allTextContents(),labels);return m;}
      const normal=await assertVisible();assert.equal(normal.height,4);assert.equal(normal.width,84);assert.ok(normal.tabRects.every(t=>t.bottom<=normal.hitTop+1),'original tabs should not overlap the home return hit target');
      async function resizeMeasured(layout,visible) {
        await page.evaluate(([l,v])=>{window.__forumSyntheticResizeStarted=performance.now();window.__testForumViewport(l,v)},[layout,visible]);
        await page.waitForFunction(()=>Math.abs(document.querySelector('.bottom-nav').getBoundingClientRect().bottom-Math.min(innerHeight,visualViewport.height))<=1,null,{timeout:1000});
        const ms=await page.evaluate(()=>performance.now()-window.__forumSyntheticResizeStarted);assert.ok(ms<1000);await assertVisible();
        console.log('synthetic toolbar resize observed (ms)',width,layout,visible,Math.round(ms));
      }
      await resizeMeasured(height-160,height-80);
      await resizeMeasured(height-70,height-160);
      await resizeMeasured(height,height);
      // Real buttons still switch original routes. The return line remains functional.
      await nav.getByRole('button',{name:'发现'}).tap();assert.equal(await nav.locator('.nav-item.active').textContent(),'发现');await nav.getByRole('button',{name:'讨论'}).tap();
      for(const [label,dest] of [['消息','forum-notifications.html'],['我的','forum-profile.html']]){
        await nav.getByRole('button',{name:label}).tap();await page.waitForURL('**/'+dest);await page.goBack();await page.waitForURL('**/forum/forum.html');await assertVisible();
      }
      await hit.tap();await page.waitForURL('**/index.html');
      assert.equal(communityRequests.length,0);assert.deepEqual(errors,[]);console.log('PASS',apple?'WebKit':'Chromium',width,normal);
    } finally {await ctx.close()}
  }
} finally {await browser.close();await server.close()}
