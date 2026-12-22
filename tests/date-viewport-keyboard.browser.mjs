import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',browser=await(apple?webkit:chromium).launch({executablePath:apple?undefined:process.env.CHROMIUM_PATH});
const server=await startPwaBuiltServer();
try{for(const width of (process.env.WIDS||'390,768').split(',').map(Number)){
const height=width>=600?1024:844,ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width,height},screen:{width,height},serviceWorkers:'block',reducedMotion:'reduce'});
await ctx.route(/^https?:\/\//,r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
await ctx.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}}));
await ctx.addInitScript(()=>{if(!localStorage.getItem('__date_viewport_fixture')){
localStorage.setItem('__date_viewport_fixture','1');localStorage.ai_custom_characters=JSON.stringify([{id:'date-a',name:'合成赴约对象',persona:'测试',createdAt:1}]);localStorage.chat_history_date_a='[]';
localStorage.setItem('v21_chat_settings_date-a',JSON.stringify({textSnow:false}));localStorage.removeItem('settings_home_indicator_visible');}});
const page=await ctx.newPage();page.setDefaultTimeout(20000);
await page.goto(server.origin+'/chat/v21/r21.html?chat=date-a&name='+encodeURIComponent('合成赴约对象')+'&type=role');await page.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='date-a');
await page.locator('#chatName').tap();await page.locator('#chatModeSheet').waitFor({state:'visible'});await page.locator('#chatModeSheet [data-chat-mode="offline"]').tap();await page.waitForURL(u=>u.pathname.endsWith('/chat/date/date.html'));await page.locator('#dateInput').waitFor();await page.waitForFunction(()=>window.MAOAppShell?.ready&&document.documentElement.getAttribute('data-shell-keyboard')==='closed');
await page.evaluate(()=>{let v=visualViewport.height, h=innerHeight;Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>v});Object.defineProperty(window,'innerHeight',{configurable:true,get:()=>h});window.__sceneResize=(a,b)=>{v=a;if(b!=null)h=b;visualViewport.dispatchEvent(new Event('resize'));window.dispatchEvent(new Event('resize'));};});
const get=()=>page.evaluate(()=>{const html=document.documentElement,form=document.querySelector('#dateForm').getBoundingClientRect(),bg=document.querySelector('#sceneBg').getBoundingClientRect(),shell=document.querySelector('.page.v5-scene').getBoundingClientRect(),hit=document.querySelector('.maomao-global-home-indicator-hit-target');return{visible:visualViewport.height,layout:innerHeight,flag:html.getAttribute('data-shell-keyboard'),inset:html.style.getPropertyValue('--sys-keyboard-inset'),metrics:html.style.getPropertyValue('--sys-shell-vh'),normal:html.style.getPropertyValue('--sys-shell-normal-vh'),form:form.bottom,bg:bg.height,shell:shell.height,width:shell.width,hit:hit&&getComputedStyle(hit).display!=='none',draft:document.querySelector('#dateInput').value};});
const update=async(v,h)=>{await page.evaluate(([v,h])=>window.__sceneResize(v,h),[v,h]);await page.waitForFunction(v=>document.documentElement.style.getPropertyValue('--sys-shell-vh')===v+'px'&&Math.abs(document.querySelector('.page.v5-scene').getBoundingClientRect().height-v)<2,v,{timeout:5000});return get();};
const normal=height-124,keyboard=Math.round(height*.5);
await page.locator('#dateInput').evaluate(e=>e.blur());const a=await update(normal,height);console.log(width,'toolbar',JSON.stringify(a));
if(process.env.BASELINE==='1'){assert.equal(a.flag,'open');assert.equal(a.inset,'124px');assert.equal(a.hit,false);await page.locator('#dateInput').focus();const b=await update(keyboard,keyboard);console.log(width,'resize-content baseline',JSON.stringify(b));assert.equal(b.flag,'closed');await ctx.close();continue;}
assert.equal(a.flag,'closed');assert.equal(a.inset,'0px');assert.equal(a.hit,true);assert.equal(a.shell,normal);
const input=page.locator('#dateInput');await input.fill('保留我的测试草稿');await input.focus();await page.waitForTimeout(100);assert.equal((await get()).flag,'closed');
const b=await update(keyboard,height);console.log(width,'keyboard',JSON.stringify(b));assert.equal(b.flag,'open');assert.ok(Math.abs(b.bg-a.bg)<2);assert.ok(b.form<=keyboard+1);assert.equal(b.width,a.width);assert.equal(b.hit,false);
await input.evaluate(e=>e.blur());await page.waitForTimeout(100);assert.equal((await get()).flag,'open');const c=await update(normal,height);assert.equal(c.flag,'closed');assert.equal(c.hit,true);assert.equal(c.draft,'保留我的测试草稿');
await input.focus();const d=await update(keyboard,keyboard);console.log(width,'resize-content',JSON.stringify(d));assert.equal(d.flag,'open');assert.ok(Math.abs(d.bg-a.bg)<2);assert.ok(d.form<=keyboard+1);
await input.evaluate(e=>e.blur());const e=await update(normal,height);assert.equal(e.flag,'closed');assert.equal(e.draft,'保留我的测试草稿');assert.equal(e.width,a.width);const f=await update(height,height);assert.equal(f.flag,'closed');assert.equal(f.shell,height);assert.equal(f.hit,true);
await page.goto(server.origin+'/chat/date/journey.html?id=date-a');
await page.locator('#sceneInput').waitFor();await page.waitForFunction(()=>window.MAOAppShell?.ready);
await page.evaluate(()=>{let v=visualViewport.height,h=innerHeight;Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>v});Object.defineProperty(window,'innerHeight',{configurable:true,get:()=>h});window.__journeyResize=(a,b)=>{v=a;h=b;visualViewport.dispatchEvent(new Event('resize'));window.dispatchEvent(new Event('resize'));};});
const jresize=async(v,h,flag)=>{await page.evaluate(([a,b])=>window.__journeyResize(a,b),[v,h]);await page.waitForFunction(([a,b])=>document.documentElement.getAttribute('data-shell-keyboard')===b&&Math.abs(document.querySelector('.journey-page').getBoundingClientRect().height-a)<2,[v,flag]);};
await jresize(normal,height,'closed');const scene=page.locator('#sceneInput');await scene.fill('合成地点');await scene.focus();await jresize(keyboard,keyboard,'open');await scene.evaluate(el=>el.blur());await jresize(normal,height,'closed');assert.equal(await scene.inputValue(),'合成地点');
console.log(width,'journey toolbar and resize-content input PASS');await ctx.close();
}}finally{await browser.close();await server.close();}
