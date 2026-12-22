import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const isWebkit=process.env.ENGINE==='webkit',browser=await(isWebkit?webkit:chromium).launch({executablePath:isWebkit?undefined:process.env.CHROMIUM_PATH});
const server=await startPwaBuiltServer();
try{for(const width of (process.env.WIDS||'360,393,430,600,768').split(',').map(Number)){
  const height=width>=600?1024:844,ctx=await browser.newContext({...devices[isWebkit?'iPhone 13':'Pixel 7'],viewport:{width,height},screen:{width,height},serviceWorkers:'block',reducedMotion:'reduce'});
  await ctx.route('**/*',r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
  await ctx.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}}));
  await ctx.addInitScript(()=>{if(localStorage.getItem('__api_logs_fixture'))return;localStorage.setItem('__api_logs_fixture','1');localStorage.setItem('api_call_logs',JSON.stringify(Array.from({length:50},(_,i)=>({model:i===1?'合成长模型-'+('long-model-'.repeat(12)):'合成模型 '+i,status:i===1?'error':'ok',duration:1000+i,time:'2026-01-02T12:34:00Z',errorMsg:i===1?'合成失败原因：<img src=x onerror=alert(1)>'+('更多细节'.repeat(18)):''}))));localStorage.setItem('__api_logs_unrelated','retain')});
  const p=await ctx.newPage();p.setDefaultTimeout(20000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.goto(server.origin+'/index.html');await p.locator('[data-drag="app_settings"]').tap();
  await p.waitForURL(u=>u.pathname.endsWith('/settings/settings.html'));
  const item=p.locator('.lp-item[data-idx="12"]');await item.scrollIntoViewIfNeeded();await item.tap();await p.waitForFunction(()=>currentIdx===12&&!isAnimating&&window.__V9_MOUNT__?.mounted.includes(PAGE_LABELS[12]));
  const entry=p.locator('#apiLogsInfo');await entry.scrollIntoViewIfNeeded();await entry.tap();
  await p.waitForURL(u=>u.pathname.endsWith('/tools/api-logs.html'));await p.locator('.al-log-card').first().waitFor();
  assert.equal(await p.locator('.al-log-card').count(),50);
  assert.match(await p.locator('.al-log-card').nth(1).innerText(),/合成失败原因：<img src=x onerror=alert\(1\)>/);
  assert.equal(await p.locator('.al-log-card img').count(),0);
  assert.match(await p.locator('.al-log-card').first().innerText(),/1000ms/);
  const geom=()=>p.evaluate(()=>{const r=s=>document.querySelector(s).getBoundingClientRect(),shell=r('.phone-mockup'),head=r('.al-topbar'),title=r('.al-title'),stage=r('.al-stage'),footer=r('.al-footer'),btn=r('#clearBtn');return{shell:[shell.x,shell.y,shell.width,shell.height],head:[head.top,head.bottom],stage:[stage.top,stage.bottom],footer:[footer.top,footer.bottom],button:[btn.top,btn.bottom],center:(title.left+title.right)/2,root:document.documentElement.scrollWidth,visible:visualViewport.height,hit:document.elementFromPoint(btn.x+btn.width/2,btn.y+btn.height/2)?.closest('#clearBtn')?.id,cardRadius:getComputedStyle(document.querySelector('.al-log-card')).borderRadius,hidden:getComputedStyle(document.querySelector('.status-bar')).display}});
  async function check(expected){const a=await geom();console.log(width,expected,JSON.stringify(a));assert.ok(Math.abs(a.shell[2]-width)<=1);assert.ok(Math.abs(a.shell[3]-expected)<=1);assert.equal(a.head[0],0);assert.equal(a.head[1],a.stage[0]);assert.equal(a.stage[1],a.footer[0]);assert.ok(a.footer[1]<=expected+1);assert.ok(a.button[1]<=expected-16);assert.equal(a.hit,'clearBtn');assert.ok(Math.abs(a.center-width/2)<=1);assert.ok(a.root<=width+1);assert.equal(a.cardRadius,'0px');assert.equal(a.hidden,'none');}
  await check(height);
  await p.evaluate(()=>{let v=visualViewport.height;Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>v});window.__toolbar=h=>{v=h;visualViewport.dispatchEvent(new Event('resize'))}});
  await p.evaluate(h=>window.__toolbar(h),height-124);await p.waitForFunction(h=>Math.abs(document.querySelector('.phone-mockup').getBoundingClientRect().height-h)<=1,height-124);
  await check(height-124);
  await p.locator('.al-stage').evaluate(e=>e.scrollTop=e.scrollHeight);
  const last=await p.locator('.al-log-card').last().boundingBox(),stage=await p.locator('.al-stage').boundingBox();assert.ok(last.y+last.height<=stage.y+stage.height+1);
  await check(height-124);
  if(process.env.SCREENSHOT&&width===393){await p.locator('.al-stage').evaluate(e=>e.scrollTop=0);await p.screenshot({path:process.env.SCREENSHOT});}
  p.once('dialog',d=>d.dismiss());await p.locator('#clearBtn').tap();assert.equal(await p.locator('.al-log-card').count(),50);
  p.once('dialog',d=>d.accept());await p.locator('#clearBtn').tap();await p.locator('.al-empty').waitFor();
  assert.equal(await p.evaluate(()=>localStorage.getItem('__api_logs_unrelated')),'retain');
  await p.reload();await p.locator('.al-empty').waitFor();
  await p.locator('.al-circle-btn').tap();await p.waitForURL(u=>u.pathname.endsWith('/settings/settings.html'));
  assert.deepEqual(errors,[]);await ctx.close();console.log('PASS API logs actual settings entry',width);
}}finally{await browser.close();await server.close();}
