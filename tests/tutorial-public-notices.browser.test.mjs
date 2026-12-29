import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

const forbidden=/\bQA\b|QA部署|门禁|发布回执|最终回执|正式核验|部署|构建产物|候选版本|候选提交|提交哈希|测试用例|原子写入|失败回滚|Vite|Chromium|\b[0-9a-f]{40}\b/i;
async function tap(p,locator){
 await locator.waitFor({state:'visible'});
 // Longer announcement histories may put a real, visible header below the viewport.
 // Scroll as a reader would, then keep the physical hit-test and touchscreen tap.
 await locator.scrollIntoViewIfNeeded();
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
  assert.ok(actual.length>=165);
  assert.equal(actual[0][0],'2026-12-29 19:11 · 内测更新 · 群相册');
  assert.match(actual[0][1],/群相册.*当前群聊.*图片和文件.*发送到当前群聊.*教程/s);
  assert.equal(actual[1][0],'2026-12-29 16:50 · 内测更新 · 日记与聊天封面');
  assert.match(actual[1][1],/日记首页日期.*旧日记不受影响.*封面.*取消更换.*原图.*切换.*教程/s);
  assert.equal(actual[2][0],'2026-12-29 14:45 · 内测更新 · 字体管理');
  assert.match(actual[2][1],/多款字体.*切换.*恢复初始字体.*字体库.*删除.*全局生效.*阅读页/s);
  assert.equal(actual[3][0],'2026-12-29 12:37 · 内测更新 · 聊天与设置流畅度');
  assert.ok(actual[3][1].includes('优化聊天页面切换，减少未打开页面造成的额外卡顿。优化进入设置、切换设置页面及返回桌面的流畅度，原界面设计不变。同步更新说明。'));
  assert.equal(actual[4][0],'2026-12-29 10:10 · 内测更新 · 聊天与体验优化');
  assert.match(actual[4][1],/朋友圈.*群聊资料.*字体大小.*角色心声.*颗粒纹理/);
  assert.equal(actual[5][0],'2026-12-29 08:19 · 内测更新 · 记忆空间与角色消息');
  assert.match(actual[5][1],/记忆空间.*角色资料.*主动联系/);
  assert.equal(actual[6][0],'2026-12-29 04:15 · 内测更新 · 聊天回复与翻译');
  assert.match(actual[6][1],/感叹号重试.*停止生成.*手动翻译/);
  for(const note of actual.slice(0,7))assert.doesNotMatch(note.join(' '),/https?:|PR|部署|INDEX|跨标签/);
  const first=page.locator('#view-log .acc-header').first();
  if(await first.getAttribute('aria-expanded')!=='true')await tap(page,first);
  const notice=page.locator('#view-log .acc-item.active .step-text');
  await notice.waitFor({state:'visible'});
  assert.match(await notice.innerText(),/群相册.*当前群聊.*图片和文件/s);
  assert.equal(await notice.locator('a').count(),0);
  await tap(page,page.locator('#view-log .acc-header').nth(1));
  await notice.waitFor({state:'visible'});
  assert.match(await notice.innerText(),/日记首页日期.*封面.*取消更换.*原图/s);
  assert.equal(await notice.locator('a').count(),0);
  await tap(page,page.locator('#view-log .acc-header').nth(2));
  await notice.waitFor({state:'visible'});
  assert.match(await notice.innerText(),/多款字体.*恢复初始字体.*全局生效/s);
  assert.equal(await notice.locator('a').count(),0);
  await tap(page,page.locator('#view-log .acc-header').nth(3));
  await notice.waitFor({state:'visible'});
  assert.match(await notice.innerText(),/优化聊天页面切换.*返回桌面.*原界面设计不变/);
  assert.equal(await notice.locator('a').count(),0);
  await tap(page,page.locator('#view-log .acc-header').nth(4));
  await notice.waitFor({state:'visible'});
  assert.match(await notice.innerText(),/朋友圈.*群聊资料.*字体大小.*角色心声.*颗粒纹理/);
  assert.equal(await notice.locator('a').count(),0);
  assert.equal(actual.length,await page.evaluate(()=>logSection[5].length));
  for(const [title,body] of actual){assert.doesNotMatch(title+' '+body,forbidden);assert.ok(body.trim());}
  const dates=actual.filter(([s])=>/^\d{4}-\d\d-\d\d \d\d:\d\d · /.test(s));
  for(const [s,body] of dates){assert.ok(!body.includes(s.slice(0,16)));assert.doesNotMatch(body,/更新时间：|北京时间/);}
  assert.equal(dates.length,68);
  assert.deepEqual(dates.map(x=>x[0].slice(0,16)),dates.map(x=>x[0].slice(0,16)).sort().reverse());
  assert.match(await page.locator('#view-log .intro-desc').innerText(),/记录近期功能更新、问题修复与体验优化/);
  const pending=actual.find(([s])=>s.includes('说完再让角色回复'));assert.match(pending[1],/本条为操作说明|更新内容：/);
  await page.goto(server.origin+'/tutorial/tutorial-v19-guide-v4.html?topic=beta-chat-reply-timing-1227');const detail=page.locator('#view-chat .acc-item.active .step-text');await detail.waitFor({state:'visible'});assert.match(await detail.innerText(),/手动续写.*SEND.*GEN/);
  for(const [topic,group,pattern] of [
    ['cantonese-translation-1229','chat',/外语.*方言口语.*普通话译文.*原文始终保留.*长按菜单与原来一样/s],
    ['group-album-1229','chat',/群相册.*当前群聊.*图片和文件.*发送到当前群聊/s],
    ['font-library-1229','settings',/UPLOAD FONT.*多个字体.*字体名字.*×.*恢复初始字体.*保留.*SAVE.*阅读页/s],
    ['beta-chat-retry-1229','chat',/STOP.*感叹号重试.*自动翻译.*长按.*翻译/s],
    ['beta-memory-role-perspective-1225','memory',/记忆空间.*记忆管理.*编辑.*保存/s]
  ]){
    await page.goto(server.origin+'/tutorial/tutorial-v19-guide-v4.html?topic='+topic);
    const steps=page.locator('#view-'+group+' .acc-item.active .step-text');
    await steps.waitFor({state:'visible'});assert.match(await steps.innerText(),pattern);
  }
  await page.goto(server.origin+'/tutorial/tutorial.html');
  const bulletin=await page.locator('#updateList').innerText();
  assert.match(bulletin,/2026-12-29 19:11.*群相册.*2026-12-29 16:50/s);
  assert.match(bulletin,/2026-12-29 16:50.*日记首页日期.*取消更换.*2026-12-29 14:45/s);
  assert.ok(bulletin.includes('优化聊天页面切换，减少未打开页面造成的额外卡顿。优化进入设置、切换设置页面及返回桌面的流畅度，原界面设计不变。同步更新说明。'));
  assert.match(bulletin,/2026-12-29 12:37.*聊天与设置流畅度.*2026-12-29 10:10/s);
  assert.match(bulletin,/2026-12-29 14:45.*内测更新.*多款字体.*字体库.*阅读页.*2026-12-29 12:37/s);
  assert.doesNotMatch(bulletin,/UPLOAD FONT/);
  assert.match(bulletin,/2026-12-29 10:10.*聊天与体验优化.*颗粒纹理.*2026-12-29 08:19.*记忆空间与角色消息.*2026-12-29 04:15.*内测更新.*感叹号重试/s);
  assert.doesNotMatch(bulletin,/更新时间：|北京时间/);
  for(const stamp of ['2026-12-29 19:11','2026-12-29 16:50','2026-12-29 14:45','2026-12-29 12:37','2026-12-29 10:10','2026-12-29 08:19','2026-12-29 04:15'])assert.equal(bulletin.split(stamp).length,2);
  assert.doesNotMatch(bulletin,/PUBLIC RELEASE|INDEX|跨标签|另一个标签页/);
  const visibleCopy=await page.evaluate(()=>{let walk=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT),out=[],n;while((n=walk.nextNode()))if(!n.parentElement.closest('script,style,noscript'))out.push(n.textContent);return out.join('\n')});
  assert.doesNotMatch(visibleCopy,forbidden);assert.match(visibleCopy,/账号与管理员中心/);
  const card=page.locator('#guideGrid [data-guide-id="font-library-1229"]');
  await card.locator('summary').click();
  await card.locator('[data-start-guide]').click();
  for(const pattern of [/UPLOAD FONT.*多个字体/,/名字.*×.*恢复初始字体.*保留/,/SAVE.*全局字号.*阅读页/]){
    assert.match(await page.locator('#walkStepCopy').innerText(),pattern);
    await page.locator('#walkNext').click();
  }
  assert.deepEqual(errors,[]);console.log(name,'announcements',actual.length,'verified timestamps',dates.length,'forbidden',0);
 }finally{await browser?.close();await server.close();}
});
