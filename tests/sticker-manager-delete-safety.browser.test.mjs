import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

for (const [name, engine] of [['chromium',chromium],['webkit',webkit]]) {
  test('real sticker manager commits index before orphan cleanup: '+name,{timeout:90000},async()=>{
    const server=await startPwaBuiltServer(); let browser,ctx;
    try {
      browser=await engine.launch(name==='chromium'?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}:{});
      ctx=await browser.newContext({...devices[name==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
      await ctx.route('**/*',r=>new URL(r.request().url()).origin===server.origin?r.continue():r.abort());
      // Actual Storage and media store; intercept only the specific index write
      // to model quota failure or a silent storage failure.
      await ctx.addInitScript(()=>{
        const set=Storage.prototype.setItem;
        window.__stickerFixtureWriteFailure='';
        Storage.prototype.setItem=function(k,v){
          if(k==='sticker_libraries'){
            if(window.__stickerFixtureWriteFailure==='throw')throw new DOMException('synthetic quota','QuotaExceededError');
            if(window.__stickerFixtureWriteFailure==='silent')return;
          }
          return set.call(this,k,v);
        };
      });
      const page=await ctx.newPage();page.setDefaultTimeout(12000);
      const dialogs=[];page.on('dialog',async d=>{dialogs.push(d.message());await d.accept()});
      const url=server.origin+'/chat/sticker/sticker-manager.html';
      await page.goto(url,{waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>typeof window.MAOMAOWallpaperStore?.saveByKey==='function');
      await page.evaluate(async()=>{
        const c=document.createElement('canvas');c.width=c.height=10;const x=c.getContext('2d');x.fillStyle='#abc';x.fillRect(0,0,10,10);const png=c.toDataURL();
        await MAOMAOWallpaperStore.saveByKey('sticker_media_own',png);
        await MAOMAOWallpaperStore.saveByKey('sticker_media_shared',png);
        const shared={id:'shared',mediaKey:'sticker_media_shared',desc:'共享'};
        localStorage.setItem('sticker_libraries',JSON.stringify([{id:'a',name:'原始库',stickers:[{id:'own',mediaKey:'sticker_media_own',desc:'独立'},shared]},{id:'b',name:'其他库',stickers:[shared]}]));
      });
      await page.reload({waitUntil:'domcontentloaded'});
      await page.getByText('原始库',{exact:true}).click();
      const lib=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('sticker_libraries')));
      const media=k=>page.evaluate(k=>MAOMAOWallpaperStore.getByKey(k),k);
      const original=await lib(), ownData=await media('sticker_media_own'), sharedData=await media('sticker_media_shared');
      assert.ok(ownData&&sharedData);
      await page.evaluate(()=>{window.__stickerFixtureWriteFailure='silent'});
      await page.locator('.sticker-cell').filter({hasText:'独立'}).locator('.sticker-del').click();
      await page.waitForFunction(()=>document.querySelectorAll('.sticker-cell').length===2);
      assert.deepEqual(await lib(),original);assert.equal(await media('sticker_media_own'),ownData);assert.ok(dialogs.some(m=>m.includes('索引保存失败')));
      await page.evaluate(()=>{
        window.__stickerFixtureWriteFailure='';const original=window.confirm;
        // Simulate a committed write between rendering and confirming. The
        // unrelated updated library must not be overwritten by stale UI data.
        window.confirm=function(msg){const r=original.call(window,msg);const libs=JSON.parse(localStorage.getItem('sticker_libraries'));libs.find(l=>l.id==='b').name='其他库已更新';localStorage.setItem('sticker_libraries',JSON.stringify(libs));window.confirm=original;return r;};
      });
      await page.locator('.sticker-cell').filter({hasText:'独立'}).locator('.sticker-del').click();
      await page.waitForFunction(async()=>!(await MAOMAOWallpaperStore.getByKey('sticker_media_own')));
      assert.equal((await lib())[0].stickers.length,1);assert.equal((await lib())[1].name,'其他库已更新');assert.equal(await media('sticker_media_shared'),sharedData);
      await page.locator('#backBtn').click();
      await page.locator('.lib-row').filter({hasText:'原始库'}).waitFor();
      assert.equal(page.url(),url,'return from library detail must stay in manager');
      await page.evaluate(()=>{window.__stickerFixtureWriteFailure='throw'});
      await page.locator('.lib-row').filter({hasText:'原始库'}).locator('.lib-del').click();
      assert.equal((await lib()).length,2);assert.equal(await media('sticker_media_shared'),sharedData);
      await page.evaluate(()=>{window.__stickerFixtureWriteFailure=''});
      await page.locator('.lib-row').filter({hasText:'原始库'}).locator('.lib-del').click();
      await page.waitForFunction(()=>JSON.parse(localStorage.getItem('sticker_libraries')).length===1);
      assert.equal((await lib())[0].name,'其他库已更新');assert.equal(await media('sticker_media_shared'),sharedData);
      await page.reload({waitUntil:'domcontentloaded'});await page.getByText('其他库已更新',{exact:true}).waitFor();
      assert.equal(await media('sticker_media_shared'),sharedData);assert.equal(await media('sticker_media_own'),'');
    }finally{await ctx?.close();await browser?.close();await server.close();}
  });
}
