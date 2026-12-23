import assert from 'node:assert/strict';import {chromium,webkit,devices} from 'playwright';import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer(),browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
try{
for(const width of [360,390,430,600,768]){
const height=width>=600?960:width===360?640:844,ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width,height},serviceWorkers:'block',reducedMotion:'reduce'});
await ctx.route('**/*',r=>{if(r.request().url().endsWith('/api/accounts/security'))return r.fulfill({json:{ok:true,currentSessionId:'s',sessions:[{id:'s',lastUsedAt:Date.now()}],devices:[{id:'d',label:'测试授权设备（较长名称）',platform:'ios',lastSeenAt:Date.now()}]}});return r.request().url().startsWith(server.origin+'/')?r.continue():r.abort();});
const p=await ctx.newPage();p.setDefaultTimeout(12000);
const errors=[];p.on('pageerror',e=>errors.push(e.message));await p.goto(server.origin+'/settings/settings.html');
for(const [idx,subcases] of [[3,[['#openPermissions','#permissionsPage','#savePermissions'],['#openDevices','#devicesPage','#refreshDevices']]],[4,[['[data-open="scopePage"]','#scopePage','[data-save-close]'],['[data-open="statusPage"]','#statusPage','[data-save-close]']]]]){
 await p.locator('.lp-item[data-idx="'+idx+'"]').tap();
 const host=p.locator('.v9-shadow-host[data-v9-page="'+String(idx+1).padStart(2,'0')+'"]');await host.locator(subcases[0][0]).waitFor();
 for(const [entry,sub,action] of subcases){
   await host.locator(entry).tap();const panel=host.locator(sub);await panel.waitFor({state:'visible'});const act=panel.locator(action);await act.scrollIntoViewIfNeeded();
   const rect=await act.boundingBox(),metrics=await panel.evaluate(el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,width:el.clientWidth,scroll:el.scrollWidth,vw:innerWidth,vh:visualViewport.height}});
   assert.ok(metrics.left>=-1&&metrics.right<=metrics.vw+1&&metrics.scroll<=metrics.width+1,JSON.stringify({width,sub,metrics}));
   assert.ok(rect&&rect.x>=-1&&rect.x+rect.width<=metrics.vw+1&&rect.y>=-1&&rect.y+rect.height<=metrics.vh+1,JSON.stringify({width,sub,rect,metrics}));
   await panel.locator('[data-close-sub],[data-close]').first().tap();
 }
 await p.locator('#deckUi > #backBtn').tap();await p.waitForFunction(()=>!opened&&!isAnimating);
}
assert.deepEqual(errors,[]);console.log(apple?'webkit':'chromium',width,'04 permissions/device and 05 scope/safe area all visible (4/4)');await ctx.close();
}
}finally{await browser.close();await server.close();}
