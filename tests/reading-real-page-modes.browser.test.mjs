import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

for(const [name,engine] of [['chromium',chromium],['webkit',webkit]])test('reader real screen navigation and restored text '+name,{timeout:120000},async()=>{
 const server=await startPwaBuiltServer();let browser;
 try{
  browser=await engine.launch(name==='chromium'?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}:{});
  const context=await browser.newContext({...devices[name==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
  await context.route('**/*',r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
  await context.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}}));
  const p=await context.newPage();p.setDefaultTimeout(20000);
  await p.goto(server.origin+'/library/library.html#shelf');
  const content=Array.from({length:2},(_,c)=>'第'+(c+1)+'章 阅读验收 '+(c+1)+'\n\n'+Array.from({length:22},(_,n)=>'片段 '+c+' / '+n+'：这是一段需要保留的原始阅读文字。窗外落雨，纸页缓缓展开，文字继续下一屏。').join('\n\n')).join('\n\n');
  await p.locator('#importFile').setInputFiles({name:'逐屏验收.txt',mimeType:'text/plain',buffer:Buffer.from(content)});
  await p.locator('#importDialog.is-open').waitFor();
  await p.locator('#confirmBookImport').tap();
  await p.locator('#shelfGrid .book-card').filter({hasText:'逐屏验收'}).tap();
  const reader=p.locator('#readerView[aria-hidden=false]'),body=p.locator('#readerBody'),controls=p.locator('#readerControls'),sheet=p.locator('#readSettings');
  await reader.waitFor();
  await p.locator('#toast:not(.show)').waitFor({state:'attached'});
  const raw=await body.locator('.chapter-page[data-ch="0"] .reader-paragraph').allTextContents();
  assert.equal(raw.length,22);
  async function prefs(){
   if(!await controls.evaluate(el=>el.classList.contains('is-open'))){await p.waitForTimeout(500);await body.tap({position:{x:130,y:125}});}
   await p.locator('#ctrlSet').tap();await sheet.locator('#rsPaper').waitFor({state:'visible'});
  }
  async function dismiss(){await p.locator('#sheetBackdrop').click({position:{x:10,y:10}});await p.waitForFunction(()=>!document.getElementById('readSettings').classList.contains('is-open'));}
  async function mode(m){await prefs();await sheet.locator('[data-mode="'+m+'"]').tap();await dismiss();await p.waitForFunction(m=>document.getElementById('readerBody').classList.contains('mode-'+m),m);}
  async function edge(right){const b=await body.boundingBox();await body.tap({position:{x:right?b.width-8:8,y:125}});}
  const geometry=()=>p.evaluate(()=>{const b=document.getElementById('readerBody'),m=b.className,chapter=Number(document.getElementById('ctrlPage').textContent.split('/')[0])-1,c=b.querySelector('.chapter-page[data-ch="'+chapter+'"]'),s=m.includes('mode-smooth')?c:b;return {chapter,top:s.scrollTop,max:s.scrollHeight-s.clientHeight,left:b.scrollLeft,width:b.clientWidth};});
  async function resetTop(m){await p.evaluate(m=>{const b=document.getElementById('readerBody'),c=b.querySelector('.chapter-page[data-ch="0"]');b.scrollLeft=0;(m==='smooth'?c:b).scrollTop=0;},m);await p.waitForFunction(m=>{const b=document.getElementById('readerBody'),c=b.querySelector('.chapter-page[data-ch="0"]');return Math.abs((m==='smooth'?c:b).scrollTop)<1&&Math.abs(b.scrollLeft)<1&&document.getElementById('ctrlPage').textContent==='01/02';},m);}
  await prefs();await sheet.locator('#rsPaper').tap();await dismiss();
  await body.evaluate(el=>{el.scrollTop=300;});
  await p.waitForFunction(()=>document.getElementById('readerBody').scrollTop>=250);
  assert.ok((await geometry()).top>=250,'vertical mode is a real scroll container');
  await mode('smooth');await resetTop('smooth');
  await p.emulateMedia({reducedMotion:'no-preference'});
  await p.evaluate(()=>{window.realPageMotion=[];const original=Element.prototype.animate;Element.prototype.animate=function(frames,options){if(this.classList.contains('reader-page-sheet'))realPageMotion.push({frames,duration:options.duration,content:!!this.querySelector('.reader-paragraph')});return original.call(this,frames,options);};});
  const smoothBefore=await geometry();assert.ok(smoothBefore.max>100,'fixture spans multiple actual screens');
  await edge(true);
  await p.waitForFunction(()=>window.realPageMotion.length===1);
  const slide=(await p.evaluate(()=>window.realPageMotion))[0];
  assert.equal(slide.content,true);assert.equal(slide.duration,240);assert.match(JSON.stringify(slide.frames),/translateX/);assert.doesNotMatch(JSON.stringify(slide.frames),/rotateY/);
  await p.waitForFunction(()=>document.getElementById('readerPageMotion').hidden&&document.getElementById('readerPageMotion').childElementCount===0);
  const smoothAfter=await geometry();
  assert.equal(smoothAfter.chapter,smoothBefore.chapter,'next screen stays in the current long chapter');
  assert.ok(smoothAfter.top>smoothBefore.top,'smooth screen advances actual content');
  await mode('curl');await resetTop('curl');
  const curlBefore=await geometry();assert.ok(curlBefore.max>100);
  await edge(true);await p.waitForFunction(()=>window.realPageMotion.length===2);
  const fold=(await p.evaluate(()=>window.realPageMotion))[1];
  assert.equal(fold.content,true);
  assert.equal(fold.duration,340);
  assert.match(JSON.stringify(fold.frames),/rotateY/);
  await p.waitForFunction(()=>document.getElementById('readerPageMotion').hidden&&document.getElementById('readerPageMotion').childElementCount===0);
  const moved=await geometry();
  assert.equal(moved.chapter,curlBefore.chapter);
  assert.ok(moved.top>curlBefore.top,'actual fold advances content');
  await p.emulateMedia({reducedMotion:'reduce'});
  await edge(false);
  await p.waitForFunction(y=>document.getElementById('readerBody').scrollTop<y,moved.top);
  assert.equal(await p.evaluate(()=>window.realPageMotion.length),2,'reduced motion skips fold animation');
  await mode('none');await resetTop('none');await edge(true);
  await p.waitForFunction(()=>document.getElementById('readerBody').scrollTop>100);
  assert.equal(await p.evaluate(()=>window.realPageMotion.length),2,'no-animation mode does not animate');
  await mode('smooth');await resetTop('smooth');
  if(!await controls.evaluate(el=>el.classList.contains('is-open'))){await p.waitForTimeout(500);await body.tap({position:{x:130,y:125}});}
  await p.locator('#ctrlNext').tap();
  await p.waitForFunction(()=>{const b=document.getElementById('readerBody');return document.getElementById('ctrlPage').textContent==='02/02'&&Math.abs(b.scrollLeft-b.clientWidth)<=1;});
  await p.locator('#ctrlPrev').tap();
  await p.waitForFunction(()=>document.getElementById('ctrlPage').textContent==='01/02'&&Math.abs(document.getElementById('readerBody').scrollLeft)<=1);
  await mode('curl');
  assert.equal((await geometry()).chapter,0,'mode switch after reduced-motion chapter navigation must not anchor the old chapter');
  await prefs();await sheet.locator('#rsPaper').tap();await dismiss();
  assert.equal(await reader.locator('.paper-quote').count(),0);
  assert.deepEqual(await body.locator('.chapter-page[data-ch="0"] .reader-paragraph').allTextContents(),raw);
  await p.reload();await reader.waitFor();
  assert.ok(await body.evaluate(el=>el.classList.contains('mode-curl')),'selected real page mode persists across reload');
  await context.close();
 }finally{if(browser)await browser.close();await server.close();}
});