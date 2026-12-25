import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit', old=process.env.BASELINE==='1';
const server=await startPwaBuiltServer({root:process.env.DIST||'dist'});
const browser=await (apple?webkit:chromium).launch({executablePath:apple?undefined:process.env.CHROMIUM_PATH});
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},screen:{width:390,height:844},reducedMotion:'reduce',serviceWorkers:'block'});
 await ctx.route('**/*',r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
 await ctx.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}}));
 await ctx.addInitScript(()=>{
   if(location.pathname==='/'||location.pathname==='/index.html'){
     if(!localStorage.getItem('ds_layout_v14'))localStorage.setItem('ds_layout_v14',JSON.stringify({v:14,pages:[['app_library']],dock:[],removed:[]}));
   }
 });
 const p=await ctx.newPage();p.setDefaultTimeout(16000);
 const captures=process.env.SCREEN_PREFIX;
 const capture=async name=>{if(captures)await p.screenshot({path:captures+'-'+name+'.png',scale:'css',animations:'disabled'});};
 const tab=id=>p.locator('.tab-item[data-route="'+id+'"]');
 await p.goto(server.origin+'/index.html');
 const reading=p.locator('[data-drag=app_library]:visible').first();
 await reading.waitFor();await reading.tap();
 await p.waitForURL('**/library/library.html**');await tab('home').waitFor();
 await capture('home');
 await tab('shelf').tap();await p.locator('#shelfView[aria-hidden=false]').waitFor();await capture('shelf');
 await tab('settings').tap();
 const view=p.locator('#settingsView[aria-hidden=false]');await view.waitFor();
 await capture('settings');
 const metrics=()=>view.evaluate(el=>{
  const resolve=e=>{
   const c=getComputedStyle(e),r=e.getBoundingClientRect();
   return {family:c.fontFamily,size:c.fontSize,weight:c.fontWeight,left:r.left,right:r.right,top:r.top,height:r.height,overflow:e.scrollWidth>e.clientWidth+1};
  };
  return {
    title:resolve(el.querySelector('.page-title')),subtitle:resolve(el.querySelector('.page-sub')),
    sections:[...el.querySelectorAll('.section-title')].map(resolve),
    counts:[...el.querySelectorAll('.section-count')].map(resolve),
    labels:[...el.querySelectorAll('.set-label')].map(resolve),
    notes:[...el.querySelectorAll('.set-sub')].map(resolve),
    chineseNote:el.querySelector('.set-sub-zh')?resolve(el.querySelector('.set-sub-zh')):null,
    values:[...el.querySelectorAll('.set-value')].map(resolve),
    steps:[...el.querySelectorAll('.step')].map(resolve),
    rows:[...el.querySelectorAll('.set-row')].map(resolve)
  };
 });
 const m=await metrics();console.log('metrics',JSON.stringify(m));
 if(old){assert.notEqual(m.labels[0].family,m.title.family);}
 else{
  for(const width of [360,375,390,393,412,430,600,768]){
   await p.setViewportSize({width,height:844});const a=await metrics();
   for(const item of [...a.sections,...a.labels,a.values[0],a.values[2],a.chineseNote]){
    assert.equal(item.family,a.title.family);assert.equal(item.weight,'400');
   }
   for(const item of [a.subtitle,...a.counts,...a.notes,a.values[1],...a.steps]){
    assert.match(item.family,/Courier New/);assert.equal(item.weight,'400');
   }
   assert.equal(a.rows.length,5);assert.equal(a.title.size,'21px');assert.ok(a.labels.every(t=>t.size==='12px'));
   for(const r of a.rows)assert.ok(r.left>=0&&r.right<=width+1&&!r.overflow,JSON.stringify(r));
  }
  await p.setViewportSize({width:390,height:844});
  const fs=p.locator('#fsValue'), bg=p.locator('#bgValue');
  const initialFs=+(await fs.textContent());const initialBg=await bg.textContent();
  await p.locator('#fsUp').tap();assert.equal(+(await fs.textContent()),initialFs+1);
  await p.locator('#fsDown').tap();assert.equal(+(await fs.textContent()),initialFs);
  await p.locator('#fsUp').tap();
  await p.locator('#bgRow').tap();const selectedBg=await bg.textContent();assert.notEqual(selectedBg,initialBg);
  await p.reload();await view.waitFor();
  assert.equal(await bg.textContent(),selectedBg);assert.equal(+(await fs.textContent()),initialFs+1);
  const pending=p.waitForEvent('filechooser');
  await p.locator('#importRow').tap();const file=await pending;
  await file.setFiles({name:'排版验收书籍.txt',mimeType:'text/plain',buffer:Buffer.from('第一章 雨过书窗\n\n雨停在窗沿时，我从木架上取下那本旧书。纸页翻开有一点草木香，窗外的梧桐还挂着水。\n\n“再看一页就好。”她把书签留在指间。我低头看去，墨迹沉静，像雨后浅浅的影子。\n\n「故事还没有结束。」我们轻声翻起《河岸纪事》，直到天色从雾白变成青灰。\n\n一盏小灯亮在纸页旁边。窗台上雨滴一点一点落下，书房渐渐安静，只剩钟摆走过长廊的声音。\n\n我们收好散落的书签，把没读完的那页折进记忆。明天午后，等雨声再来，就从这里接着读。\n\n第二章 河岸晚风\n\n另一段文本。晚风轻过纸面，我把这段故事慢慢读完。')});
  await p.locator('#importDialog.is-open').waitFor();
  await p.locator('#confirmBookImport').tap();
  await tab('shelf').tap();const entry=p.locator('#shelfGrid .book-card').filter({hasText:'排版验收书籍'});await entry.waitFor();
  await entry.tap();const reader=p.locator('#readerView[aria-hidden=false]');await reader.waitFor();
  const controls=p.locator('#readerControls'), sheet=p.locator('#readSettings');
  const activeP=()=>reader.locator('.chapter-page[data-ch="0"] .reader-paragraph');
  const raw=await activeP().allTextContents();
  await p.locator('#toast:not(.show)').waitFor({state:'attached'});
  assert.equal(await reader.evaluate(el=>el.classList.contains('paper-edition')),false);
  assert.equal(await reader.locator('.paper-quote').count(),0);
  async function prefs(){
    if(!await controls.evaluate(el=>el.classList.contains('is-open')))await p.locator('#readerBody').click({position:{x:120,y:100}});
    await p.locator('#ctrlSet').tap();await sheet.locator('#rsPaper').waitFor({state:'visible'});
  }
  async function dismissPrefs(){await p.locator('#sheetBackdrop').click({position:{x:10,y:10}});await p.waitForFunction(()=>!document.getElementById('readSettings').classList.contains('is-open'));}
  await prefs();
  await sheet.locator('[data-bg="0"]').tap();await sheet.locator('[data-mode="smooth"]').tap();await dismissPrefs();
  await capture('reader-original');
  await prefs();await sheet.getByRole('switch',{name:'实体书',exact:true}).tap();
  assert.equal(await sheet.locator('#rsPaper').getAttribute('aria-checked'),'true');
  await dismissPrefs();await p.locator('#readerBody').evaluate(el=>el.scrollTop=0);
  assert.ok(await reader.evaluate(el=>el.classList.contains('paper-edition')));
  assert.deepEqual(await activeP().allTextContents(),raw);
  assert.deepEqual(await reader.locator('.paper-quote').allTextContents(),['“再看一页就好。”','「故事还没有结束。」']);
  assert.match(await reader.locator('#readerBody').evaluate(el=>getComputedStyle(el).backgroundImage),/paper-fibres/);
  assert.equal(await reader.locator('#paperFolioCount').textContent(),'01 / 02');
  assert.equal(await reader.locator('#paperFolioName').textContent(),'排版验收书籍');
  assert.equal(await reader.locator('.reader-head').isVisible(),false);
  assert.equal(await reader.locator('.reader-meta').first().isVisible(),false);
  assert.equal(await reader.locator('#paperTurn').evaluate(el=>el.getAnimations().length),0);
  await capture('reader-paper');
  for(const width of [360,375,390,393,412,430,600,768]){
    await p.setViewportSize({width,height:844});
    const page=await reader.evaluate(el=>{
      const f=document.getElementById('paperFolio').getBoundingClientRect(),b=el.getBoundingClientRect();
      const body=document.getElementById('readerBody').getBoundingClientRect();
      return {inside:f.left>=b.left&&f.right<=b.right&&f.bottom<=b.bottom, separated:body.bottom<=f.top+1, full:Math.abs(f.width-b.width)<=1,padding:getComputedStyle(document.querySelector('.chapter-page')).paddingLeft};
    });
    assert.ok(page.inside&&page.separated&&page.full&&page.padding==='26px',JSON.stringify(page));
  }
  await p.setViewportSize({width:390,height:844});
  await prefs();
  const fold=sheet.locator('#rsPaperDetails');
  assert.equal(await fold.evaluate(el=>el.open),false);
  await fold.locator(':scope > summary').tap();assert.equal(await fold.evaluate(el=>el.open),true);
  await sheet.locator('#rsPaperLetter').fill('8');
  await sheet.locator('#rsPaperMargin').fill('29');
  await sheet.locator('#rsPaperTexture').fill('65');
  assert.equal(await sheet.locator('#rsPaperLetterValue').textContent(),'0.8 px');
  assert.equal(await sheet.locator('#rsPaperMarginValue').textContent(),'29 px');
  assert.equal(await sheet.locator('#rsPaperTextureValue').textContent(),'65%');
  assert.equal(await reader.evaluate(el=>el.style.getPropertyValue('--paper-page-margin')),'29px');
  assert.equal(await reader.evaluate(el=>el.style.getPropertyValue('--paper-letter-space')),'0.8px');
  assert.equal(await reader.locator('.reader-paragraph').first().evaluate(el=>getComputedStyle(el).letterSpacing),'0.8px');
  assert.match(await reader.locator('#readerBody').evaluate(el=>getComputedStyle(el).backgroundImage),/rgba\(248, 245, 238, 0\.35\)/);
  const quoteSwitch=fold.getByRole('switch',{name:'引文标红',exact:true});
  assert.equal(await quoteSwitch.getAttribute('aria-checked'),'true');
  await fold.locator('#rsPaperQuoteColor').fill('#753335');
  assert.equal(await reader.locator('.paper-quote').first().evaluate(el=>getComputedStyle(el).color),'rgb(117, 51, 53)');
  await quoteSwitch.tap();
  assert.equal(await reader.locator('.paper-quote').first().evaluate(el=>getComputedStyle(el).color),await activeP().first().evaluate(el=>getComputedStyle(el).color));
  await quoteSwitch.tap();
  await capture('paper-spacing-controls');
  const nested=fold.locator('[data-paper-custom]');
  assert.deepEqual(await nested.evaluateAll(all=>all.map(d=>d.open)),[false,false,false]);
  await nested.nth(1).locator('summary').tap();
  await sheet.locator('#rsPaperHeading').selectOption('double');
  assert.equal(await reader.locator('.chapter-no').first().evaluate(el=>getComputedStyle(el,'::before').borderBottomWidth),'1px');
  await sheet.locator('#rsPaperHeading').selectOption('plain');
  assert.equal(await reader.locator('.chapter-no').first().evaluate(el=>getComputedStyle(el,'::before').display),'none');
  await sheet.locator('#rsPaperHeading').selectOption('double');
  await sheet.locator('#rsPaperFolioVisible').tap();assert.equal(await reader.locator('#paperFolioCount').textContent(),'');
  await sheet.locator('#rsPaperProgress').tap();assert.match(await reader.locator('#paperFolioCount').textContent(),/^\d+%$/);
  await sheet.locator('#rsPaperFolioVisible').tap();
  assert.match(await reader.locator('#paperFolioCount').textContent(),/^01 \/ 02 · \d+%$/);
  await nested.nth(1).locator('summary').tap();
  await nested.nth(2).locator('summary').tap();
  await sheet.locator('#rsPaperBooks').tap();
  await sheet.locator('#rsPaperBooksInk').fill('#254b72');
  assert.equal(await reader.locator('.paper-book-title').first().evaluate(el=>getComputedStyle(el).color),'rgb(37, 75, 114)');
  await sheet.locator('#rsPaperQuoteFont').selectOption('mono');
  assert.match(await reader.locator('.paper-quote').first().evaluate(el=>getComputedStyle(el).fontFamily),/Courier New/);
  assert.doesNotMatch(await activeP().first().evaluate(el=>getComputedStyle(el).fontFamily),/Courier New/);
  await capture('paper-fonts-marker');await nested.nth(2).locator('summary').tap();
  await nested.nth(0).locator('summary').tap();
  await sheet.locator('#rsPaperPageColor').fill('#f4eee2');
  await sheet.locator('#rsPaperBodyInk').fill('#251c20');
  await sheet.locator('#rsPaperAccentInk').fill('#4d2847');
  await sheet.locator('#rsPaperFolioNameInk').fill('#254b72');
  await sheet.locator('#rsPaperFolioCountInk').fill('#256446');
  assert.equal(await reader.locator('#paperFolioName').evaluate(el=>getComputedStyle(el).color),'rgb(37, 75, 114)');
  assert.equal(await reader.locator('#paperFolioCount').evaluate(el=>getComputedStyle(el).color),'rgb(37, 100, 70)');
  assert.equal(await activeP().first().evaluate(el=>getComputedStyle(el).color),'rgb(37, 28, 32)');
  await sheet.locator('#rsPaperBodyInk').fill('#ffffff');
  assert.notEqual(await activeP().first().evaluate(el=>getComputedStyle(el).color),'rgb(255, 255, 255)');
  await sheet.locator('#rsPaperBodyInk').fill('#251c20');
  const wallpaper=p.waitForEvent('filechooser');await sheet.locator('#rsPaperImage').tap();
  await (await wallpaper).setFiles({name:'纸面纹理.png',mimeType:'image/png',buffer:await readFile(new URL('../library/assets/paper-fibres.png',import.meta.url))});
  await reader.locator('.reader-bgimg.has-img').waitFor({state:'attached'});
  await sheet.locator('#rsPaperImageOpacity').fill('25');
  assert.match(await reader.locator('.reader-bgimg').evaluate(el=>getComputedStyle(el,'::after').backgroundColor),/, 0.75\)$/);
  assert.equal(await p.evaluate(()=>localStorage.getItem('maomao_reader_bg_v1')),null,'ordinary mode image not overwritten');
  assert.ok(await p.evaluate(()=>localStorage.getItem('maomao_reader_paper_bg_v1')?.startsWith('data:image/png;')));
  for(const width of [360,375,390,393,412,430,600,768]){
    await p.setViewportSize({width,height:844});
    const max=await nested.first().locator('.rs-row').evaluateAll(rows=>Math.max(...rows.map(row=>row.scrollWidth-row.clientWidth)));
    assert.ok(max<=1,'paper colors overflow at '+width+': '+max);
  }
  await p.setViewportSize({width:390,height:844});
  await capture('paper-color-controls');await dismissPrefs();
  assert.equal(await reader.locator('.reader-head').isVisible(),false);
  assert.equal(await reader.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(244, 238, 226)');
  await capture('reader-paper-custom');
  assert.deepEqual(await activeP().allTextContents(),raw);
  await p.reload();await reader.waitFor();assert.ok(await reader.evaluate(el=>el.classList.contains('paper-edition')));
  await prefs();await sheet.locator('#rsPaperDetails > summary').tap();
  assert.equal(await sheet.locator('#rsPaperLetter').inputValue(),'8');
  assert.equal(await sheet.locator('#rsPaperMargin').inputValue(),'29');
  assert.equal(await sheet.locator('#rsPaperTexture').inputValue(),'65');
  assert.equal(await sheet.locator('#rsPaperQuoteColor').inputValue(),'#753335');
  assert.deepEqual(await nested.evaluateAll(all=>all.map(d=>d.open)),[false,false,false]);
  await nested.nth(0).locator('summary').tap();
  assert.equal(await sheet.locator('#rsPaperImageOpacity').inputValue(),'25');
  assert.equal(await sheet.locator('#rsPaperPageColor').inputValue(),'#f4eee2');
  await sheet.locator('#rsPaperClearImage').tap();
  assert.equal(await p.evaluate(()=>localStorage.getItem('maomao_reader_paper_bg_v1')),null);
  await sheet.locator('#rsPaperResetColors').tap();await nested.nth(0).locator('summary').tap();
  await nested.nth(1).locator('summary').tap();
  assert.equal(await sheet.locator('#rsPaperHeading').inputValue(),'double');
  await sheet.locator('#rsPaperProgress').tap();
  await sheet.locator('#rsPaperHeading').selectOption('line');
  await nested.nth(1).locator('summary').tap();
  await nested.nth(2).locator('summary').tap();
  assert.equal(await sheet.locator('#rsPaperQuoteFont').inputValue(),'mono');
  assert.equal(await sheet.locator('#rsPaperBooks').getAttribute('aria-checked'),'true');
  await sheet.locator('#rsPaperDetails > summary').tap();
  await sheet.locator('[data-bg="3"]').tap();assert.equal(await reader.getAttribute('data-paper-night'),'');
  await sheet.locator('[data-bg="0"]').tap();
  await sheet.locator('[data-mode="smooth"]').tap();await dismissPrefs();
  const turn=p.locator('#paperTurn');
  await p.emulateMedia({reducedMotion:'no-preference'});
  await p.evaluate(()=>{window.editionAnimations=[];const e=document.getElementById('paperTurn'),animate=e.animate;e.animate=function(k,o){editionAnimations.push(o.duration);return animate.call(this,k,o);};});
  await p.locator('#readerBody').click({position:{x:120,y:100}});
  await p.locator('#ctrlNext').tap();
  await p.waitForFunction(()=>document.getElementById('paperFolioCount').textContent==='02 / 02');
  assert.deepEqual(await p.evaluate(()=>editionAnimations),[220]);
  await p.waitForFunction(()=>document.getElementById('paperTurn').getAnimations().length===0);
  await p.emulateMedia({reducedMotion:'reduce'});
  await p.locator('#ctrlPrev').tap();await p.waitForFunction(()=>document.getElementById('paperFolioCount').textContent==='01 / 02');
  assert.deepEqual(await p.evaluate(()=>editionAnimations),[220]);
  await prefs();await sheet.locator('[data-mode="curl"]').tap();await dismissPrefs();
  await p.emulateMedia({reducedMotion:'no-preference'});
  await p.evaluate(()=>{window.realFolds=[];const original=Element.prototype.animate;Element.prototype.animate=function(frames,opts){if(this.classList.contains('reader-page-sheet'))realFolds.push({frames,content:!!this.querySelector('.reader-paragraph')});return original.call(this,frames,opts);};});
  const start=await p.evaluate(()=>({top:document.getElementById('readerBody').scrollTop,chapter:document.getElementById('ctrlPage').textContent}));
  await p.locator('#readerBody').click({position:{x:(await p.locator('#readerBody').boundingBox()).width-8,y:120}});
  await p.waitForFunction(()=>window.realFolds.length===1);
  const foldMotion=(await p.evaluate(()=>window.realFolds))[0];assert.equal(foldMotion.content,true);assert.match(JSON.stringify(foldMotion.frames),/rotateY/);
  await p.waitForFunction(()=>document.getElementById('readerPageMotion').hidden&&document.getElementById('readerPageMotion').childElementCount===0);
  const moved=await p.evaluate(()=>({top:document.getElementById('readerBody').scrollTop,chapter:document.getElementById('ctrlPage').textContent}));
  assert.ok(start.top!==moved.top||start.chapter!==moved.chapter,'actual page advances');
  await p.emulateMedia({reducedMotion:'reduce'});
  await p.locator('#readerBody').click({position:{x:8,y:120}});
  assert.equal(await p.evaluate(()=>window.realFolds.length),1,'reduced motion skips fold animation');
  await prefs();await sheet.locator('[data-mode="smooth"]').tap();await dismissPrefs();
  await prefs();await sheet.getByRole('switch',{name:'实体书',exact:true}).tap();await dismissPrefs();
  assert.equal(await reader.locator('.paper-quote').count(),0);
  assert.deepEqual(await activeP().allTextContents(),raw);
  await p.locator('#readerBack').tap();
  await tab('settings').tap();const canned=[];
  p.on('dialog',async d=>{assert.match(d.message(),/移除所有导入的书籍/);canned.push(d.message());if(canned.length===1)await d.dismiss();else await d.accept();});
  await p.locator('#clearRow').tap();await tab('shelf').tap();await entry.waitFor();
  await tab('settings').tap();await p.locator('#clearRow').tap();
  await tab('shelf').tap();await entry.waitFor({state:'hidden'});
  assert.equal(canned.length,2);
  await tab('settings').tap();await view.waitFor();
  console.log('PASS desktop Reading entry, settings type styles 8 widths, background/font size reload persistence, native file chooser/import, clear cancellation and confirmation, tabs; paper typography/actual chapter numbers, native pagination, calm-motion rules, saved opt-in and folded controls; raw text unchanged.');
 }
}finally{await browser.close();await server.close();}
