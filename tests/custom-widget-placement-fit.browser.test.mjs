import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

for (const [name,engine] of Object.entries({chromium,webkit})) test('authored and imported desktop widgets keep their intended shape and grid footprint: '+name, {timeout:180000}, async()=>{
  const srv=await startPwaBuiltServer({root:process.env.DIST||'dist'}); let browser;
  try {
    const executablePath=name==='chromium'?process.env.CHROMIUM_PATH:process.env.WEBKIT_PATH;
    browser=await engine.launch({executablePath});
    const ctx=await browser.newContext({...devices[name==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width:411,height:844},reducedMotion:'reduce',serviceWorkers:'block'});
    const id='MAO-AAAAAAAAAAAA',p=await ctx.newPage();p.setDefaultTimeout(10000);
    await ctx.route('**/*',async r=>{
      const u=new URL(r.request().url()); if(u.origin!==srv.origin)return r.abort();
      if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id,role:'user',status:'active'}}});
      if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});
      if(!u.pathname.endsWith('.html'))return r.continue();
      const res=await r.fetch();return r.fulfill({response:res,body:(await res.text()).replace(/<head\b[^>]*>/i,h=>h+'<meta name="mao-account-id" content="'+id+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>')});
    });
    const home=async()=>{await p.goto(srv.origin+'/index.html');await p.waitForFunction(()=>localStorage.getItem('ds_layout_v14')&&window.MAOMAOOpenIconCustomize);};
    await home();
    // First open the genuine desktop, then build three entirely new works in the studio.
    const initial=await p.evaluate(()=>JSON.parse(localStorage.getItem('ds_layout_v14')));
    await p.goto(srv.origin+'/theme-studio/workbench.html?area=desktop');
    await p.locator('[data-workbench-panel="widgets"]').tap();
    await p.waitForURL('**/widget-studio.html?**');
    const draft=async()=>{const form=p.locator('.cw-section:not(#cwStyleSection)').first();if(!await form.evaluate(e=>e.open))await form.locator('summary').tap();};
    const style=(v)=>JSON.stringify({format:'mao-widget-style-v1',style:v});
    const works=[];
    for(let i=0;i<3;i++){
      if(i)await p.locator('#cwNew').tap();await draft();
      const title=['雾色小方片','两句手记','大照片'][i], body=i===1?'晚安。':'今天一起出门，风很轻。'.repeat(14);
      await p.locator('#cwName').fill(title);await p.locator('#cwTitle').fill(title);await p.locator('#cwBody').fill(body);
      const section=p.locator('#cwStyleSection');
      if(await section.getAttribute('open')===null)await section.locator('summary').tap();
      const v={cols:i?4:2,rows:i===2?4:2,template:i===1?'memo':'split',backgroundOpacity:i===1?100:0,borderWidth:0,textSize:i===0?18:14,padding:8};
      if(i===0){
        await p.locator('#cwStyleCode').fill(style({cols:3,rows:2}));await p.waitForFunction(()=>document.getElementById('cwStyleState').textContent.includes('允许范围'));
        await p.locator('#cwStyleCode').fill(style({unknownStyle:'bad'}));await p.waitForFunction(()=>document.getElementById('cwStyleState').textContent.includes('未知'));
      }
      if(i===2)await p.locator('#cwStyleFile').setInputFiles({name:'art.json',mimeType:'application/json',buffer:Buffer.from(style(v))});
      else await p.locator('#cwStyleCode').fill(style(v));
      await p.waitForFunction(()=>document.getElementById('cwStyleState').textContent.includes('预览已更新'));
      const preview=await p.locator('#cwPreview .mao-custom-specimen').boundingBox();
      assert.ok(Math.abs(preview.width/(v.cols/v.rows)-preview.height)<2,'studio preview uses selected proportions');
      if(i!==1){
        const photo=p.locator('.cw-section:not(#cwStyleSection)').nth(1);
        if(await photo.getAttribute('open')===null)await photo.locator('summary').tap();
        const png=await p.evaluate(()=>{const c=document.createElement('canvas');c.width=96;c.height=64;const b=c.getContext('2d');b.fillStyle='#d0a39e';b.fillRect(20,10,65,34);return c.toDataURL().split(',')[1];});
        const chooser=p.waitForEvent('filechooser');await p.locator('#cwUpload').tap();await (await chooser).setFiles({name:'paper.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
        await p.waitForFunction(()=>document.getElementById('cwImageState').textContent.includes('已选择'));
      }
      await p.locator('#cwSave').tap();await p.waitForFunction(n=>window.MAOCustomWidgets?.read()?.widgets.length===n,i+1);
      const w=await p.evaluate(n=>MAOCustomWidgets.read().widgets[n],i);assert.equal(w.body,body);works.push(w);
    }
    // Restoring a synthetic mostly empty page is only fixture arrangement. All
    // three installs below are actual user actions using the catalog's packer.
    await p.evaluate(()=>{const l=JSON.parse(localStorage.getItem('ds_layout_v14')),ids=l.pages.flat();l.pages=[[],['app_takeout','app_growth','app_cafe','app_companion'],['photowall']];const on=new Set(l.pages.flat());l.removed=[...new Set([...(l.removed||[]),...ids])].filter(id=>!on.has(id));localStorage.setItem('ds_layout_v14',JSON.stringify(l));});
    await p.locator('#cwPlace').tap();await p.waitForURL('**/desktop/widgets.html?**');
    for(const w of [works[2],works[1],works[0]]){
      await p.locator('[data-widget="'+w.id+'"] .w-btn').tap();
      await p.waitForFunction(id=>JSON.parse(localStorage.getItem('ds_layout_v14')).pages.flat().includes(id),w.id);
    }
    await home();
    const saved=await p.evaluate(()=>JSON.parse(localStorage.getItem('ds_layout_v14')));
    assert.deepEqual(saved.pages[0],[works[2].id,works[1].id]);assert.deepEqual(saved.pages[1],['app_takeout','app_growth','app_cafe','app_companion',works[0].id]);assert.deepEqual(saved.dock,initial.dock);
    await p.locator('[data-drag="'+works[2].id+'"] [data-cw-image-loaded]').waitFor();
    const samples=[];
    for(const width of [360,411,768]){
      await p.setViewportSize({width,height:width>=600?980:844});
      for(const size of ['small','medium','large']){
        await p.evaluate(size=>{const h=document.documentElement;h.dataset.theme='liquid-glass';h.dataset.iconSize=size;h.setAttribute('data-mao-icon-size-custom','');},size);
        const rows=await p.evaluate(ids=>ids.map(id=>{
          const el=document.querySelector('.desktop-grid > [data-drag="'+id+'"]'),spec=el.querySelector('.mao-custom-specimen');
          const r=el.getBoundingClientRect(),s=spec.getBoundingClientRect(),style=getComputedStyle(el),children=[...el.parentElement.children].filter(e=>e!==el&&e.matches('[data-drag]'));
          const intersections=children.filter(e=>{const b=e.getBoundingClientRect();return Math.min(b.right,r.right)-Math.max(b.left,r.left)>1&&Math.min(b.bottom,r.bottom)-Math.max(b.top,r.top)>1;}).length;
          return {id,w:r.width,h:r.height,delta:Math.max(Math.abs(s.width-r.width),Math.abs(s.height-r.height)),cols:style.gridColumnStart,rows:style.gridRowStart,intersections,fill:getComputedStyle(spec).backgroundColor,text:spec.textContent};
        }),works.map(e=>e.id));
        samples.push(...rows.map((r,i)=>({...r,i,width,size})));
      }
    }
    // Compare the actual work's shape rather than merely checking its CSS span.
    const example=samples.filter(s=>s.width===768&&s.size==='small').map(({w,h,i})=>({i,w,h}));console.log(name,'tablet',JSON.stringify(example));
    for(const r of samples){const w=works[r.i];assert.equal(r.intersections,0);assert.ok(r.delta<=1);assert.ok(Math.abs(r.w/(w.cols/w.rows)-r.h)<=2,JSON.stringify({i:r.i,width:r.width,size:r.size,w:r.w,h:r.h}));assert.equal(r.cols,'span '+w.cols);assert.equal(r.rows,'span '+w.rows);assert.equal(r.text.includes(w.title),true);if(w.backgroundOpacity===0)assert.equal(r.fill,'rgba(0, 0, 0, 0)');}
    await home();assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.getItem('ds_layout_v14'))),saved);
    assert.deepEqual(await p.evaluate(()=>MAOCustomWidgets.read().widgets.map(w=>[w.id,w.image,w.body])),works.map(w=>[w.id,w.image,w.body]));
    // Hold the imported medium widget off-centre. Moving it across a page must
    // retain the same painted/placeholder dimensions and never overwrite neighbours.
    const d=await ctx.newPage();await d.setViewportSize({width:411,height:844});await d.goto(srv.origin+'/index.html');await d.bringToFront();
    const medium=d.locator('#gridPage0 > [data-drag="'+works[1].id+'"]');
    await medium.waitFor();await medium.evaluate(el=>el.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'}));
    const box=await medium.boundingBox(), x=box.x+box.width*.3,y=box.y+box.height*.4;
    await d.waitForFunction(({x,y,id})=>document.elementFromPoint(x,y)?.closest('[data-drag]')?.dataset.drag===id,{x,y,id:works[1].id},{polling:50,timeout:4500});
    const session=name==='webkit'?d._connection.toImpl(d).delegate._pageProxySession:null;
    const touch=(type,x,y)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:[{x,y,id:1,radiusX:1,radiusY:1,rotationAngle:0,force:1}],modifiers:0});
    if(session)await touch('touchStart',x,y);else{await d.mouse.move(x,y);await d.mouse.down();}
    await d.waitForFunction(()=>document.querySelector('.drag-placeholder[data-flow-widget]'),null,{polling:50,timeout:5000});
    const slot=d.locator('.desktop-grid > .drag-placeholder'),ghost=await d.locator('.drag-avatar.mao-custom-widget').boundingBox(),before=await slot.boundingBox();
    assert.ok(Math.abs(ghost.x-box.x)<2&&Math.abs(ghost.y-box.y)<2&&Math.abs(before.width-box.width)<2&&Math.abs(before.height-box.height)<2);
    if(session)await touch('touchMove',406,y);else await d.mouse.move(406,y,{steps:8});
    await d.waitForFunction(()=>document.querySelector('#gridPage1 > .drag-placeholder'),null,{polling:50,timeout:5000});
    const moved=await slot.boundingBox();assert.ok(Math.abs(moved.width-box.width)<2&&Math.abs(moved.height-box.height)<2);
    if(session)await touch('touchEnd',406,y);else await d.mouse.up();
    await d.waitForFunction(id=>JSON.parse(localStorage.getItem('ds_layout_v14')).pages[1].includes(id),works[1].id,{polling:50,timeout:5000});
    await d.reload();assert.equal(await d.locator('#gridPage1 > [data-drag="'+works[1].id+'"]').count(),1);
    const after=await d.evaluate(()=>JSON.parse(localStorage.getItem('ds_layout_v14')));
    assert.deepEqual(after.dock,saved.dock);assert.deepEqual(after.pages.map(a=>a.filter(k=>k!==works[1].id)),saved.pages.map(a=>a.filter(k=>k!==works[1].id)));
    assert.equal(after.pages.flat().filter(k=>k===works[1].id).length,1);await d.close();await p.bringToFront();
    await p.goto(srv.origin+'/theme-studio/widget-studio.html?id='+works[0].id);assert.ok(await p.locator('#cwCols').isDisabled());
    console.log(name,'three works made and installed; fills/photo/long words retained; safe style text/file imports, full-page spill into next page, saved order, 27 footprints checked');
  }finally{await browser?.close();await srv.close();}
});
