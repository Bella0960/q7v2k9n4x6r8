import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

const forbidden=/\bQA\b|QA部署|门禁|发布回执|最终回执|正式核验|部署|构建产物|候选版本|候选提交|提交哈希|测试用例|原子写入|失败回滚|Vite|Chromium|\b[0-9a-f]{40}\b/i;
async function tap(p,locator){
 await locator.waitFor({state:'visible'});
 const handle=await locator.elementHandle();const point=await p.waitForFunction(e=>{
   const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
   const hit=document.elementFromPoint(x,y);
   return r.width>0&&r.height>0&&e.contains(hit)?{x,y}:null;
 },handle,{timeout:14000});
 const {x,y}=await point.jsonValue();await p.touchscreen.tap(x,y);
}
for(const [name,engine] of [['Android',chromium],['Apple',webkit]])test(name+' opens tutorial from desktop and audits every public announcement',async()=>{
 const server=await startPwaBuiltServer();let browser;
 try{
  browser=await engine.launch(name==='Android'?{executablePath:process.env.CHROMIUM_PATH}:{});const ctx=await browser.newContext({...devices[name==='Android'?'Pixel 7':'iPhone 13'],serviceWorkers:'block',reducedMotion:'reduce'});
  await ctx.route('**/*',r=>new URL(r.request().url()).origin!==server.origin?r.abort():r.continue());
  const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(server.origin+'/index.html');
  const tile=page.locator('[data-drag="app_tutorial"]');assert.equal(await tile.getAttribute('data-href'),'tutorial/tutorial-v19-guide-v4.html');
  const idx=await tile.evaluate(e=>[...document.querySelectorAll('.desktop-page,.home-page,.page')].filter(p=>p.parentElement===e.closest('.desktop-page,.home-page,.page')?.parentElement).indexOf(e.closest('.desktop-page,.home-page,.page')));
  if(!await tile.evaluate(e=>{let r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth})){
    assert.ok(idx>=0);await tap(page,page.locator('#dots .dot, .page-dots .dot, .page-dot').nth(idx));
  }
  await tap(page,tile);await page.waitForURL('**/tutorial/tutorial-v19-guide-v4.html');
  await tap(page,page.locator('#menuList [data-target="log"]'));await page.locator('#view-log.active').waitFor();
  const actual=await page.locator('#view-log .acc-item').evaluateAll(els=>els.map(e=>[e.querySelector('.acc-title').textContent,e.querySelector('.step-text').textContent]));
  assert.ok(actual.length>=162);
  assert.equal(actual.length,await page.evaluate(()=>logSection[5].length));
  for(const [title,body] of actual){assert.doesNotMatch(title+' '+body,forbidden);assert.ok(body.trim());}
  const dates=actual.filter(([s])=>/^\d{4}-\d\d-\d\d \d\d:\d\d · /.test(s));
  for(const [s,body] of dates)assert.ok(body.includes(s.slice(0,16)+'（北京时间）'));
  assert.deepEqual(dates.map(x=>x[0].slice(0,16)),dates.map(x=>x[0].slice(0,16)).sort().reverse());
  assert.match(await page.locator('#view-log .intro-desc').innerText(),/记录近期功能更新、问题修复与体验优化/);
  const pending=actual.find(([s])=>s.includes('说完再让角色回复'));assert.match(pending[1],/本条为操作说明|更新时间/);
  await page.goto(server.origin+'/tutorial/tutorial-v19-guide-v4.html?topic=beta-chat-reply-timing-1227');const detail=page.locator('#view-chat .acc-item.active .step-text');await detail.waitFor({state:'visible'});assert.match(await detail.innerText(),/手动续写.*SEND.*GEN/);
  await page.goto(server.origin+'/tutorial/tutorial.html');
  const visibleCopy=await page.evaluate(()=>{let walk=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT),out=[],n;while((n=walk.nextNode()))if(!n.parentElement.closest('script,style,noscript'))out.push(n.textContent);return out.join('\n')});
  assert.doesNotMatch(visibleCopy,forbidden);assert.match(visibleCopy,/账号与管理员中心/);
  assert.deepEqual(errors,[]);console.log(name,'announcements',actual.length,'verified timestamps',dates.length,'forbidden',0);
 }finally{await browser?.close();await server.close();}
});
