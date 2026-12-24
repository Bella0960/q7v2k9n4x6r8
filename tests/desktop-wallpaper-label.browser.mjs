import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer(),browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
 await ctx.route(/^https?:\/\//,async r=>{const u=new URL(r.request().url()),id='MAO-AAAAAAAAAAAA';if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id,status:'active',role:'user'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();const res=await r.fetch(),html=await res.text();return r.fulfill({response:res,body:html.replace('<head>','<head><meta name="mao-account-id" content="'+id+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>')});});
 const p=await ctx.newPage();await p.goto(server.origin+'/index.html');
 await p.locator('#homeScreen').waitFor();await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready===true);
 // A real visible blank point; never dispatch a synthetic click.
 const point=await p.evaluate(()=>{const w=innerWidth,h=innerHeight;for(let y=h-200;y>60;y-=10)for(const x of [w/2,12,w-12]){const e=document.elementFromPoint(x,y);if(e?.closest('#homeScreen')&&!e.closest('[data-drag],.dot,#dockBar,.clock-palette,.edit-mode-indicator,#homeActionMenu'))return{x,y};}return null;});
 assert.ok(point,'actual blank desktop point exists');await p.touchscreen.tap(point.x,point.y);
 const overlay=p.locator('#r4DesktopBgOverlay');await overlay.waitFor();
 assert.equal(await overlay.getAttribute('aria-label'),'更换桌面壁纸');assert.match(await overlay.innerText(),/桌面壁纸/);assert.doesNotMatch(await overlay.innerText(),/聊天首页封面/);
 for(const label of ['更换背景','恢复默认','取消'])assert.ok(await overlay.getByRole('button',{name:new RegExp(label)}).isVisible());
 assert.equal(await p.evaluate(()=>localStorage.getItem('chat_list_cover_v1')),null);
 await overlay.getByRole('button',{name:/取消/}).tap();await overlay.waitFor({state:'hidden'});
 assert.equal(await p.evaluate(()=>localStorage.getItem('home_custom_wallpaper')),null);
 console.log('PASS actual desktop blank tap, correct wallpaper title and independent unchanged storage',apple?'WebKit':'Chromium');
}finally{await browser.close();await server.close();}
