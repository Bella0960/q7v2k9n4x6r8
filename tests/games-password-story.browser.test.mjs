import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium,webkit} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
import {installLifeFixture} from './life-browser-scope.mjs';

for(const [name,engine] of [['chromium',chromium],['webkit',webkit]])test(name+' password lengths and actual created story choices',{timeout:120000},async()=>{
  const server=await startPwaBuiltServer();let browser;
  try{
    browser=await engine.launch();
    for(const width of [390,820]){
      const ctx=await browser.newContext({viewport:{width,height:width>500?1180:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
      await ctx.route('**/*',r=>new URL(r.request().url()).origin===server.origin?r.continue():r.abort());
      await installLifeFixture(ctx);
      await ctx.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-TEST0000000001',role:'user',status:'active'}}}));
      const page=await ctx.newPage();
      await page.addInitScript(()=>{
        localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'game-role',name:'测试角色',affection:80}]));
        Math.random=()=>0.999999;
        localStorage.setItem('maomao_code_len','42');
      });
      await page.goto(server.origin+'/games/games.html');
      await page.locator('[data-game="code"]').tap();
      assert.equal(await page.locator('#codeInput').getAttribute('maxlength'),'3','invalid persisted difficulty falls back to 3');
      for(const [len,secret] of [[3,'012'],[4,'0123'],[5,'01234']]){
        await page.locator('[data-code-len="'+len+'"]').tap();
        const submit=page.locator('#submitCode'),input=page.locator('#codeInput'),feedback=page.locator('#codeFeedback');
        await input.fill(secret.slice(0,-1));await submit.tap();
        assert.match(await feedback.innerText(),new RegExp('恰好'+len+'位'));
        assert.equal(await page.locator('#codeUsed').innerText(),'0');
        await input.fill('0'.repeat(len));await submit.tap();
        assert.match(await feedback.innerText(),/不能重复/);
        assert.equal(await page.locator('#codeUsed').innerText(),'0');
        await input.fill(secret.slice(0,-1)+'9');await submit.tap();
        assert.match(await feedback.innerText(),new RegExp('位置正确 '+(len-1)+' 位'));
        assert.equal(await submit.isDisabled(),false);
        await input.fill(secret);await submit.tap();
        assert.match(await feedback.innerText(),/破解成功/);
        assert.equal(await submit.isDisabled(),true);
      }
      const story=await ctx.newPage();
      const messages=[];
      story.on('dialog',async d=>{messages.push(d.message());await d.accept();});
      await story.goto(server.origin+'/games/story-create.html');
      assert.deepEqual(await story.locator('#choices1 .chNext option').evaluateAll(es=>es.map(e=>e.value)),['1','2']);
      await story.locator('#f_title').fill('测试双幕');
      await story.locator('#scText1').fill('第一幕');
      await story.locator('#scText2').fill('第二幕已到达');
      await story.locator('#choices1 .chText').fill('走进第二幕');
      await story.locator('#choices1 .chNext').selectOption('2');
      let target='2';
      if(width>500){
        await story.locator('#scene2 .scene-head button').tap();
        assert.equal(await story.locator('#choices1 .chNext').inputValue(),'','deleted destination cannot silently retarget');
        await story.getByRole('button',{name:'保存剧本'}).tap();
        await story.waitForFunction(()=>location.pathname.endsWith('/story-create.html'));
        assert.ok(messages.some(m=>m.includes('重新选择跳转目标')));
        await story.getByRole('button',{name:'添加一个场景'}).tap();
        assert.deepEqual(await story.locator('#sceneList .scene-card').evaluateAll(es=>es.map(e=>e.id)),['scene1','scene3']);
        assert.equal(await story.locator('#scene3 .scene-head span').innerText(),'场景 2');
        assert.deepEqual(await story.locator('#choices1 .chNext option').evaluateAll(es=>es.map(e=>e.value)),['','1','3']);
        target='3';
        await story.locator('#scText3').fill('第二幕已到达');
        await story.locator('#choices1 .chNext').selectOption(target);
      }
      await story.getByRole('button',{name:'保存剧本'}).tap();
      await story.waitForURL('**/games/story.html');
      assert.equal(await story.evaluate(()=>Object.values(JSON.parse(localStorage.getItem('maomao_story_custom')||'{}')).find(b=>b.meta.title==='测试双幕')?.scenes?.myScene1?.choices?.[0]?.next),'myScene'+target);
      await story.locator('.book-card').filter({hasText:'测试双幕'}).tap();
      if(await story.locator('#nameModal').isVisible()){
        await story.locator('#nameInput').fill('测试玩家');
        // use the actual name-confirm handler, not set internal scene state
        await story.locator('#nameModal button').filter({hasText:/确认|开始|确定/}).first().tap();
      }
      await story.locator('.choice-btn').filter({hasText:'走进第二幕'}).waitFor({state:'visible'});
      await story.locator('.choice-btn').filter({hasText:'走进第二幕'}).tap();
      await story.waitForFunction(()=>document.getElementById('dialogText')?.textContent.includes('第二幕已到达'));
      await ctx.close();
    }
  }finally{await browser?.close();await server.close()}
});
