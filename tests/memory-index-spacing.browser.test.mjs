import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

for (const [key,engine] of Object.entries({chromium,webkit})) test('archive INDEX stays below visible role labels: '+key,{timeout:120000},async()=>{
 const srv=await startPwaBuiltServer({root:process.env.DIST||'dist'});let browser;
 try {
  browser=await engine.launch({executablePath:key==='chromium'?process.env.CHROMIUM_PATH:process.env.WEBKIT_PATH});
  const ctx=await browser.newContext({...devices[key==='webkit'?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
  const account={id:'MAO-AAAAAAAAAAAA',role:'user',status:'active'};
  await ctx.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==srv.origin)return r.abort();
   if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account}});
   if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});
   if(!u.pathname.endsWith('.html'))return r.continue();
   const res=await r.fetch();return r.fulfill({response:res,body:(await res.text()).replace(/<head\b[^>]*>/i,h=>h+'<meta name="mao-account-id" content="MAO-AAAAAAAAAAAA"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>')});
  });
  const pg=await ctx.newPage();pg.setDefaultTimeout(8000);
  await pg.goto(srv.origin+'/index.html');await pg.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready);
  const roles=['傅见山','陆昭辰','夏景辞','苏北川','另一位有很长名字的测试角色'].map((name,i)=>({id:'fixture'+i,name}));
  await pg.evaluate(rs=>{localStorage.setItem('ai_custom_characters',JSON.stringify(rs));localStorage.setItem('phone_current_contact',rs[2].id)},roles);
  await pg.locator('[data-drag=app_memory]').tap();await pg.waitForURL('**/memory-space/memory-original-plus-v5.html');
  const names=pg.locator('.strip-item[data-role]');await names.last().waitFor();
  const trigger=pg.locator('.mao-index-trigger');
  const measure=()=>pg.evaluate(()=>{const t=document.querySelector('.mao-index-trigger'),range=document.createRange();range.selectNodeContents(t);
   const ink=range.getBoundingClientRect(),line=document.querySelector('.avatar-divider').getBoundingClientRect();
   const labels=[...document.querySelectorAll('.strip-item[data-role] .strip-name')].map(x=>x.getBoundingClientRect());
   return {gap:ink.top-Math.max(...labels.map(x=>x.bottom)),toRule:line.top-ink.bottom,
    inkY:ink.top,lineY:line.top,firstAvatarY:document.querySelector('.strip-avatar').getBoundingClientRect().top};
  });
  for(const width of [360,390,411,430,600,768]){
   await pg.setViewportSize({width,height:width<600?818:960});
   for(const custom of [false,true]){
    const customFont=custom?await pg.addStyleTag({content:'.strip-name{font-family:serif;font-size:12px}'}):null;
    await names.nth(2).tap();await pg.waitForFunction(()=>document.querySelector('.strip-item.active')?.dataset.role==='fixture2');
    await pg.waitForTimeout(440);
    const m=await measure();
    // Compare against the unmodified vertical layout without changing the role scroller.
    const old=await pg.addStyleTag({content:'#phoneTheme .avatar-strip > .mao-index-trigger{bottom:8px;padding-block:12px}'});
    const was=await measure();await old.evaluate(x=>x.remove());
    assert.ok(Math.abs(m.lineY-was.lineY)<1 && Math.abs(m.firstAvatarY-was.firstAvatarY)<1,'unexpected shell reflow');
    assert.ok(Math.abs((m.inkY-was.inkY)-16)<1,'only INDEX moves by 16 CSS px');
    console.log(key,width,custom,m.gap.toFixed(1),m.toRule.toFixed(1));
    assert.ok(m.gap>=2,'INDEX/name clearance '+m.gap);assert.ok(m.toRule>=0,'INDEX crosses divider');
    await trigger.tap();assert.equal(await trigger.getAttribute('aria-expanded'),'true');
    await trigger.tap();assert.equal(await trigger.getAttribute('aria-expanded'),'false');
    await names.last().tap();assert.equal(await names.last().evaluate(x=>x.classList.contains('active')),true);
    assert.equal(await pg.evaluate(()=>JSON.parse(localStorage.getItem('ai_custom_characters')).length),roles.length);
    if(customFont)await customFont.evaluate(x=>x.remove());
   }
  }
 }finally{await browser?.close();await srv.close();}
});
