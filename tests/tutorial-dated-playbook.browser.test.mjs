import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

for (const [name, engine] of [['chromium', chromium], ['webkit', webkit]]) {
  test('dated release notices and separate playbooks on the real tutorial page: '+name, {timeout:120000}, async () => {
    const server = await startPwaBuiltServer();
    let browser;
    try {
      browser = await engine.launch(name==='chromium'?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}:{});
      const ctx = await browser.newContext({...devices[name==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
      await ctx.route('**/*',r=>{const u=new URL(r.request().url());return u.origin!==server.origin?r.abort():u.pathname.startsWith('/api/')?r.fulfill({json:{ok:false}}):r.continue()});
      const page=await ctx.newPage(),url=server.origin+'/tutorial/tutorial-v19-guide-v4.html';
      const errors=[];page.on('pageerror',e=>errors.push(e.message));
      await page.goto(url);
      const log=page.locator('#view-log');
      await page.locator('#menuList button[data-target="log"]').click();
      await log.waitFor({state:'visible'});
      const titles=await log.locator('.acc-title').allTextContents();
      const dated=titles.map(t=>t.match(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/)?.[0]).filter(Boolean);
      assert.equal(dated.length,48);
      assert.deepEqual(dated,[...dated].sort().reverse());
      assert.ok(titles[0].startsWith('2026-12-26 07:41'));
      assert.ok(titles[1].startsWith('2026-12-26 05:32'));
      assert.ok(titles.slice(2,5).every(t=>t.startsWith('2026-12-26 04:28')));
      assert.ok(titles[5].startsWith('2026-12-26 03:17'));
      assert.ok(titles[6].startsWith('2026-12-26 00:33'));
      assert.ok(titles.slice(7,10).every(t=>t.startsWith('2026-12-25 19:59')));
      assert.ok(titles.some(t=>t.startsWith('历史记录')));
      const btn=log.getByRole('button',{name:/2026-12-25 19:59.*记忆空间/});
      await btn.click();
      await log.locator('.acc-item.active .step-text').waitFor({state:'visible'});
      assert.match(await log.locator('.acc-item.active .step-text').textContent(),/北京时间/);
      const second=log.getByRole('button',{name:/2026-12-25 19:59.*情侣空间/});
      await second.click();
      assert.equal(await btn.getAttribute('aria-expanded'),'false');
      assert.equal(await second.getAttribute('aria-expanded'),'true');
      await second.click();
      assert.equal(await second.getAttribute('aria-expanded'),'false');
      await page.locator('#searchBtn').click();
      await page.locator('#query').fill('修正旧回忆的人称');
      await page.locator('#searchResults button').filter({hasText:'记忆空间 · 修正旧回忆的人称'}).filter({hasNotText:'2026-12-25'}).click();
      const active=page.locator('#view-memory .acc-item.active');
      await active.locator('.step-text').waitFor({state:'visible'});
      assert.match(await active.locator('.step-text').textContent(),/查看／恢复修改前原文/);
      assert.match(await active.locator('a').getAttribute('href'),/memory-space/);
      // Previously published topic IDs still open their own instruction.
      await page.goto(url+'?topic=beta-memory-episodes');
      await page.locator('#view-memory .acc-item.active .step-text').waitFor({state:'visible'});
      assert.match(await page.locator('#view-memory .acc-item.active .step-text').textContent(),/INDEX/);
      await page.goto(url+'?topic=beta-couple-archive-1225');
      const guide=page.locator('#view-apps .acc-item.active');
      await guide.locator('.step-text').waitFor({state:'visible'});
      assert.match(await guide.locator('.step-text').textContent(),/SAVE WHISPER/);
      assert.match(await guide.locator('.step-text').textContent(),/不会发到聊天/);
      await page.goto(url+'?topic=beta-encounter-persona-expansion-1226');
      const encounter=page.locator('#view-character .acc-item.active .step-text');
      await encounter.waitFor({state:'visible'});assert.match(await encounter.textContent(),/架空古代.*修仙仙侠/);assert.match(await encounter.textContent(),/确认后才使用/);
      await page.goto(url+'?topic=beta-chat-human-detail-1226');
      const human=page.locator('#view-chat .acc-item.active .step-text');
      await human.waitFor({state:'visible'});assert.match(await human.textContent(),/角色虚构内心独白/);assert.match(await human.textContent(),/不是每次强制触发/);
      await page.goto(url+'?topic=beta-chat-time-group-notify-1226');
      await human.waitFor({state:'visible'});assert.match(await human.textContent(),/60 字以内/);assert.match(await human.textContent(),/不会停止正常收发/);
      await page.goto(url+'?topic=beta-workbench-candy-glass-reset-1226');
      const glass=page.locator('#view-settings .acc-item.active .step-text');
      await glass.waitFor({state:'visible'});assert.match(await glass.textContent(),/糖雾双线/);assert.match(await glass.textContent(),/已保存作品/);
      await page.goto(url+'?topic=beta-reader-paper-local-font-1223');
      await guide.locator('.step-text').waitFor({state:'visible'});
      assert.match(await guide.locator('.step-text').textContent(),/TTF、OTF 或 WOFF2/);
      assert.match(await guide.locator('.step-text').textContent(),/实体书默认关闭/);
      for(const width of [360,375,390,393,412,430,600,768]){
        await page.setViewportSize({width,height:width>=600?960:844});
        const bounds=await page.evaluate(()=>{const p=document.querySelector('.phone'),v=document.querySelector('.page-view.active'),r=p.getBoundingClientRect();return {vw:innerWidth,doc:document.documentElement.scrollWidth,view:v.clientWidth,scroll:v.scrollWidth,left:r.left,right:r.right}});
        assert.ok(bounds.doc<=width+1 && bounds.scroll<=bounds.view+1 && bounds.left>=-1 && bounds.right<=width+1,JSON.stringify(bounds));
        await guide.scrollIntoViewIfNeeded();
        assert.ok(await guide.locator('.step-text').isVisible());
      }
      assert.deepEqual(errors,[]);
      await ctx.close();
    } finally {if(browser)await browser.close();await server.close();}
  });
}
