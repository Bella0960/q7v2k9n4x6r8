// Verify real group pin preference through the primary R21 menu and home list.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

test('group pin uses formal home ordering, honors legacy and explicit false, without hidden chat refresh', { timeout: 120000 }, async () => {
  const server = await startPwaBuiltServer({root:'dist'});
  try {
    for (const engine of [chromium,webkit]) {
      const browser = await engine.launch({headless:true});
      try {
        const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block',reducedMotion:'reduce'});
        await context.route('**/*',r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
        await context.addInitScript(()=>{
          if(localStorage.getItem('__groupPinSeed'))return;
          localStorage.setItem('__groupPinSeed','1');
          const role={id:'role_pin',name:'测试角色'};
          const group={id:'group_pin',name:'测试群',groupName:'测试群',type:'group',ownerId:'__user',userMembership:'joined',members:[{...role,type:'character'}],settings:{}};
          localStorage.setItem('myProfile',JSON.stringify({nickname:'本人'}));
          localStorage.setItem('ai_custom_characters',JSON.stringify([role]));
          localStorage.setItem('phone_groups',JSON.stringify([group]));
          localStorage.setItem('v21_group_settings_group_pin',JSON.stringify({pinned:true}));
          localStorage.setItem('chat_history_group_pin','[]');
        });
        const page=await context.newPage();
        page.setDefaultTimeout(10000);
        async function home(expected) {
          await page.goto(server.origin+'/chat/v21/home.html');
          await page.waitForFunction(()=>window.__MAO_V21_FLAGS__?.group_pin&&window.__MAO_V21_CONVERSATIONS__?.length>=2);
          const state=await page.evaluate(()=>({
            pin:window.__MAO_V21_FLAGS__.group_pin.pinned,
            first:window.__MAO_V21_CONVERSATIONS__[0][5]
          }));
          assert.equal(state.pin,expected);
          if(expected)assert.equal(state.first,'group_pin');
        }
        async function setting() {
          await page.goto(server.origin+'/chat/v21/r21.html?id=group_pin&type=group',{waitUntil:'domcontentloaded'});
          await page.waitForFunction(()=>window.MaoV21Chat&&typeof window.go==='function');
          await page.evaluate(()=>{
            window.MaoV21Chat.open({id:'group_pin',type:'group',name:'测试群'});
            window.MaoV21Chat.refresh();
            window.openChat('测试群','group','group_pin');
            if(!document.querySelector('#p-chat.active'))window.go('chat');
          });
          await page.locator('#p-chat.active .chat-head > button:last-child').click();
          const panel=page.locator('#p-groupSettings.active');
          await panel.waitFor();
          const folder=panel.locator('.folder-head').filter({hasText:'通知'});
          await folder.click();
          const row=panel.locator('.setting-row').filter({hasText:'置顶聊天'});
          await row.waitFor();
          return row;
        }
        await home(true); // older drawer setting was ignored by home before the fix
        let row=await setting();
        assert.equal(await row.locator('.value').innerText(),'[ 开 ]');
        assert.equal(await row.getAttribute('aria-pressed'),'true');
        assert.notEqual(await row.getAttribute('data-v21-formal-group-pin'),null);
        await page.evaluate(()=>window.syncChatSettings());
        assert.equal(await row.locator('.value').innerText(),'[ 开 ]');
        await page.evaluate(()=>{
          window.__pinRefreshCount=0;
          const original=window.MaoV21Chat.refresh;
          window.MaoV21Chat.refresh=function(...args){
            window.__pinRefreshCount++;
            return original.apply(this,args);
          };
        });
        await row.click();
        assert.equal(await row.locator('.value').innerText(),'[ 关 ]');
        assert.equal(await row.getAttribute('aria-pressed'),'false');
        assert.deepEqual(await page.evaluate(()=>({
          pin:localStorage.getItem('chat_pin_group_pin'),
          other:localStorage.getItem('chat_pin_role_pin'),
          refresh:window.__pinRefreshCount
        })),{pin:'false',other:null,refresh:0});
        await page.evaluate(()=>window.syncChatSettings());
        assert.equal(await row.locator('.value').innerText(),'[ 关 ]');
        await home(false);
        row=await setting();
        assert.equal(await row.locator('.value').innerText(),'[ 关 ]');
        await row.click();
        assert.equal(await page.evaluate(()=>localStorage.getItem('chat_pin_group_pin')),'true');
        await home(true);
        await context.close();
      } finally { await browser.close(); }
    }
  } finally { await server.close(); }
});
