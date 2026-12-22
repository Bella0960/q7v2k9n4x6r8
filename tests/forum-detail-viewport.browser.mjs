import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',browser=await(apple?webkit:chromium).launch({executablePath:apple?undefined:process.env.CHROMIUM_PATH});
const server=await startPwaBuiltServer();
try{
const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},screen:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
await ctx.route('**/*',r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
await ctx.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}}));
await ctx.addInitScript(()=>{if(!location.pathname.endsWith('/forum/forum-detail.html'))return;let v=visualViewport.height,h=innerHeight;Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>v});Object.defineProperty(window,'innerHeight',{configurable:true,get:()=>h});window.__forumResize=(a,b)=>{v=a;if(b!=null)h=b;visualViewport.dispatchEvent(new Event('resize'));window.dispatchEvent(new Event('resize'));}});
const p=await ctx.newPage();await p.goto(server.origin+'/forum/forum.html');await p.locator('#composeTop').tap();await p.locator('#draftTitle').fill('合成视窗测试');await p.locator('#draftBody').fill('只在本机模拟环境验证评论位置。');await p.locator('#submitPost').tap();const id=await p.waitForFunction(()=>JSON.parse(localStorage.getItem('forum_posts')||'[]').find(x=>x.title==='合成视窗测试')?.id);await p.goto(server.origin+'/forum/forum-detail.html?id='+encodeURIComponent(await id.jsonValue()));await p.locator('#commentInput:not(:disabled)').waitFor();
const geom=()=>p.evaluate(()=>{const e=document.querySelector('.comment-bar'),r=e.getBoundingClientRect(),input=document.querySelector('#commentInput').getBoundingClientRect(),btn=document.querySelector('.send-btn').getBoundingClientRect();return{v:visualViewport.height,bar:r.bottom,input:input.bottom,btn:btn.bottom,bottom:getComputedStyle(e).bottom,draft:document.querySelector('#commentInput').value};});
await p.locator('#commentInput').evaluate(e=>e.blur());await p.evaluate(()=>window.__forumResize(720,844));if(process.env.BASELINE==='1')await p.waitForTimeout(250);else await p.waitForFunction(()=>document.querySelector('.comment-bar').getBoundingClientRect().bottom<=visualViewport.height+1);const a=await geom();console.log('toolbar',a);
await p.locator('#commentInput').fill('保留合成草稿');await p.locator('#commentInput').focus();await p.evaluate(()=>window.__forumResize(422,844));if(process.env.BASELINE==='1')await p.waitForTimeout(250);else await p.waitForFunction(()=>document.querySelector('.comment-bar').getBoundingClientRect().bottom<=visualViewport.height+1);const b=await geom();console.log('keyboard',b);
if(process.env.BASELINE==='1'){assert.ok(a.bar>a.v+10);assert.ok(b.bar>b.v+10);}
else{assert.ok(a.bar<=a.v+1&&a.input<=a.v+1&&a.btn<=a.v+1);assert.ok(b.bar<=b.v+1&&b.input<=b.v+1&&b.btn<=b.v+1);await p.locator('#commentInput').evaluate(e=>e.blur());await p.evaluate(()=>window.__forumResize(844,844));await p.waitForTimeout(200);const c=await geom();assert.equal(c.draft,'保留合成草稿');assert.ok(c.bar<=844+1);
await p.locator('.comment-bar .send-btn').tap();await p.locator('#commentList .comment').filter({hasText:'保留合成草稿'}).first().waitFor();
await p.locator('#commentList .comment').filter({hasText:'保留合成草稿'}).first().locator('.c-reply').tap();
await p.locator('#replyHint').waitFor();
await p.locator('#commentInput').fill('合成回复草稿');await p.evaluate(()=>window.__forumResize(422,844));
await p.waitForFunction(()=>{const bar=document.querySelector('.comment-bar').getBoundingClientRect(),hint=document.querySelector('#replyHint').getBoundingClientRect();return bar.bottom<=visualViewport.height+1&&hint.bottom<=bar.top+1&&hint.top>=0});
assert.equal(await p.locator('#commentInput').inputValue(),'合成回复草稿');
console.log('PASS comment, reply hint, and preserved draft under keyboard');}
await ctx.close();
}finally{await browser.close();await server.close();}
