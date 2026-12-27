import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
const apple=process.env.ENGINE==='webkit';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const server=await startPwaBuiltServer();
const browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--no-proxy-server']}));
try {
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
 let models=0, completions=0;
 await ctx.route('**/*',async route=>{const u=route.request().url();if(u.startsWith(server.origin+'/'))return route.continue();if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Allow-Headers':'Authorization,Content-Type'}});if(u==='https://fixture.invalid/v1/models'){models++;return route.fulfill({status:200,json:{data:[{id:'mock'}]},headers:{'Access-Control-Allow-Origin':'*'}});}if(u==='https://fixture.invalid/v1/chat/completions'){completions++;return route.fulfill({status:200,json:{choices:[{message:{content:'ok'}}]},headers:{'Access-Control-Allow-Origin':'*'}});}return route.abort()});
 const p=await ctx.newPage();p.setDefaultTimeout(12000);
 await p.goto(server.origin+'/settings/settings.html');
 await p.evaluate(()=>{const fixture={id:'fixture',name:'fixture',provider:'custom',baseUrl:'https://fixture.invalid/v1',model:'mock',apiKey:'fake-test-key'};localStorage.setItem('api_profiles_v1',JSON.stringify([fixture]));localStorage.setItem('api_active_profile','fixture');localStorage.setItem('api_settings',JSON.stringify(fixture));});
 await p.locator('.lp-item[data-idx="1"]').tap();
 const host=p.locator('[data-v9-page="02"]');await host.locator('#genTestButton').waitFor();
 const key=host.locator('#apiSecret');await key.scrollIntoViewIfNeeded();
 const point=await key.boundingBox(); const x=point.x+point.width/2,y=point.y+point.height/2;
 const cdp=apple?null:await ctx.newCDPSession(p);
 if(cdp)await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
 else await key.evaluate(e=>{e.focus();e.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,composed:true,pointerId:1,pointerType:'touch',isPrimary:true}));});
 await p.waitForTimeout(750);
 // Simulate a native text-selection/focus scroll caused by the host browser;
 // the real long press is above. The deck must keep the previous page.
 await p.evaluate(()=>{const deck=document.getElementById('deck');deck.scrollLeft=deck.clientWidth*2;});
 if(cdp)await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 else await key.evaluate(e=>e.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,composed:true,pointerId:1,pointerType:'touch',isPrimary:true})));
 await p.waitForTimeout(400);
 assert.equal(await p.locator('#backNum').textContent(),'02');
 assert.equal(await key.inputValue(),'fake-test-key');
 await host.locator('.row-name').filter({hasText:'服务地址'}).tap(); // deliberate outside touch releases lock, without model picker fetch
 assert.equal(await p.locator('#deck').evaluate(el=>el.classList.contains('mao-credential-edit')),false);
 assert.equal(await host.locator('#pingButton').textContent(),'[ 测试连接 ]');
 assert.equal(await host.locator('#genTestButton').textContent(),'[ 测试生成 ]');
 assert.equal(await host.locator('.save-line > span').textContent(),'连接测试 / 实际 API 请求');
 console.log(apple?'WPE simulated press':'Chromium trusted touch','PASS credential press, credential unchanged, native deck scroll suppressed; three Chinese diagnostics labels');
 // A normal click is still one request and restores its Chinese label.
 await host.locator('#pingButton').tap();await p.waitForFunction(()=>/AUTH/.test(document.querySelector('[data-v9-page="02"]').shadowRoot.getElementById('pingStatus').textContent));assert.equal(models,1);assert.equal(await host.locator('#pingButton').textContent(),'[ 测试连接 ]');
 await host.locator('#genTestButton').tap();await p.waitForFunction(()=>/GENERATION OK/.test(document.querySelector('[data-v9-page="02"]').shadowRoot.getElementById('pingStatus').textContent));assert.equal(completions,1);assert.equal(await host.locator('#genTestButton').textContent(),'[ 测试生成 ]');
 console.log('PASS diagnostics actions each send exactly once and restore Chinese labels');
 await ctx.close();
}finally{await browser.close();await server.close();}
