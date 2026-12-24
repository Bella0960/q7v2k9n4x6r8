// Independent repeat of the old desktop test using trusted WPE protocol touch.
// The old public mouse test remains unchanged. This fixture uses the pinned
// Playwright in-process WPE port, which internally supports Input.dispatchTouchEvent.
// Exercise the real R3 single icon picker and the Desktop long-press editor.
import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
const apple=true;
const browser=apple?await webkit.launch():await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
const server=await startPwaBuiltServer({root:process.env.DIST||'dist'});
const context=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
const errors=[];
try{
  await context.route(/^https?:\/\//,route=>{
    const u=new URL(route.request().url());
    if(u.origin!==server.origin)return route.abort();
    if(u.pathname==='/api/accounts/me')return route.fulfill({json:{ok:true,account:{id:'MAO-ICONGRIDTEST01',role:'user',status:'active'}}});
    return route.continue();
  });
  const page=await context.newPage();
  async function styleTap(loc){
    await loc.evaluate(e=>e.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'}));
    for(let i=0;i<70;i++){const q=await loc.boundingBox();if(q&&q.width>0&&q.height>0&&await loc.evaluate((e,r)=>e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))&&!e.disabled,q)){await page.waitForTimeout(70);const v=await loc.boundingBox();if(v&&Math.abs(v.x-q.x)<.5&&Math.abs(v.y-q.y)<.5){await page.touchscreen.tap(q.x+q.width/2,q.y+q.height/2);return;}}await page.waitForTimeout(75);}
    assert.fail('Actual stable desktop style control not hittable');
  }

  page.setDefaultTimeout(12000);
  page.on('pageerror',e=>errors.push(e.message));
  const go=pathname=>page.goto(server.origin+pathname,{waitUntil:'domcontentloaded'});
  await go('/settings/settings.html?page=05&sub=icon-manager');
  await page.waitForFunction(()=>window.__V9_MOUNT__?.mounted.includes('05'));
  await page.locator('#iconsPage.active').waitFor();
  const art=await page.evaluate(()=>{
    const c=document.createElement('canvas');c.width=c.height=96;
    const x=c.getContext('2d');
    x.fillStyle='#e51320';x.fillRect(0,0,48,96);
    x.fillStyle='#2042e5';x.fillRect(48,0,48,96);
    return c.toDataURL().split(',')[1];
  });
  const picker=page.waitForEvent('filechooser');
  await page.locator('[data-icon-item="聊天"]').tap();
  await (await picker).setFiles({name:'qa-color-edges.png',mimeType:'image/png',buffer:Buffer.from(art,'base64')});
  await page.locator("#desktopIconGlass.open [data-icon-glass-save]").tap();
  await page.getByText('「聊天」桌面图标已替换',{exact:true}).waitFor();
  const saved=()=>page.evaluate(()=>MAOMAOWallpaperStore.getByKey('home_icon_img_app_chat'));
  const original=await saved();
  assert.ok(original?.startsWith('data:image/'));
  await go('/index.html');
  const icon=page.locator('[data-drag="app_chat"] .app-icon');
  await page.waitForFunction(()=>document.querySelector('[data-drag="app_chat"] .app-icon')?.style.backgroundImage.includes('data:image/'), null, {polling:50});
  const theme=()=>page.locator('html').getAttribute('data-theme');
  const style=()=>page.locator('html').getAttribute('data-icon-style');
  const setButton=key=>page.locator('#liquidGlassControls .lg-style-grid [data-lg-style="'+key+'"]');
  const glass=()=>icon.evaluate(el=>el.classList.contains('maomao-liquid-glass-icon'));
  const ordinary=async()=>{
    assert.equal(await style(),'default');
    assert.equal(await glass(),false);
    const m=await icon.evaluate(el=>({img:getComputedStyle(el).backgroundImage,bg:getComputedStyle(el).backdropFilter||getComputedStyle(el).webkitBackdropFilter}));
    assert.ok(m.img.includes(original));
    assert.equal(m.bg,'none');
  };
  async function openEditor() {
    if(await page.locator('#editGlassBtn').isVisible()) await page.locator('#editGlassBtn').tap();
    else {
      const point=await page.evaluate(()=>{
        for(let y=55;y<innerHeight-65;y+=8) for(const x of [4,innerWidth-5]){
          const el=document.elementFromPoint(x,y);
          if(el?.closest('#homeScreen')&&!el.closest('[data-drag],.dot,#dockBar,.edit-mode-indicator'))return{x,y};
        }
      });
      assert.ok(point);
      const session=page._connection.toImpl(page).delegate._pageProxySession;
      const t={x:point.x,y:point.y,id:1,radiusX:1,radiusY:1,rotationAngle:0,force:1};
      await page.evaluate(()=>{window.nativeHolds=[];for(const name of ['touchstart','touchend']) document.addEventListener(name,e=>nativeHolds.push([name,e.isTrusted,performance.now()]));});
      await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[t],modifiers:0});
      await page.waitForFunction(()=>document.body.classList.contains('home-editing'),null,{polling:50,timeout:3500});
      await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[t],modifiers:0});
      await page.waitForFunction(()=>window.nativeHolds.length>=2,null,{polling:50,timeout:2500});
      const held=await page.evaluate(()=>window.nativeHolds);
      console.log('nativeEvents',JSON.stringify(held));assert.ok(held.length===2&&held.every(e=>e[1])&&held[1][2]-held[0][2]>450);
      const hit=await page.waitForFunction(()=>{
        const el=document.querySelector('#homeActionCustomize'); if(!el)return;
        const r=el.getBoundingClientRect(); const x=Math.round(r.x+r.width/2),y=Math.round(r.y+r.height/2);
        if(document.elementFromPoint(x,y)?.closest('#homeActionCustomize')===el) return{x,y};
      },null,{polling:50,timeout:3500});
      const p=await hit.jsonValue(); await page.touchscreen.tap(p.x,p.y);
    }
    await page.locator('#liquidGlassControls.open').waitFor();
  }
  assert.equal(await theme(),'classic');
  await openEditor();
  assert.equal(await theme(),'classic','opening the editor must not opt-in to glass');
  assert.equal(await setButton('default').getAttribute('aria-pressed'),'true');
  assert.deepEqual(await page.locator('#liquidGlassControls .lg-style-grid button strong').allTextContents(),['普通','深色','透明','色调']);
  await styleTap(setButton('clear'));
  assert.equal(await theme(),'liquid-glass');
  assert.equal(await glass(),true);
  await styleTap(setButton('default'));
  await ordinary();
  assert.equal(await theme(),'liquid-glass','normal icons do not reset the selected overall theme');
  for(const [key,expected] of [['small',40],['large',56],['medium',50]]){
    await styleTap(page.locator('#liquidGlassControls [data-lg-size="'+key+'"]'));
    assert.equal(Math.round((await icon.boundingBox()).width),expected);
    await ordinary();
  }
  await page.keyboard.press('Escape');
  await page.locator('#liquidGlassControls.open').waitFor({state:'hidden'});
  if(process.env.ICON_EVIDENCE)await icon.screenshot({path:process.env.ICON_EVIDENCE});
  const picture=(await icon.screenshot()).toString('base64');
  const pixel=await page.evaluate(async b=>{
    const image=new Image();image.src='data:image/png;base64,'+b;await image.decode();
    const c=document.createElement('canvas');c.width=image.width;c.height=image.height;
    const x=c.getContext('2d');x.drawImage(image,0,0);
    return [0.28,0.72].map(pos=>[...x.getImageData(Math.round(image.width*pos),Math.round(image.height*.5),1,1).data]);
  },picture);
  assert.ok(pixel[0][0]>175&&pixel[0][2]<85&&pixel[1][2]>175&&pixel[1][0]<85,JSON.stringify(pixel));
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.querySelector('[data-drag="app_chat"] .app-icon')?.style.backgroundImage.includes('data:image/'), null, {polling:50});
  await ordinary();
  assert.equal(await saved(),original,'switching styles must not rewrite or re-upload the original');
  await openEditor();
  assert.equal(await setButton('default').getAttribute('aria-pressed'),'true','reopening retains ordinary icons');
  assert.deepEqual(errors,[]);
  console.log('PASS four original icon styles, ordinary choice persists, custom artwork and size intact',apple?'WebKit':'Chromium',JSON.stringify(pixel));
}finally{await context.close();await browser.close();await server.close();}
