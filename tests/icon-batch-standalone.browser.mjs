import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
const fixture=await startPwaBuiltServer({root:process.env.DIST||'dist'});
const engine=process.env.ENGINE==='webkit'?webkit:chromium;
const browser=await engine.launch(process.env.ENGINE==='webkit'?{}:{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
try{
 const context=await browser.newContext({...devices[process.env.ENGINE==='webkit'?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
 const page=await context.newPage();
 if(process.env.NO_IO==='1')await page.addInitScript(()=>{window.IntersectionObserver=undefined;});
 await page.route('**/shared/js/wallpaper-store.js*',async route=>{
   const response=await route.fetch();
   const body=await response.text();
   await route.fulfill({response,body:body+`
    (function(){
      const store=window.MAOMAOWallpaperStore,read=store.getByKey,presence=store.getExistingKeys,batch=store.saveDesktopIconBatch;
      window.__iconReads=[];window.__iconPresence=[];window.__iconBatchWrites=0;store.saveDesktopIconBatch=function(entries){window.__iconBatchWrites++;return batch(entries);};
      function observe(reading){return function(key){
        window.__iconReads.push(key);
        if(window.__holdIconRead===key){
          window.__holdIconRead=null;
          return reading(key).then(value=>new Promise(resolve=>{window.__releaseIconRead=()=>resolve(value);}));
        }
        return reading(key);
      };}
      store.getByKey=observe(read);
      if(store.getDesktopIcon)store.getDesktopIcon=observe(store.getDesktopIcon);
      store.getExistingKeys=function(keys){window.__iconPresence.push(keys);return presence(keys);};
    })();
   `});
 });
 await page.goto(fixture.origin+'/settings/icon-settings.html');
 const chatPreview=page.locator('.icon-preview[data-id="app_chat"]');
 await chatPreview.waitFor({state:'attached'});
 assert.equal(await page.locator('.icon-preview[data-id="app_beauty"]').count(),0,'merged legacy icon no longer appears');
 assert.equal(await page.locator('.icon-preview[data-id="app_theme_studio"]').count(),1,'new workbench icon exists');
 await page.waitForFunction(()=>window.__iconReads.some(key=>key.startsWith('home_icon_img_')));
 const first=await page.evaluate(()=>{
   const root=document.querySelector('.content').getBoundingClientRect();
   const previews=[...document.querySelectorAll('.icon-preview')];
   return {count:previews.length,reads:window.__iconReads.filter(k=>k.startsWith('home_icon_img_')),presence:window.__iconPresence.length,
     visible:previews.filter(e=>{const r=e.getBoundingClientRect();return r.bottom>Math.max(0,root.top)&&r.top<Math.min(innerHeight,root.bottom)&&r.right>Math.max(0,root.left)&&r.left<Math.min(innerWidth,root.right);}).map(e=>'home_icon_img_'+e.dataset.id)};
 });
 assert.ok(first.reads.every(key=>first.visible.includes(key)),'every initial icon read must intersect the actual scroll viewport');
 assert.ok(first.reads.length>0&&first.reads.length<first.count,'initial image reads must be viewport bounded');
 assert.equal(first.reads.includes('home_icon_img_app_chat'),false,'offscreen chat icon must not read');
 assert.equal(first.presence,0,'offscreen preset label must not scan metadata');
 console.log('initial read count',first.reads.length,'of',first.count);
 const png=await page.evaluate(()=>{
  const c=document.createElement('canvas');c.width=512;c.height=128;
  const ctx=c.getContext('2d');ctx.fillStyle='#e21c40';ctx.fillRect(0,0,512,128);
  return c.toDataURL('image/png').split(',')[1];
 });
 const file=(name,data=png)=>({name,mimeType:'image/png',buffer:Buffer.from(data,'base64')});
 const read=id=>page.evaluate(id=>MAOMAOWallpaperStore.getByKey('home_icon_img_'+id),id);
 const wallet=await page.evaluate(async png=>{const v='data:image/png;base64,'+png;await MAOMAOWallpaperStore.saveByKey('home_icon_img_app_wallet',v); return v;},png);
 const legacy=await page.evaluate(async png=>{const v='data:image/png;base64,'+png;await MAOMAOWallpaperStore.saveByKey('home_icon_img_app_beauty',v);return v;},png);
 const picker=page.locator('#iconBatchFiles'),confirm=page.locator('#iconBatchConfirm');
 await picker.setInputFiles([file('app_chat.png'),file('音乐.png'),file('untitled.png')]);
 await page.locator('#iconBatchPanel').waitFor();
 assert.equal(await page.locator('#iconBatchRows select').nth(0).inputValue(),'app_chat');
 assert.equal(await page.locator('#iconBatchRows select').nth(1).inputValue(),'app_music');
 assert.equal(await confirm.isDisabled(),true);
 await page.locator('#iconBatchRows select').nth(2).selectOption('app_chat');
 assert.equal(await confirm.isDisabled(),true);
 await page.locator('#iconBatchRows select').nth(2).selectOption('app_wallet');
 assert.equal(await confirm.isEnabled(),true);
 assert.equal(await read('app_chat'),'');
 await page.locator('#iconBatchCancel').click();
 assert.equal(await read('app_wallet'),wallet);
 assert.equal(await read('app_chat'),'');
 await picker.setInputFiles([file('app_chat.png'),file('音乐.png')]);
 await page.waitForFunction(()=>!document.querySelector('#iconBatchConfirm').disabled);
 await confirm.click();
 await page.waitForFunction(()=>document.querySelector('#iconBatchFeedback').textContent.includes('成功导入 2'));
 const chat=await read('app_chat'),music=await read('app_music');
 assert.match(chat,/^data:image\/jpeg;base64,/);assert.match(music,/^data:image\/jpeg;base64,/);
 assert.equal(await read('app_wallet'),wallet);
 for(const id of ['app_chat','app_music']){
  const preview=page.locator('.icon-preview[data-id="'+id+'"]');
  const row=page.locator('.icon-row').filter({has:preview});
  assert.equal(await row.locator('.icon-state').textContent(),'已自定义','all batch states immediately update');
  await preview.scrollIntoViewIfNeeded();
  await page.waitForFunction(id=>document.querySelector('.icon-preview[data-id="'+id+'"]')?.style.backgroundImage.includes('data:image/jpeg'),id);
 }
 const size=await page.evaluate(async data=>{const img=new Image();img.src=data;await img.decode();return [img.naturalWidth,img.naturalHeight];},chat);
 assert.deepEqual(size,[256,64]);
 // Leaving viewport releases custom image. Lifecycle suspension releases all
 // loaded images and performs no additional reads until foreground resumes.
 await chatPreview.scrollIntoViewIfNeeded();
 await page.waitForFunction(()=>document.querySelector('.icon-preview[data-id="app_chat"]')?.style.backgroundImage.includes('data:image/jpeg'));
 await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide')));
 assert.equal(await chatPreview.evaluate(e=>e.style.backgroundImage),'');
 const suspended=await page.evaluate(()=>window.__iconReads.length);
 await page.locator('.icon-preview[data-id="app_music"]').scrollIntoViewIfNeeded();
 await page.waitForTimeout(150);
 assert.equal(await page.evaluate(()=>window.__iconReads.length),suspended);
 await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow')));
 await page.waitForFunction(()=>document.querySelector('.icon-preview[data-id="app_music"]')?.style.backgroundImage.includes('data:image/jpeg'));
 assert.equal(await chatPreview.evaluate(e=>e.style.backgroundImage),'');
 await page.reload();
 await chatPreview.scrollIntoViewIfNeeded();
 await page.waitForFunction(()=>document.querySelector('.icon-preview[data-id="app_chat"]')?.style.backgroundImage.includes('data:image/jpeg'));
 assert.equal(await read('app_chat'),chat);
 // A corrupt second file cannot result in a partial first write.
 await page.locator('.content').evaluate(el=>el.scrollTop=0);
 await picker.setInputFiles([file('app_wallet.png'),file('app_music.png','AAAAAAAAAAAAAAAA')]);
 await page.waitForFunction(()=>!document.querySelector('#iconBatchConfirm').disabled);
 await confirm.click();
 await page.waitForFunction(()=>document.querySelector('#iconBatchFeedback').textContent.includes('未修改'));
 assert.equal(await read('app_wallet'),wallet);assert.equal(await read('app_music'),music);
 // Explicit save of a complete icon set still reads the true whole inventory.
 await page.locator('#iconPresetNameInput').fill('真实套装');
 await page.locator('#saveIconPresetBtn').click();
 await page.waitForFunction(()=>document.querySelector('#iconPresetFeedback').textContent.includes('已保存'));
 const preset=await page.evaluate(()=>JSON.parse(localStorage.getItem('home_icon_presets_v1')).find(p=>p.name==='真实套装'));
 for(const id of ['app_chat','app_music','app_wallet'])assert.ok(preset.appIds.includes(id),'saved set includes offscreen icon '+id);
 await page.locator('.content').evaluate(el=>el.scrollTop=0);
 await page.waitForFunction(()=>!document.querySelector('.icon-preview[data-id="app_chat"]')?.style.backgroundImage);
 await page.evaluate(()=>window.__holdIconRead='home_icon_img_app_chat');
 await chatPreview.scrollIntoViewIfNeeded();
 await page.waitForFunction(()=>typeof window.__releaseIconRead==='function');
 await page.locator('.icon-row').filter({has:chatPreview}).locator('[data-act="restore"]').click();
 await page.waitForFunction(async()=>!(await MAOMAOWallpaperStore.getByKey('home_icon_img_app_chat')));
 await page.evaluate(()=>window.__releaseIconRead());
 await page.waitForTimeout(150);
 assert.equal(await chatPreview.evaluate(e=>e.style.backgroundImage),'');
 assert.ok(await chatPreview.locator('svg').count(),'real single restore returns default SVG');
 assert.equal(await read('app_music'),music);
 await page.locator('#currentIconPresetName').scrollIntoViewIfNeeded();
 await page.waitForFunction(()=>document.querySelector('#currentIconPresetName').textContent==='自定义图标');
 assert.ok(await page.evaluate(()=>window.__iconPresence.length>0),'preset label uses metadata only');
 await page.locator('#iconPresetList').getByRole('button',{name:'应用'}).click();
 await page.waitForFunction(()=>document.querySelector('#iconPresetFeedback').textContent.includes('已切换'));
 assert.equal(await read('app_chat'),chat);
 // One real picker interaction assigns at least thirty actual desktop app icons.
 const many=await page.evaluate(()=>[...document.querySelectorAll('.icon-preview[data-id]')].map(x=>x.dataset.id).filter(id=>id!=='app_wallet').slice(0,30));assert.equal(many.length,30,'real inventory supports 30+ icons');
 const beforeWallet=await read('app_wallet');await page.evaluate(()=>{window.__iconBatchWrites=0;document.querySelector('.content').scrollTop=0});
 await picker.setInputFiles(many.map(id=>file(id+'.png')));await page.waitForFunction(()=>!document.querySelector('#iconBatchConfirm').disabled);await confirm.click();await page.waitForFunction(()=>document.querySelector('#iconBatchFeedback').textContent.includes('成功导入 30'),{},{timeout:60000});
 assert.equal(await page.evaluate(()=>window.__iconBatchWrites),1,'thirty files in one atomic commit');assert.equal(await read('app_wallet'),beforeWallet,'unselected app preserved in large batch');
 const large=await page.evaluate(async ids=>{let out=[];for(const id of ids)out.push(!!(await MAOMAOWallpaperStore.getByKey('home_icon_img_'+id)));return out;},many);assert.ok(large.every(Boolean));
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),true);
 assert.equal(await read('app_beauty'),legacy,'old hidden icon bytes must remain unchanged after bulk/apply/restore operations');
 console.log('Standalone batch icons: match/review/duplicate/cancel/atomic persist/corrupt rollback/individual restore passed');
 await context.close();
} finally {await browser.close();await fixture.close();}
