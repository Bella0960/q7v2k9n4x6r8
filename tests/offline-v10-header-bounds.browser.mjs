import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit';
const server=await startPwaBuiltServer();
const browser=await (apple?webkit:chromium).launch(apple?{}:{executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
const longName='很长的正式角色名'.repeat(7);
const custom={placeEn:'SAPPOROCOFFEEWINDOW'.repeat(8),weatherEn:'EASTERNSNOWSTORM'.repeat(8),placeZh:'一个很长的中文临窗咖啡馆名字'.repeat(6),weatherZh:'持续降温和大雪'.repeat(10)};
try {
  for (const width of [360,390]) {
    const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width,height:740},serviceWorkers:'block'});
    await ctx.route(/^https?:\/\//,r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
    await ctx.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}}));
    await ctx.addInitScript(({longName,custom})=>{
      window.__dateViewportProbe=[];window.__dateEntryAnimations=[];document.addEventListener('animationstart',e=>{if(e.target.matches?.('.page.sys-root')&&/^nf(?:Push|Pop|Tab)In$/.test(e.animationName))window.__dateEntryAnimations.push(e.animationName)},true);let frames=0;function sample(){const h=document.querySelector('.header-b');if(h){window.__dateViewportProbe.push({inner:innerWidth,scroll:document.documentElement.scrollWidth,visual:visualViewport?.width||innerWidth,entry:document.documentElement.classList.contains('nf-enter')});frames++;}if(frames<30)requestAnimationFrame(sample);}requestAnimationFrame(sample);
      if(localStorage.getItem('header-fixture-on')) return;
      localStorage.setItem('header-fixture-on','1');
      localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'date-long',name:longName,persona:'独立角色资料'}]));
      localStorage.setItem('chat_history_date-long',JSON.stringify([{role:'assistant',mode:'date',text:'“我已经到了。”',mid:'header-m1',time:1700000000000}]));
      localStorage.setItem('date_v5_scene_opts',JSON.stringify(custom));
    },{longName,custom});
    const page=await ctx.newPage();
    await page.goto(server.origin+'/chat/date/date.html?id=date-long');
    await page.getByText('“我已经到了。”',{exact:true}).waitFor();
    await page.waitForFunction(()=>document.querySelector('#sceneMeta')?.getAttribute('aria-label')?.includes('SAPPOROCOFFEEWINDOW'));
    const measure=()=>page.evaluate(()=>{
      const b=s=>document.querySelector(s).getBoundingClientRect();
      const clip=s=>{const e=document.querySelector(s),c=getComputedStyle(e);return {scroll:e.scrollWidth,client:e.clientWidth,ellipsis:c.textOverflow,wrap:c.whiteSpace}};
      return {vw:innerWidth,overflow:document.documentElement.scrollWidth,row:b('.id-row').toJSON(),meta:b('#sceneMeta').toJSON(),role:b('#profileBtn').toJSON(),header:b('.header-b').toJSON(),story:b('#story').toJSON(),place:clip('#byMeta'),weather:clip('#weatherDisplay'),name:clip('#byName')};
    });
    await page.waitForFunction(()=>window.__dateViewportProbe?.length>=30);const probe=await page.evaluate(()=>window.__dateViewportProbe);assert.ok(probe.some(x=>x.entry)||await page.evaluate(()=>window.__dateEntryAnimations.length>0),'actual entry motion observed');assert.ok(probe.every(x=>x.inner<=width+1&&x.scroll<=width+1&&x.visual<=width+1),JSON.stringify(probe));
    const check=(b,long)=>{
      assert.ok(b.overflow<=width&&b.meta.width<=b.row.width*.48+1&&b.meta.right<=b.row.right+1&&b.role.right<=b.meta.left-8,JSON.stringify(b));
      assert.ok(b.story.top>=b.header.bottom-1,JSON.stringify(b));
      if(long) for(const item of [b.place,b.weather,b.name]) assert.ok(item.scroll>item.client&&item.ellipsis==='ellipsis'&&item.wrap==='nowrap',JSON.stringify(b));
    };
    assert.equal(await page.locator('#byName').textContent(),longName);
    check(await measure(),true);
    await page.locator('#sceneMeta').tap();
    assert.match(await page.locator('#sceneMeta').getAttribute('aria-label'),new RegExp(custom.placeZh));
    assert.match(await page.locator('#sceneMeta').getAttribute('aria-label'),new RegExp(custom.weatherZh));
    check(await measure(),true);
    await page.reload();
    await page.waitForFunction(()=>document.querySelector('#sceneMeta')?.getAttribute('aria-label')?.includes('持续降温'));
    check(await measure(),true);
    await page.evaluate(()=>localStorage.removeItem('date_v5_scene_opts'));
    await page.reload();
    await page.waitForFunction(()=>document.querySelector('#byMeta')?.textContent==='SAPPORO / CAFE');
    const normal=await measure();
    check(normal,false);
    assert.ok(normal.place.client>=normal.place.scroll&&normal.weather.client>=normal.weather.scroll,JSON.stringify(normal));
    await ctx.close();
  }
  console.log('PASS',process.env.ENGINE||'chromium','360 + 390 CSS px: bilingual scene labels and real long role name stay inside unchanged header; normal text uncut, visible full value via accessible name');
} finally {await browser.close();await server.close();}
