import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const engine=process.env.ENGINE||'chromium',apple=engine==='webkit';
const browser=await (apple?webkit:chromium).launch({executablePath:(apple?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH)||undefined});
const server=await startPwaBuiltServer();
const role='snow-chat-fixture', account='MAO-FOUNDER000001';
try {
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'no-preference'});
 await ctx.route(/^https?:\/\//,r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
 await ctx.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:account,role:'super_admin',status:'active'}}}));
 await ctx.route(url=>url.origin===server.origin&&['/chat/v21/r21.html','/chat/chat/chat-detail.html'].includes(url.pathname),async route=>{
   const response=await route.fetch();
   await route.fulfill({response,body:(await response.text()).replace(/<head(?:\s[^>]*)?>/i,'$&<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="super_admin"><script src="/shared/js/mao-account-scope.js"><'+'/script>')});
 });
 await ctx.addInitScript(({role,account})=>{
   if(!localStorage.getItem('__chat_snow_fixture')) {
     localStorage.setItem('__chat_snow_fixture','1');
     localStorage.setItem('ai_custom_characters',JSON.stringify([{id:role,name:'落雪测试角色'}]));
     localStorage.setItem('chat_history_'+role,JSON.stringify(Array.from({length:28},(_,i)=>({
       mid:'chat-snow-'+i,role:i%2?'assistant':'user',type:'text',text:'落雪测试文字 '+i,time:Date.now()-2000+i
     }))));
     localStorage.setItem('archive_v19_text_snow:'+account+':'+role,'on');
   }
   const probe=window.__chatSnowProbe={draws:0,flakes:0};
   const clear=CanvasRenderingContext2D.prototype.clearRect,arc=CanvasRenderingContext2D.prototype.arc;
   CanvasRenderingContext2D.prototype.clearRect=function(...args){
     if(this.canvas.dataset.archiveTextSnow)probe.draws++;
     return clear.apply(this,args);
   };
   CanvasRenderingContext2D.prototype.arc=function(...args){
     if(this.canvas.dataset.archiveTextSnow&&args[3]===0)probe.flakes++;
     return arc.apply(this,args);
   };
 },{role,account});
 const page=await ctx.newPage();
 page.setDefaultTimeout(16000);
 const cvs=page.locator('canvas[data-archive-text-snow]');
 const draws=()=>page.evaluate(()=>window.__chatSnowProbe.draws);
 const hasCanvas=()=>page.waitForFunction(()=>{
   const c=document.querySelector('canvas[data-archive-text-snow]');
   return c?.width>0&&c?.height>0&&window.__chatSnowProbe.flakes>3&&getComputedStyle(c).pointerEvents==='none';
 });
 async function assertStopped(){
   await page.waitForFunction(()=>{
     const c=document.querySelector('canvas[data-archive-text-snow]');
     return c?.width===0&&c?.height===0&&c.style.display==='none';
   });
   const before=await draws(); await page.waitForTimeout(125); assert.equal(await draws(),before);
 }
 await page.goto(server.origin+'/chat/v21/r21.html?chat='+role+'&type=role&name='+encodeURIComponent('落雪测试角色'));
 await page.locator('#p-chat.active').waitFor();
 await hasCanvas();
 assert.equal(await cvs.count(),1);
 await page.evaluate(()=>dispatchEvent(new Event('pagehide')));
 await assertStopped();
 await page.evaluate(()=>dispatchEvent(new Event('pageshow')));
 await hasCanvas();
 await page.evaluate(()=>window.go('home',true));
 await page.locator('#p-home.active').waitFor();
 await page.waitForFunction(()=>{
  const canvas=document.querySelector('canvas[data-archive-text-snow]');
  return !canvas||canvas.width===0;
 });
 await page.goBack();
 await page.locator('#p-chat.active').waitFor();
 await hasCanvas();
 assert.equal(await cvs.count(),1);

 await page.goto(server.origin+'/chat/chat/chat-detail.html?id='+role);
 await page.waitForURL(url=>url.pathname==='/chat/v21/r21.html'&&url.searchParams.get('id')===role);
 await hasCanvas();
 assert.equal(await cvs.count(),1);
 await page.evaluate(()=>dispatchEvent(new Event('pagehide')));
 await assertStopped();
 await page.evaluate(()=>dispatchEvent(new Event('pageshow')));
 await hasCanvas();
 assert.equal(await cvs.count(),1);
 console.log('PASS R21 and legacy entry redirect paint airborne snow only when active; hidden bitmap is released and one canvas resumes',engine);
 await ctx.close();
} finally { await browser.close(); await server.close(); }
