import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
for(const [name,engine] of Object.entries({chromium,webkit}))test('Dock shares an explicit home icon finish and size but not personal artwork: '+name,{timeout:210000},async()=>{
 const srv=await startPwaBuiltServer({root:process.env.DIST||'dist'});let browser;
 try{
  const exe=name==='webkit'?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH;browser=await engine.launch(exe?{executablePath:exe}:{});
  const ctx=await browser.newContext({...devices[name==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},colorScheme:'light',reducedMotion:'reduce',serviceWorkers:'block'}),p=await ctx.newPage();p.setDefaultTimeout(30000);
  let account='MAO-AAAAAAAAAAAA';
  await ctx.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==srv.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();const res=await r.fetch(),tags='<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>';return r.fulfill({response:res,body:(await res.text()).replace(/<head\b[^>]*>/i,h=>h+tags)});});
  const home=async()=>{await p.goto(srv.origin+'/index.html');await p.waitForFunction(a=>window.__MAO_ACCOUNT_SCOPE__?.accountId===a&&window.__MAO_ACCOUNT_SCOPE__.ready&&document.querySelector('.dock-bar .app-icon')&&window.MAOMAOOpenIconCustomize,account);};
  const m=()=>p.evaluate(()=>{const read=e=>{const c=getComputedStyle(e),r=e.getBoundingClientRect(),v=e.querySelector('svg');return {w:r.width,h:r.height,rad:c.borderRadius,bg:c.backgroundColor,img:c.backgroundImage,blur:c.backdropFilter||c.webkitBackdropFilter||'none',glyph:v&&getComputedStyle(v).width}};const box=e=>{const r=e.getBoundingClientRect();return [r.x,r.right,r.top,r.bottom]};return {grid:read(document.querySelector('.desktop-grid .app-icon:not([data-mao-icon-shape])')),dock:[...document.querySelectorAll('.dock-bar .app-icon')].map(read),bounds:box(document.querySelector('#dockBar')),buttons:[...document.querySelectorAll('#dockBar > [data-drag]')].map(box),sw:document.documentElement.scrollWidth,vw:innerWidth};});
  const equal=async(checkBg=true,shape=false)=>{await p.waitForFunction(()=>!document.body.classList.contains('home-dragging'));let v=await m();v.dock.forEach((d,i)=>{const g=v.grid;assert.equal(d.w,g.w,'tile width '+i);assert.equal(d.h,g.h);if(!shape||i!==0){assert.equal(d.rad,g.rad,'radius');assert.equal(d.glyph,g.glyph,'glyph');if(checkBg){assert.equal(d.bg,g.bg);assert.equal(d.img,g.img);assert.equal(d.blur,g.blur);}}});assert.equal(v.sw,v.vw);for(const [i,b] of v.buttons.entries()){assert.ok(b[0]>=v.bounds[0]-.6&&b[1]<=v.bounds[1]+.6&&b[2]>=v.bounds[2]-.6&&b[3]<=v.bounds[3]+.6,'hit box stays in Dock '+JSON.stringify(v));if(i)assert.ok(b[0]>=v.buttons[i-1][1]-.6,'no overlapping tap targets');}return v;};
  // Deterministic settle: poll metrics until two consecutive snapshots are
  // identical and the expected end state holds, instead of fixed sleeps
  // that expire mid-transition under gate49 concurrency load.
  const settled=async(predicate=()=>true)=>{let prev=null;for(let i=0;i<120;i++){const v=await m(),key=JSON.stringify(v);if(key===prev&&predicate(v))return v;prev=key;await p.waitForTimeout(50);}throw Error('dock metrics did not settle');};
  const keys=['app_worldbook','app_chat','app_luckroom','app_shop'];
  await home();assert.deepEqual([(await m()).grid.w,(await m()).dock[0].w],[54,54]);
  await p.goto(srv.origin+'/settings/appearance.html');assert.equal(await p.evaluate(()=>localStorage.getItem('home_icon_style')),null);await p.locator('#rowGlass').tap();assert.equal(await p.evaluate(()=>localStorage.getItem('home_icon_style')),'glass');
  await home();await equal();
  await p.evaluate(keys=>{const l=JSON.parse(localStorage.ds_layout_v14);l.pages=l.pages.map(arr=>arr.filter(k=>!keys.includes(k)));l.dock=keys;localStorage.ds_layout_v14=JSON.stringify(l);localStorage.home_desktop_opacity='62';localStorage.maomao_color_mode='light';},keys);await home();assert.equal((await m()).dock.length,4);
  // Enter via the existing desktop long-press menu, then tap the real style controls.
  const edit=async()=>{if(!await p.locator('#editGlassBtn').isVisible()){const pt=await p.evaluate(()=>{for(let y=56;y<innerHeight-68;y+=9)for(const x of [4,innerWidth-5]){const e=document.elementFromPoint(x,y);if(e?.closest('#homeScreen')&&!e.closest('[data-drag],.dot,#dockBar,.edit-mode-indicator'))return {x,y};}});assert.ok(pt);await p.mouse.move(pt.x,pt.y);await p.mouse.down();await p.waitForFunction(()=>document.body.classList.contains('home-editing'));await p.mouse.up();await p.locator('#homeActionCustomize').tap();}else await p.locator('#editGlassBtn').tap();await p.locator('#liquidGlassControls.open').waitFor();};
  await edit();const panel=p.locator('#liquidGlassControls'),style=s=>panel.locator('.lg-style-grid [data-lg-style="'+s+'"]').tap();
  await style('clear');await style('default');await panel.locator('[data-lg-appearance="auto"]').tap();await panel.locator('[data-lg-size="large"]').tap();
  await settled(v=>v.grid.w===64&&v.grid.bg==='rgba(255, 255, 255, 0.62)'&&v.dock[0].img==='none');const light=await equal();assert.equal(light.grid.w,64);assert.equal(light.grid.bg,'rgba(255, 255, 255, 0.62)');assert.equal(light.dock[0].img,'none');
  for(const s of ['dark','tinted','clear','default']){await style(s);await settled();await equal();}
  for(const [size,w] of [['small',44],['medium',54],['large',64]]){await panel.locator('[data-lg-size="'+size+'"]').tap();assert.equal((await equal()).grid.w,w);}
  await home();
 const tap=async loc=>{
   if(name!=='webkit')return loc.tap();
   let b;
   for(let i=0;i<80;i++){
    b=await loc.boundingBox();
    if(b&&b.width>0&&b.height>0&&await loc.evaluate((e,b)=>e.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))&&!e.disabled&&!e.closest('[inert]'),b)){await p.waitForTimeout(60);const second=await loc.boundingBox();if(second&&Math.abs(b.x-second.x)<.5&&Math.abs(b.y-second.y)<.5&&Math.abs(b.width-second.width)<.5&&Math.abs(b.height-second.height)<.5){await p.touchscreen.tap(b.x+b.width/2,b.y+b.height/2);return;}}
    await p.waitForTimeout(75);
   }
   assert.fail('actual visible stable touch target absent: '+loc);
 };

  const hrefs=await p.locator('#dockBar > [data-drag]').evaluateAll(els=>els.map(e=>e.dataset.href));
  for(const [i,id] of keys.entries()){
   try{await Promise.all([p.waitForURL(u=>u.pathname!=='/index.html',{waitUntil:'commit',timeout:15000}),tap(p.locator('#dockBar [data-drag="'+id+'"]'))]);}
   catch(e){throw Error('Dock tap '+id+' stayed at '+p.url()+' : '+e.message);}
   assert.ok(new URL(p.url()).pathname.startsWith('/'+hrefs[i].split('/')[0]+'/'));await home();
  }
  const art=await p.evaluate(async id=>{const c=document.createElement('canvas');c.width=c.height=16;const x=c.getContext('2d');x.fillStyle='red';x.fillRect(0,0,16,16);const dataUrl=c.toDataURL();await MAOMAOWallpaperStore.saveDesktopIconBatch([{key:'home_icon_img_'+id,shape:'circle',dataUrl}]);return dataUrl;},keys[0]);
  await home();await p.waitForFunction(id=>document.querySelector('#dockBar [data-drag="'+id+'"] .app-icon')?.dataset.maoIconShape==='circle',keys[0],{polling:50});const after=await equal(true,true);assert.equal(after.dock[0].rad,'50%');assert.ok(after.dock[0].img.includes(art));
  account='MAO-BBBBBBBBBBBB';await home();assert.deepEqual([(await m()).grid.w,(await m()).dock[0].w],[54,54]);assert.equal(await p.locator('#dockBar .app-icon[data-mao-icon-shape]').count(),0);
  account='MAO-AAAAAAAAAAAA';await home();await p.waitForFunction(()=>document.querySelector('#dockBar .app-icon[data-mao-icon-shape="circle"]'),null,{polling:50});assert.ok((await equal(true,true)).dock[0].img.includes(art));
  for(const w of [360,375,390,430,600,768]){await p.setViewportSize({width:w,height:w>430?1024:844});await settled(v=>v.vw===w);assert.equal((await equal(true,true)).grid.w,64);}
  // Restoring a full five-shortcut dock at the narrowest width must not squeeze tap targets.
  await p.evaluate(()=>{const l=JSON.parse(localStorage.ds_layout_v14);l.pages=l.pages.map(arr=>arr.filter(k=>k!=='app_music'));l.dock.push('app_music');localStorage.ds_layout_v14=JSON.stringify(l);localStorage.maomao_color_mode='system';});
  await p.setViewportSize({width:360,height:800});await p.emulateMedia({colorScheme:'dark'});await home();await p.waitForFunction(()=>document.querySelector('#dockBar .app-icon[data-mao-icon-shape="circle"]'),null,{polling:50});
  await settled(v=>/linear-gradient/.test(v.grid.img));const five=await equal(true,true);assert.equal(five.buttons.length,5);assert.match(five.grid.img,/linear-gradient/);
  await p.emulateMedia({colorScheme:'light'});await settled(v=>v.grid.img==='none');const resolved=await equal(true,true);assert.equal(resolved.grid.img,'none');
  assert.ok(resolved.dock[0].img.includes(art));await ctx.close();
 }finally{await browser?.close();await srv.close();}
});

for(const [name,engine] of Object.entries({chromium,webkit}))test('four custom Dock targets survive trusted paging and touch reordering: '+name,{timeout:210000},async()=>{
 const srv=await startPwaBuiltServer({root:process.env.DIST||'dist'});let browser;
 try{
  const exe=name==='webkit'?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH;browser=await engine.launch(exe?{executablePath:exe}:{});
  const ctx=await browser.newContext({...devices[name==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},colorScheme:'light',reducedMotion:'reduce',serviceWorkers:'block'}),p=await ctx.newPage();p.setDefaultTimeout(30000);
  let account='MAO-AAAAAAAAAAAA';
  await ctx.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==srv.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();const res=await r.fetch(),tags='<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>';return r.fulfill({response:res,body:(await res.text()).replace(/<head\b[^>]*>/i,h=>h+tags)});});
  const home=async()=>{await p.goto(srv.origin+'/index.html');await p.waitForFunction(a=>window.__MAO_ACCOUNT_SCOPE__?.accountId===a&&window.__MAO_ACCOUNT_SCOPE__.ready&&document.querySelector('.dock-bar .app-icon')&&window.MAOMAOOpenIconCustomize,account);};
  const keys=['app_worldbook','app_chat','app_luckroom','app_shop'];await home();await p.evaluate(keys=>{const l=JSON.parse(localStorage.ds_layout_v14);l.pages=l.pages.map(a=>a.filter(k=>!keys.includes(k)));l.dock=keys;localStorage.ds_layout_v14=JSON.stringify(l);localStorage.maomao_theme='liquid-glass';localStorage.maomao_liquid_glass_settings=JSON.stringify({style:'default',iconSize:'large',appearance:'auto',iconSizeCustom:true});},keys);
  await home();await p.waitForFunction(()=>document.querySelector('.dock-bar .app-icon')?.getBoundingClientRect().width===64&&document.querySelector('#homeScreen').scrollWidth>innerWidth);
  const tap=async loc=>{const pos=await loc.boundingBox();assert.ok(pos);const x=pos.x+pos.width/2,y=pos.y+pos.height/2;assert.ok(await loc.evaluate((e,{x,y})=>e.contains(document.elementFromPoint(x,y)),{x,y}));await p.touchscreen.tap(x,y);};
  // Flip the actual home screen; the Dock remains anchored while the page changes.
  const touch=name==='webkit'?p._connection.toImpl(p).delegate._pageProxySession:await ctx.newCDPSession(p);
  const sendTouch=(type,x,y)=>touch.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'&&name==='chromium'?[]:[{x,y,id:1,radiusX:3,radiusY:3,force:1,rotationAngle:0}],modifiers:0});
  const gesture=async(sx,ex,y,held)=>{await sendTouch('touchStart',sx,y);if(held){/* WebKit may interleave compatibility mouse movement with a trusted touch hold. */await p.evaluate(({sx,y})=>document.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,clientX:sx-25,clientY:y})),{sx,y});await p.waitForFunction(()=>document.body.classList.contains('home-dragging'));}const n=10;for(let i=1;i<=n;i++){await sendTouch('touchMove',sx+(ex-sx)*i/n,y);await p.waitForTimeout(16);}await sendTouch('touchEnd',ex,y);};
  // Wait for the actual incoming screen (not the outgoing composited navigation frame).
  await p.waitForFunction(()=>{const r=document.documentElement,c=getComputedStyle(r),h=document.querySelector('#homeScreen'),dot=document.querySelector('.page-dots .dot.active');return !r.classList.contains('nf-enter')&&c.opacity==='1'&&c.transform==='none'&&dot&&Math.abs(h.scrollLeft-h.clientWidth*Number(dot.dataset.page))<2;});
  const from=await p.evaluate(()=>Number(document.querySelector('.page-dots .dot.active').dataset.page));const to=from===0?1:0;
  const pick=p.locator('.page-dots .dot[data-page="'+to+'"]');await tap(pick);
  const atPage=n=>p.waitForFunction(n=>{const h=document.querySelector('#homeScreen');return Math.abs(h.scrollLeft-h.clientWidth*n)<2&&document.querySelector('.page-dots .dot.active')?.dataset.page===String(n)},n,{polling:50});
  await atPage(to);await p.waitForFunction(()=>!document.body.classList.contains('home-paging'));
  await gesture(to>from?40:350,to>from?345:45,120,false);await atPage(from);
  const firstOrder=await p.locator('#dockBar > [data-drag]').evaluateAll(els=>els.map(e=>e.dataset.drag));assert.deepEqual(firstOrder,keys);
  // Reorder using the launcher's real long-press / drag event stream, without changing layout keys ourselves.
  const grab=await p.locator('#dockBar [data-drag="'+keys[3]+'"]').boundingBox(),drop=await p.locator('#dockBar [data-drag="'+keys[1]+'"]').boundingBox(),sx=grab.x+grab.width/2,dx=drop.x+drop.width*.2,y=grab.y+grab.height/2;
  await gesture(sx,dx,y,true);
  await p.waitForFunction(original=>{const x=JSON.parse(localStorage.ds_layout_v14);return x.dock.length===4&&x.dock.join(',')!==original;},firstOrder.join(','));
  await home();assert.deepEqual(await p.locator('#dockBar > [data-drag]').evaluateAll(els=>els.map(e=>e.dataset.drag).sort()),keys.slice().sort());
  await ctx.close();
 }finally{await browser?.close();await srv.close();}
});

for(const [name,engine] of Object.entries({chromium,webkit}))test('untouched default Dock follows the grid edge across phone and tablet widths: '+name,{timeout:60000},async()=>{
 const fixture=await startPwaBuiltServer({root:process.env.DIST||'dist'});let browser;
 try{
  const executablePath=name==='webkit'?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH;
  browser=await engine.launch(executablePath?{executablePath}:{});
  const ctx=await browser.newContext({...devices[name==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',colorScheme:'light',reducedMotion:'reduce'}),page=await ctx.newPage();
  await ctx.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin!==fixture.origin)return route.abort();if(url.pathname==='/api/accounts/me')return route.fulfill({json:{ok:true,account:{id:'MAO-AAAAAAAAAAAA',role:'user',status:'active'}}});return route.continue();});
  const home=()=>page.goto(fixture.origin+'/index.html');await home();
  // A saved five-shortcut layout is not an appearance customization.
  await page.evaluate(()=>{const keys=['app_worldbook','app_chat','app_luckroom','app_shop','app_music'],layout=JSON.parse(localStorage.ds_layout_v14);layout.pages=layout.pages.map(row=>row.filter(id=>!keys.includes(id)));layout.dock=keys;localStorage.ds_layout_v14=JSON.stringify(layout);});await home();
  for(const width of [360,375,390,430,600,768]){
   await page.setViewportSize({width,height:width>=600?1024:844});
   await page.waitForFunction(w=>innerWidth===w&&document.querySelectorAll('#dockBar > [data-drag]').length===5,width,{polling:50});
   const snap=await page.evaluate(()=>{
    const q=s=>document.querySelector(s),box=e=>{const r=e.getBoundingClientRect();return [r.left,r.top,r.right,r.bottom,r.width,r.height];};
    const tile=q('.desktop-grid .app-icon'),dock=q('#dockBar'),art=e=>[getComputedStyle(e).backgroundColor,getComputedStyle(e).backgroundImage];
    return {edge:box(tile)[4],gridArt:art(tile),plate:box(dock),tiles:[...dock.querySelectorAll(':scope > [data-drag]')].map(b=>({icon:box(b.querySelector('.app-icon')),hit:box(b),art:art(b.querySelector('.app-icon')),name:getComputedStyle(b.querySelector('.app-name')).display})),settings:localStorage.getItem('maomao_liquid_glass_settings')};
   });
   assert.equal(snap.settings,null);assert.equal(snap.edge,width>=768?64:54);assert.deepEqual(snap.gridArt,['rgb(201, 201, 201)','none']);
   for(const [i,t] of snap.tiles.entries()){
    assert.deepEqual(t.icon.slice(4),[snap.edge,snap.edge]);assert.deepEqual(t.hit.slice(4),t.icon.slice(4));assert.deepEqual(t.art,snap.gridArt);assert.equal(t.name,'none');
    assert.ok(t.hit[0]>=snap.plate[0]-.6&&t.hit[2]<=snap.plate[2]+.6&&t.hit[1]>=snap.plate[1]-.6&&t.hit[3]<=snap.plate[3]+.6,JSON.stringify({width,snap}));
    if(i)assert.ok(t.hit[0]>=snap.tiles[i-1].hit[2]-.6);
   }
  }
  await ctx.close();
 }finally{await browser?.close();await fixture.close();}
});
