import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const server = await startPwaBuiltServer();
const runs = [
  ['chromium',chromium,process.env.CHROMIUM_PATH],
  ['webkit',webkit,process.env.WEBKIT_PATH],
].filter(([name]) => !process.env.BROWSER_ENGINE || process.env.BROWSER_ENGINE===name);
try {
  for (const [name, engine, executablePath] of runs) {
    const browser = await engine.launch({executablePath:executablePath||undefined});
    try {
      for (const width of [375,411,600]) {
        const context=await browser.newContext({viewport:{width,height:818},isMobile:true,hasTouch:true, reducedMotion:'reduce'});
        await context.route('**/*',route=>route.request().url().startsWith(server.origin)?route.continue():route.abort());
        await context.addInitScript(() => {
          localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'envelope-fixture', name:'测试角色'}]));
        });
        const page=await context.newPage();
        const go = path => page.goto(server.origin+path);
        await go('/cafe/cafe.html');
        await page.locator('.cafe-nav [data-tab="menu"]').tap();
        const nav=()=>page.evaluate(()=>({bottom:document.querySelector('.cafe-nav').getBoundingClientRect().bottom,viewport:window.visualViewport.height}));
        // Browser chrome may report a previously smaller visual viewport; the fixed nav is
        // already anchored to the current containing viewport. Do not subtract twice.
        await page.evaluate(()=>document.documentElement.style.setProperty('--mao-viewport-height','650px'));
        const cafe=await nav(); console.log(name,width,'cafe',cafe);
        assert.ok(Math.abs(cafe.bottom-cafe.viewport)<2,'cafe bottom nav anchors to viewport despite stale measurement');
        await page.evaluate(()=>{
          const vv=visualViewport, original=vv.height;let mocked=original;
          Object.defineProperty(vv,'height',{get:()=>mocked,configurable:true});
          mocked=680; vv.dispatchEvent(new Event('resize'));
        });
        await page.waitForFunction(()=>Math.abs(document.querySelector('.cafe-nav').getBoundingClientRect().bottom-680)<2);
        await page.evaluate(()=>{delete visualViewport.height;visualViewport.dispatchEvent(new Event('resize'));});
        await page.waitForFunction(()=>Math.abs(document.querySelector('.cafe-nav').getBoundingClientRect().bottom-visualViewport.height)<2);
        await go('/games/games.html');
        await page.locator('.spotlight[data-game="detective"]').tap();
        await page.locator('[data-open-case="0"]').tap();
        await page.locator('#immRoot').waitFor();
        const game=await page.evaluate(()=>({height:document.querySelector('#immRoot').clientHeight,viewport:window.visualViewport.height,scroll:document.querySelector('#immRoot').scrollHeight}));
        console.log(name,width,'game',game);
        assert.ok(game.height>=game.viewport-2,'case fills viewport');
        await page.locator('#immRoot [data-act="enter"]').tap();
        await page.locator('#immRoot [data-hot="0"]').waitFor(); // scene entered via actual button
        await page.locator('#immRoot [data-act="back-step"]').tap();
        await page.locator('#immRoot [data-act="back-archive"]').tap();
        await page.locator('[data-open-case="0"]').waitFor(); // immersive exit restores archive
        await go('/envelope/envelope.html?id=envelope-fixture');
        await page.locator('#writeButton').tap();
        await page.locator('#letterTitle').fill('回归信件');
        await page.locator('#letterContent').fill('第一段。\n'+'长正文。\n'.repeat(140)+'结束。');
        await page.locator('#sendLetterButton').tap();
        await page.locator('[data-is-draft="0"]').first().tap();
        await page.locator('#detailEnvelope').tap();
        await page.locator('#detailEnvelope[aria-disabled="false"]').waitFor({state:'attached'});
        const letter=await page.evaluate(()=>{const el=document.querySelector('#detailMain');const before=el.scrollTop;el.scrollTop=500;return {before,after:el.scrollTop,height:el.clientHeight,scroll:el.scrollHeight};});
        console.log(name,width,'letter',letter);
        assert.ok(letter.after>letter.before+100,'opened letter scroll container can reach long content');
        await page.locator('#detailEdit').tap();
        assert.equal(await page.locator('#detailView').isVisible(),false,'inactive detail view cannot cover compose header');
        const header=await page.evaluate(()=>{const rect=sel=>document.querySelector(sel).getBoundingClientRect();return {back:rect('#composeBack').right,titleLeft:rect('#composeTopTitle').left,titleRight:rect('#composeTopTitle').right,action:rect('#composeCancel').left,headerBottom:rect('#composeView .topbar').bottom,mainTop:rect('#composeView .form-main').top};});
        console.log(name,width,'header',header);
        assert.ok(header.back<=header.titleLeft&&header.titleRight<=header.action&&header.headerBottom<=header.mainTop+1,'compose header controls do not overlap main');
        await go('/library/library.html#shelf');
        const paragraphs=['第一段结束。','第二段结束。','1','第三段开头。'];
        await page.locator('#importFile').setInputFiles({name:'内测短篇.txt',mimeType:'text/plain',buffer:Buffer.from(paragraphs.join('\n'))});
        await page.locator('#importDialog.is-open').waitFor();
        assert.match(await page.locator('#importSummary').textContent(),/4 个段落/);
        await page.locator('#confirmBookImport').tap();
        await page.locator('#shelfGrid .book-card').filter({hasText:'内测短篇'}).tap();
        await page.locator('#readerView[aria-hidden=false]').waitFor();
        assert.deepEqual(await page.locator('#readerBody .reader-paragraph').allTextContents(),paragraphs);
        const gaps=await page.locator('#readerBody .paragraph-block').evaluateAll(blocks=>blocks.slice(1).map((b,i)=>b.getBoundingClientRect().top-blocks[i].getBoundingClientRect().bottom));
        assert.ok(gaps.every(g=>g>0),'rendered paragraph spacing is visible');
        await go('/wallet/takeout.html');
        await page.locator('#viewShops .shop-card').first().tap();
        await page.locator('#viewDishes .back-btn').tap();
        await page.locator('#viewShops.active').waitFor();
        // Direct page launch (fresh page has no same-app history)
        const direct=await context.newPage();
        await direct.goto(server.origin+'/wallet/takeout.html');
        await direct.locator('#viewShops .back-btn').tap();
        await direct.waitForURL(/\/index\.html$/);
        await context.close();
      }
    } finally {await browser.close();}
  }
} finally {await server.close();}
