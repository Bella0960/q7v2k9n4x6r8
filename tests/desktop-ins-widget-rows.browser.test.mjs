import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

for (const [name,engine] of Object.entries({chromium,webkit})) test('desktop widget text owns its grid space at every icon size: '+name, {timeout:180000}, async()=>{
  const srv=await startPwaBuiltServer({root:process.env.DIST||'dist'}); let browser;
  try {
    const executablePath=name==='chromium'?process.env.CHROMIUM_PATH:process.env.WEBKIT_PATH;
    browser=await engine.launch({executablePath});
    const ctx=await browser.newContext({...devices[name==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width:411,height:844},reducedMotion:'reduce',serviceWorkers:'block'});
    const id='MAO-AAAAAAAAAAAA',p=await ctx.newPage();p.setDefaultTimeout(10000);
    // Keep the inner failure visible: every home step is labelled, and a
    // failure reports which step, the page state at that moment, and the
    // original error as cause. No step is retried and no budget grows.
    const routeErrors=[];
    p.on('pageerror',e=>routeErrors.push('pageerror:'+e.message));
    await ctx.route('**/*',async r=>{
      try {
        const u=new URL(r.request().url()); if(u.origin!==srv.origin)return r.abort();
        if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id,role:'user',status:'active'}}});
        if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});
        if(!u.pathname.endsWith('.html'))return r.continue();
        const res=await r.fetch();return r.fulfill({response:res,body:(await res.text()).replace(/<head\b[^>]*>/i,h=>h+'<meta name="mao-account-id" content="'+id+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>')});
      } catch(error) {
        routeErrors.push('route:'+r.request().url()+' '+(error?.message||error));
        throw error;
      }
    });
    let visit=0;
    const home=async(label)=>{
      visit++;
      const step=async(stepName,fn)=>{
        try { return await fn(); } catch(error) {
          let state='unavailable';
          try {
            state=JSON.stringify(await p.evaluate(()=>({url:location.href,ready:document.readyState,
              layout:!!localStorage.getItem('ds_layout_v14'),
              customize:typeof window.MAOMAOOpenIconCustomize,
              fonts:document.fonts?.status})));
          } catch(e) { state='evaluate-failed:'+(e?.message||e); }
          throw new Error('desktop-home '+label+' visit='+visit+' step='+stepName+
            ' state='+state+' routeErrors='+JSON.stringify(routeErrors.slice(-5))+
            ' inner='+(error?.name||'Error')+': '+(error?.message||error),{cause:error});
        }
      };
      // The gate is desktop readiness, not the load event: load also waits
      // for subresources the widget geometry never reads, and under parallel
      // load that alone timed out (30s) while the desktop was already up.
      // Readiness keeps the original combined 10s budget, split by step so
      // a failure names exactly what never arrived.
      await step('goto',()=>p.goto(srv.origin+'/index.html',{waitUntil:'domcontentloaded'}));
      const deadline=Date.now()+10000,left=()=>Math.max(1,deadline-Date.now());
      await step('wait-layout',()=>p.waitForFunction(()=>!!localStorage.getItem('ds_layout_v14'),null,{timeout:left()}));
      await step('wait-customize',()=>p.waitForFunction(()=>typeof window.MAOMAOOpenIconCustomize==='function',null,{timeout:left()}));
      await step('wait-fonts',()=>p.waitForFunction(()=>!document.fonts||document.fonts.status==='loaded',null,{timeout:left()}));
    };
    await home('initial');
    // Reproduce the reported second page with real restored widgets and apps,
    // not an artificial CSS playground. First page and dock stay exactly as saved.
    const saved=await p.evaluate(()=>{
      const v=JSON.parse(localStorage.getItem('ds_layout_v14'));
      const row=['app_takeout','app_growth','app_cafe','app_companion'];
      let page=v.pages[1].filter(x=>!row.includes(x)&&x!=='ins');
      v.pages[1]=[...page.slice(0,8),'ins',...row,...page.slice(8)];
      v.removed=v.removed.filter(x=>x!=='ins');
      localStorage.setItem('ds_layout_v14',JSON.stringify(v)); return v;
    });
    await home('restored');
    const measure=()=>p.evaluate(()=>{
      const w=document.querySelector('#gridPage1 > .ds-ins'),g=w.parentElement,n=w.nextElementSibling.querySelector('.app-icon');
      const B=e=>e.getBoundingClientRect(),values=Array.from(w.querySelectorAll('[data-editable],.ins-avatar')).map(e=>B(e).bottom);
      const wb=B(w),nb=B(n),page=g.parentElement,st=getComputedStyle(w);
      return {gap:+(nb.top-Math.max(...values)).toFixed(2),available:wb.height,required:Math.ceil(Math.max(...values)-wb.top+parseFloat(st.paddingBottom)),scroll:w.scrollHeight,height:w.clientHeight,over:g.scrollWidth>g.clientWidth+1,reach:page.scrollHeight>=g.offsetHeight,shown:values.length===8&&values.every(isFinite),row:getComputedStyle(g).gridAutoRows};
    });
    let checks=0;
    const check=async(label)=>{const m=await measure();assert.ok(m.shown&&!m.over&&m.reach&&m.gap>=0&&m.scroll<=m.height+1,label+' '+JSON.stringify(m));checks++;return m;};
    await p.evaluate(()=>window.MAOMAOOpenIconCustomize());
    const panel=p.locator('#liquidGlassControls.open');await panel.waitFor();
    for(const finish of ['clear','default']){
      await panel.locator('.lg-style-grid [data-lg-style="'+finish+'"]').tap();
      for(const width of [411,360,390,430,600,768]){
        await p.setViewportSize({width,height:width>=600?960:844});
        for(const size of ['small','medium','large']){
          await panel.locator('[data-lg-size="'+size+'"]').tap();
          await p.waitForFunction(s=>document.documentElement.dataset.iconSize===s,size);
          const m=await check(finish+' '+width+' '+size);
          if(width===411&&finish==='clear') console.log(name,width,size,m);
        }
      }
    }
    await home('reload-check');await check('reload');
    const layout=await p.evaluate(()=>JSON.parse(localStorage.getItem('ds_layout_v14')));
    assert.deepEqual(layout.pages,saved.pages);assert.deepEqual(layout.dock,saved.dock);
    // A user may edit the messages or use a different font. The widget must
    // reflow without truncating text, moving apps between saved pages or repainting via JS.
    await p.setViewportSize({width:360,height:740});
    await p.locator('#insMsg1').evaluate(e=>{e.textContent='今天的晚霞很好看，我们下次也一起去看吧。'.repeat(3);e.style.fontSize='18px';});
    await check('wrapped custom message');
    // Real long press, edge paging and drop: the live source and its placeholder
    // must have the same occupied height, including on a new destination page.
    await p.evaluate(()=>{
      const l=JSON.parse(localStorage.getItem('ds_layout_v14'));
      const old=l.pages[0];l.pages[0]=l.pages[1];l.pages[1]=old;
      localStorage.setItem('ds_layout_v14',JSON.stringify(l));
    });
    const d=await ctx.newPage();await d.setViewportSize({width:390,height:844});
    await d.goto(srv.origin+'/index.html',{waitUntil:'domcontentloaded'});await d.bringToFront();
    const card=d.locator('#gridPage0 > .ds-ins');
    await card.waitFor();await card.evaluate(el=>el.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'}));
    const box=await card.boundingBox();
    const x=box.x+box.width*.33,y=box.y+box.height*.38;
    await d.waitForFunction(({x,y})=>!!document.elementFromPoint(x,y)?.closest('#gridPage0 > .ds-ins'),{x,y},{polling:50,timeout:4000});
    const session=name==='webkit'?d._connection.toImpl(d).delegate._pageProxySession:null;
    const touch=(type,x,y)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:[{x,y,id:1,radiusX:1,radiusY:1,rotationAngle:0,force:1}],modifiers:0});
    if(session) await touch('touchStart',x,y);
    else {await d.mouse.move(x,y);await d.mouse.down();}
    await d.waitForFunction(()=>document.querySelector('#gridPage0 .drag-placeholder[data-flow-widget]'),null,{polling:50,timeout:4000});
    const ghost=await d.locator('.drag-avatar.ds-widget').boundingBox();
    assert.ok(Math.abs(ghost.x-box.x)<2&&Math.abs(ghost.y-box.y)<2,'widget does not jump to center under an off-centre finger');
    const gap=d.locator('.desktop-grid > .drag-placeholder');
    assert.ok(Math.abs((await gap.boundingBox()).height-box.height)<2,'drag slot preserves intrinsic height');
    if(session)await touch('touchMove',385,y);else await d.mouse.move(385,y,{steps:8});
    await d.waitForFunction(()=>document.querySelector('#gridPage1 > .drag-placeholder[data-flow-widget]'),null,{polling:50,timeout:5000});
    assert.ok(Math.abs((await gap.boundingBox()).height-box.height)<2,'destination page reserves actual height');
    if(session)await touch('touchEnd',385,y);else await d.mouse.up();
    await d.waitForFunction(()=>JSON.parse(localStorage.getItem('ds_layout_v14')).pages[1].includes('ins'),null,{polling:50,timeout:5000});
    await d.reload();
    assert.equal(await d.locator('#gridPage1 > .ds-ins').count(),1);
    assert.equal(await d.locator('.desktop-grid > .ds-ins').count(),1);
    assert.deepEqual(await d.evaluate(()=>JSON.parse(localStorage.getItem('ds_layout_v14')).dock),saved.dock);
    console.log(name,checks,'geometry checks plus stored page/dock identity, held drag, edge paging, drop and reload');
  }finally{await browser?.close();await srv.close();}
});
