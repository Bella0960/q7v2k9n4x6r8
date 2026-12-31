import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer(),engine=apple?webkit:chromium,exe=apple?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH;
let browser;
try{
 browser=await engine.launch({...(exe?{executablePath:exe}:{}),...(apple?{}:{args:['--no-sandbox']})});
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
 const actor='MAO-AAAAAAAAAAAA';
 await ctx.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:actor,status:'active',role:'user'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();const res=await r.fetch(),html=await res.text();return r.fulfill({response:res,body:html.replace(/<head\b[^>]*>/i,h=>h+'<meta name="mao-account-id" content="'+actor+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>')});});
 const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(20000);
 const desktop=async()=>{await page.goto(server.origin+'/index.html',{waitUntil:'load'});await page.waitForFunction(id=>window.__MAO_ACCOUNT_SCOPE__?.ready&&window.__MAO_ACCOUNT_SCOPE__.accountId===id,actor);await page.waitForTimeout(1600);};
 const layout=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('ds_layout_v14')));
 const rects=()=>page.evaluate(()=>Object.fromEntries([...document.querySelectorAll('#gridPage0 > [data-drag]')].map(el=>{const r=el.getBoundingClientRect();return[el.dataset.drag,[Math.round(r.x),Math.round(r.y)]];})));
 const drag=async(from,to)=>{if(apple){await page.waitForTimeout(700);await page.mouse.move(from.x,from.y);await page.mouse.down();await page.waitForFunction(()=>document.body.classList.contains('home-dragging'));await page.mouse.move(to.x,to.y,{steps:12});await page.waitForTimeout(150);await page.mouse.up();return;}const cdp=await ctx.newCDPSession(page);const send=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y,id:1,radiusX:1,radiusY:1,force:1}]});await send('touchStart',from.x,from.y);await page.waitForFunction(()=>document.body.classList.contains('home-dragging'));for(let i=1;i<=12;i++){await send('touchMove',from.x+(to.x-from.x)*i/12,from.y+(to.y-from.y)*i/12);await page.waitForTimeout(20);}await page.waitForTimeout(150);await send('touchEnd',to.x,to.y);await cdp.detach();};
 await desktop();
 await page.evaluate(()=>localStorage.setItem('ds_layout_v14',JSON.stringify({v:14,pages:[['app_inspect','app_worldbook','app_memory','app_forum'],[],[]],dock:['app_chat','app_shop'],removed:['clock-lg','duo','photowall','app_wallet','app_music','app_theme_studio','app_theme_store']})));
 await desktop();
 const before=await rects();
 const blank=await page.evaluate(()=>{for(let y=innerHeight-220;y>100;y-=10)for(const x of [innerWidth-5,4,innerWidth/2]){const e=document.elementFromPoint(x,y);if(e?.closest('#homeScreen')&&!e.closest('[data-drag],.dot,#dockBar,button,a,input'))return{x,y};}return null;});
 assert.ok(blank); const menu=page.locator('#homeActionMenu');
 await page.mouse.move(blank.x,blank.y);await page.mouse.down();try{await menu.waitFor({state:'attached'});}finally{await page.mouse.up();}
 await menu.getByRole('menuitem',{name:/摆放方式：自动补位/}).tap();
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('ds_layout_v14')).placementMode==='free');
 assert.deepEqual(await rects(),before,'auto to free must not jump');
 const cell=await page.evaluate(()=>{const g=document.querySelector('#gridPage0'),r=g.getBoundingClientRect(),s=getComputedStyle(g),pad=parseFloat(s.paddingLeft),gap=parseFloat(s.columnGap),w=(r.width-pad*2-gap*3)/4;const tile=document.querySelector('[data-drag="app_tutorial"]'),tr=tile.getBoundingClientRect();return{from:{x:tr.x+tr.width/2,y:tr.y+tr.height/2},to:{x:r.left+pad+gap+w*1.5,y:r.top+parseFloat(s.paddingTop)+82*5+36}};});
 await drag(cell.from,cell.to);
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('ds_layout_v14')).freePositions?.app_tutorial?.row>=5);
 let saved=await layout();
 assert.equal(saved.freePositions.app_tutorial.col,1);
 assert.equal(saved.freePositions.app_worldbook.col,1,'neighbours must not auto-fill');
 await desktop();
 saved=await layout();assert.ok(saved.freePositions.app_tutorial.row>=5,'free position persists after reload');
 const after=await rects();assert.ok(after.app_tutorial[1]>before.app_tutorial[1]+300);
 // Equal-size swap: drag worldbook onto memory.
 const swap=await page.evaluate(()=>{const c=id=>{const r=document.querySelector('[data-drag="'+id+'"]').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};};return{from:c('app_worldbook'),to:c('app_memory')};});
 await page.evaluate(()=>document.body.classList.add('home-editing'));await page.waitForTimeout(700);
 await drag(swap.from,swap.to);
 await page.waitForFunction(()=>{const p=JSON.parse(localStorage.getItem('ds_layout_v14')).freePositions;return p.app_worldbook.col===2&&p.app_memory.col===1;});
 assert.deepEqual(errors,[]);
 console.log('PASS desktop free placement toggle/no-jump/empty-row/persist/swap',engine.name());
 await ctx.close();
}finally{await browser?.close();await server.close();}
