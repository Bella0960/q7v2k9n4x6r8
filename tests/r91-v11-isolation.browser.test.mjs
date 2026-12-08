import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
import { mkdir } from 'node:fs/promises';

test('V11 built routes, actual touchscreen cancellation and service worker cold/warm isolation', {timeout:150000}, async t => {
  const fixture=await startPwaBuiltServer();
  t.after(()=>fixture.close());
  const browser=await chromium.launch({headless:true});
  t.after(()=>browser.close());
  const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'allow',reducedMotion:'reduce'});
  const page=await ctx.newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await ctx.route('**/*', route=>route.request().url().startsWith(fixture.origin+'/')?route.continue():route.abort());
  const home='/chat/chat/chat.html';
  const gone='.r91-home-profile,.floating-music-card,#avatarBridge,#profileModal,#musicTitle,#userHandle';
  const shots=process.env.R91_SCREENSHOTS;
  if(shots) await mkdir(shots,{recursive:true});
  async function homeState(rows) {
    await page.locator('body.r91-v11-home').waitFor();
    await page.waitForFunction(()=>window.__MAOMAO_R91_CHAT_UI__===true);
    await page.waitForFunction(()=>!!document.querySelector('link[data-r91-chat-ui-css]')?.sheet);
    assert.equal(await page.locator(gone).count(),0);
    assert.equal(await page.locator('.chat-theme-header:visible,.wechat-home-header:visible').count(),0);
    await page.locator('.archive-v19-rootnav').waitFor({state:'visible'});
    assert.equal(await page.locator('.archive-v19-rootnav .archive-tab').count(),4);
    assert.equal(await page.locator('.archive-v19-rootnav [aria-current="page"]').getAttribute('data-archive-nav-key'),'chat');
    assert.equal(await page.locator('link[data-r91-chat-ui-css]').count(),1);
    assert.equal(await page.locator('.floating-nav,.bottom-nav,.chat-bottom-bar').count(),0);
    if(rows!==undefined) {
      await page.waitForFunction(n=>document.querySelectorAll('.r91-chat-row').length===n,rows);
    }
  }
  // First visit with completely empty local data and no existing controller.
  await page.goto(fixture.origin+home);
  await homeState(0);
  if(shots) await page.screenshot({path:shots+'/v11-empty-cold.png'});
  await page.evaluate(()=>{
    localStorage.setItem('ai_custom_characters',JSON.stringify([
      {id:'isolation-a',name:'测试甲',persona:'合成角色'},
      {id:'isolation-b',name:'测试乙',persona:'合成角色'}
    ]));
    for(const id of ['isolation-a','isolation-b']) {
      localStorage.setItem('chat_history_'+id,JSON.stringify([{role:'assistant',type:'text',text:'合成消息',time:Date.now(),mid:id}]));
    }
  });
  await page.goto(fixture.origin+'/index.html');
  await page.waitForFunction(()=>Boolean(navigator.serviceWorker?.controller),null,{timeout:45000});
  await page.goto(fixture.origin+home);
  await homeState(2);
  assert.ok(await page.evaluate(()=>!!navigator.serviceWorker.controller),'actual active worker must control warm navigation');
  const release=await page.evaluate(()=>document.querySelector('meta[name="mao-build-release"]')?.content);
  assert.equal(release,fixture.release);
  if(shots) await page.screenshot({path:shots+'/v11-multi-warm.png'});
  const cdp=await ctx.newCDPSession(page);
  const row=id=>page.locator('.r91-chat-row[data-r91-id="'+id+'"]');
  async function point(id) {
    const target=row(id).locator('.chat-slim-card');
    await target.scrollIntoViewIfNeeded();
    const box=await target.boundingBox();
    return {x:Math.round(box.x+box.width*.8),y:Math.round(box.y+box.height*.5)};
  }
  const touch=(type,point)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:point?[{...point,id:1}]:[]});
  async function swipe(id,{cancel=false,rerender=false}={}) {
    const p=await point(id);
    await touch('touchStart',p);
    for(let i=1;i<=6;i++) {
      await touch('touchMove',{x:p.x-i*24,y:p.y});
      if(i===3&&rerender) await page.evaluate(()=>window.renderChatList());
    }
    await touch(cancel?'touchCancel':'touchEnd');
  }
  const opened=()=>page.locator('.r91-chat-row.revealed').evaluateAll(rows=>rows.map(row=>row.dataset.r91Id));
  await swipe('isolation-a');
  assert.deepEqual(await opened(),['isolation-a']);
  await swipe('isolation-b',{rerender:true});
  assert.deepEqual(await opened(),['isolation-b']);
  await swipe('isolation-a',{cancel:true});
  assert.deepEqual(await opened(),[]);
  assert.equal(await page.locator('.r91-chat-row.r91-dragging').count(),0);
  // A real mouse drag released above the list must also finalize; no DOM events
  // are manufactured by the test. Touch cancellation is tested separately.
  const p=await point('isolation-a');
  await page.mouse.move(p.x,p.y);
  await page.mouse.down();
  await page.mouse.move(p.x-150,p.y,{steps:6});
  await page.mouse.move(p.x-150,12,{steps:4});
  await page.mouse.up();
  assert.equal(await page.locator('.r91-chat-row.r91-dragging').count(),0);
  await page.reload();
  await homeState(2);
  assert.deepEqual(await opened(),[]);
  for(const [path,body] of [
    ['/chat/contacts/contacts.html','r91-v11-contacts'],
    ['/chat/moments/moments.html','r91-v11-moments'],
    ['/profile/profile.html','r91-v11-profile'],
    ['/chat/chat/chat-detail.html?id=isolation-a','r91-v11-detail'],
    ['/chat/chat/chat-settings.html?roleId=isolation-a','r91-v11-settings']
  ]) {
    await page.goto(fixture.origin+path);
    await page.locator('body.'+body).waitFor();
    // Vite may bundle static CSS into a generated asset, especially on
    // settings, which intentionally does not load the DOM enhancer.
    // Assert the actual applied V11 style and the correct runtime ownership,
    // not a source-only link attribute lost by the bundler.
    await page.waitForFunction(()=>!!getComputedStyle(document.body).getPropertyValue('--r91-surface').trim());
    const markerCount=await page.locator('link[data-r91-chat-ui-css]').count();
    assert.ok(markerCount<=1,path+' must not mount duplicate R91 runtime links');
    if(body==='r91-v11-settings') {
      assert.equal(await page.locator('.cs-title').evaluate(el=>getComputedStyle(el).fontSize),'9px',path+' V19 centered settings typography is actually applied');
      assert.equal(await page.locator('#archiveSettingsIndex').count(),1);
      assert.equal(await page.evaluate(()=>!!window.__MAOMAO_R91_CHAT_UI__),false,path+' owns its static V11 view');
    } else {
      await page.waitForFunction(()=>window.__MAOMAO_R91_CHAT_UI__===true);
      assert.equal(await page.locator('link[data-r91-chat-ui-css]').count(),1,path+' one runtime stylesheet');
    }
    if(['r91-v11-contacts','r91-v11-moments','r91-v11-profile'].includes(body)){
      await page.locator('.archive-v19-rootnav').waitFor({state:'visible'});
      assert.equal(await page.locator('.archive-v19-rootnav [aria-current="page"]').count(),1);
      assert.equal(await page.locator('.floating-nav,.bottom-nav,.chat-bottom-bar').count(),0);
    }else{
      assert.equal(await page.locator('.archive-v19-rootnav,.floating-nav').count(),0);
    }
    assert.equal(await page.locator(gone).count(),0,path+' no retired DOM');
  }
  // Shared theme functions remain available; the product DOM enhancer may not
  // claim the theme editor/store document or inject its stylesheet.
  for(const path of ['/beauty/beauty.html','/theme-store/theme-store.html']) {
    await page.goto(fixture.origin+path);
    await page.waitForFunction(()=>!!window.ChatBeauty);
    assert.equal(await page.locator('script[src*="r91-chat-ui.js"]').count(),0);
    assert.equal(await page.locator('link[data-r91-chat-ui-css]').count(),0);
    assert.equal(await page.evaluate(()=>!!window.__MAOMAO_R91_CHAT_UI__),false);
  }
  await page.goto(fixture.origin+home);
  await homeState(2);
  assert.deepEqual(await opened(),[]);
  assert.deepEqual(errors,[]);
  await ctx.close();
});
