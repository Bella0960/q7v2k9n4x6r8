import assert from 'node:assert/strict';import {chromium,webkit,devices} from 'playwright';import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']})),server=await startPwaBuiltServer();
try{for(const [w,h] of [[360,780],[390,844],[430,932],[600,960],[768,1024]]){
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:w,height:h},serviceWorkers:'block'});
 await ctx.route('**/*',r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
 const p=await ctx.newPage();await p.goto(server.origin+'/chat/chat/cloud-inbox.html?id=role');
 const dimensions=await p.evaluate(()=>{const a=document.querySelector('[name=start]').getBoundingClientRect(),b=document.querySelector('[name=end]').getBoundingClientRect(),daily=document.querySelector('[name=autoDaily]').getBoundingClientRect();return {aligned:Math.abs(a.top-b.top)<=1,fit:a.left>=0&&b.right<=innerWidth&&daily.right<=innerWidth,overflow:document.documentElement.scrollWidth>innerWidth,daily:!!document.querySelector('[name=autoDaily]'),defaultOff:!document.querySelector('[name=autoDaily]').checked};});
 assert.ok(dimensions.aligned&&dimensions.fit&&!dimensions.overflow&&dimensions.daily&&dimensions.defaultOff,JSON.stringify(dimensions));
 await p.locator('#sync').scrollIntoViewIfNeeded();assert.ok(await p.locator('#sync').isVisible());
 await p.goto(server.origin+'/settings/cloud-push.html');await p.locator('#cloudRoleSelect').scrollIntoViewIfNeeded();
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.equal(await p.locator('#cloudRoleConsentLink').isVisible(),false);
 await ctx.close();console.log(apple?'WebKit':'Chromium',w,h,'layout, date range, default opt-out, bottom control fit PASS');
}}finally{await browser.close();await server.close();}
