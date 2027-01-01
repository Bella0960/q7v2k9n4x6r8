// R21 real conversation settings: choices and saves keep exact active drawers open.
import assert from 'node:assert/strict';
import { chromium, devices, webkit } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit';
const browser=apple ? await webkit.launch() : await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
const server=await startPwaBuiltServer({root:process.env.DIST||'dist'});
try {
  const page=await browser.newPage({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
  page.setDefaultTimeout(8000);
  await page.route('**/*', async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==server.origin) return route.abort();
    if(url.pathname==='/api/accounts/me') return route.fulfill({json:{ok:true,account:{id:'MAO-DRAWERTEST01',role:'super_admin',status:'active'}}});
    if(/^\/chat\/v21\/(?:r21|home)\.html$/.test(url.pathname)){const response=await route.fetch();return route.fulfill({response,body:(await response.text()).replace(/<head[^>]*>/i,h=>h+'<meta name="mao-account-id" content="MAO-DRAWERTEST01"><meta name="mao-account-role" content="super_admin"><script src="/shared/js/mao-account-scope.js"></script>')});}
    return route.continue();
  });
  await page.addInitScript(()=>{
    if(localStorage.getItem('__drawers_seed')) return;
    localStorage.setItem('__drawers_seed','1');
    const masks=['甲','乙'].map((name,i)=>({id:i?'mask-b':'mask-a',name:'面具'+name,nickname:'面具'+name,persona:'身份'+name}));
    localStorage.setItem('myProfile',JSON.stringify({...masks[0],about:masks[0].persona}));
    localStorage.setItem('user_masks',JSON.stringify(masks));
    localStorage.setItem('active_mask_id',masks[0].id);
    localStorage.setItem('ai_custom_characters',JSON.stringify(['A','B'].map(id=>({id,name:'同名角色'}))));
    localStorage.setItem('phone_groups',JSON.stringify(['G','H'].map(id=>({id,name:'同名群聊',members:[{id:'A',name:'同名角色'}]}))));
  });
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const target=type=>page.locator(type==='group'?'#p-groupSettings.active':'#p-chatSettings.active');
  const choose=async (id,type)=>{
    const params=new URLSearchParams({chat:id,type,name:type==='group'?'同名群聊':'同名角色'});
    await page.goto(server.origin+'/chat/v21/r21.html?'+params,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(id=>String(window.MaoV21Chat?.current?.()?.id)===id,id);
    await page.locator('#p-chat.active').waitFor();
    await page.locator('#p-chat header button',{hasText:'MENU'}).click();
    await target(type).waitFor();
    return target(type);
  };
  const switchInPlace=async (id,type)=>{
    await page.evaluate(({id,type})=>{
      window.MaoV21Chat.open({id,type,name:type==='group'?'同名群聊':'同名角色'});
      window.renderRoute(type==='group'?'groupSettings':'chatSettings');
    },{id,type});
    return target(type);
  };
  const header=(view,label)=>view.locator('.folder-head').filter({hasText:label});
  const row=(view,label)=>view.locator('.setting-row').filter({hasText:label});
  const open=async (view,label)=>{
    const h=header(view,label);
    if(!await h.evaluate(e=>e.parentElement.classList.contains('open')))await h.click();
  };
  const check=async (view,label,expanded)=>{
    const h=header(view,label);
    const state=await h.evaluate(e=>({
      open:e.parentElement.classList.contains('open'),
      expanded:e.getAttribute('aria-expanded'),
      hidden:e.parentElement.querySelector(':scope > .drawer').getAttribute('aria-hidden')
    }));
    assert.equal(state.open,expanded,label+' open state');
    if(state.expanded!==null)assert.equal(state.expanded,String(expanded),label+' aria state');
    if(state.hidden!==null)assert.equal(state.hidden,String(!expanded),label+' drawer visibility');
  };
  const select=async label=>page.locator('#overlay .setting-row').filter({hasText:label}).click();
  let view=await choose('G','group');
  await header(view,'群资料').click(); // stay closed even though the signed template defaults open
  await open(view,'通知');
  await row(view,'消息免打扰').click();
  await check(view,'通知',true);
  await check(view,'群资料',false);
  assert.equal(await row(view,'消息免打扰').locator('.value').textContent(),'[ 开 ]');
  await row(view,'消息提示音').click();
  await select('静音');
  await check(view,'通知',true);
  assert.equal(await row(view,'消息提示音').locator('.value').textContent(),'[ 静音 ]');
  await open(view,'群资料');
  await row(view,'我在本群的昵称').click();
  await page.locator('#v21GroupNickInput').fill('群内昵称 QA');
  await page.locator('#overlay button',{hasText:'[ SAVE ]'}).click();
  await check(view,'群资料',true);
  await check(view,'通知',true);
  assert.match(await row(view,'我在本群的昵称').innerText(),/群内昵称 QA/);
  await header(view,'通知').click();
  await check(view,'通知',false);
  await open(view,'归档');
  view=await switchInPlace('H','group');
  await check(view,'归档',false);
  await check(view,'群资料',true);
  await open(view,'通知');
  await page.evaluate(()=>window.go('chat'));
  await page.locator('#p-chat.active').waitFor();
  await page.evaluate(()=>window.go('groupSettings'));
  view=target('group');
  await view.waitFor();
  await check(view,'通知',false);
  await check(view,'群资料',true);
  view=await choose('A','role');
  await open(view,'角色与记忆');
  // No stored opt-in: the formal loader defaults proactive contact to false.
  // Verify both directions against persistence, not the old demo's true default.
  assert.equal(await row(view,'主动联系').locator('.value').textContent(),'[ 关 ]');
  await row(view,'主动联系').click();
  await check(view,'角色与记忆',true);
  assert.equal(await row(view,'主动联系').locator('.value').textContent(),'[ 开 ]');
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('v21_chat_settings_A')).proactive),true);
  await row(view,'主动联系').click();
  assert.equal(await row(view,'主动联系').locator('.value').textContent(),'[ 关 ]');
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('v21_chat_settings_A')).proactive),false);
  await row(view,'上下文条数').click();
  await select('30 条');
  await check(view,'角色与记忆',true);
  assert.equal(await row(view,'上下文条数').locator('.value').textContent(),'[ 30 ]');
  await open(view,'消息偏好');
  await check(view,'角色与记忆',false); // existing single-chat choice is still an accordion
  await row(view,'置顶对话').click();
  await check(view,'消息偏好',true);
  await open(view,'基本设置');
  await row(view,'双方备注').click();
  await page.locator('#aliasMine').fill('角色备注 QA');
  await page.locator('#overlay button',{hasText:'[ SAVE ]'}).click();
  await check(view,'基本设置',true);
  assert.match(await row(view,'双方备注').innerText(),/已设定/);
  await page.evaluate(()=>window.renderRoute('chatSettings'));
  await check(view,'基本设置',true);
  await header(view,'基本设置').click();
  await check(view,'基本设置',false);
  const identity=async expected=>assert.equal(await view.locator('#settingsName').textContent(),expected,'real mask identity card must never disappear');
  await identity('角色备注 QA');
  // Remove only the test remark; the real mask should show up in the same card again.
  await open(view,'基本设置');
  await row(view,'双方备注').click();
  await page.locator('#aliasMine').fill('');
  await page.locator('#overlay button',{hasText:'[ SAVE ]'}).click();
  await identity('面具甲');
  for(const [folder,label] of [['消息偏好','自动聊天'],['消息偏好','多气泡'],['基本设置','聊天头像']]){
    await open(view,folder);
    await row(view,label).click();
    await check(view,folder,true);
    await identity('面具甲');
    await open(view,'聊天工具');await check(view,'聊天工具',true);
    await row(view,'面具').click();
    await page.locator('#recordMaskManager').waitFor();
    await page.locator('#recordMaskManager .record-mask-line',{hasText:'面具乙'}).locator('.record-mask-select').click();
    await page.locator('#recordMaskSwitch button:has-text("取消")').click();
    assert.equal(await page.evaluate(()=>window.MaskSystem.getActiveId()),'mask-a');
    await page.locator('#recordMaskManager .record-mask-actions button').first().click();
    // The approved management page is now a separate navigation, not an
    // embedded editor. Cancelling leaves identity and role settings intact.
    view=await choose('A','role');await identity('面具甲');
    await open(view,'聊天工具');await check(view,'聊天工具',true);
  }
  await open(view,'基本设置');
  await page.evaluate(()=>window.go('chat'));
  await page.locator('#p-chat.active').waitFor();
  await page.evaluate(()=>window.go('chatSettings'));
  view=target('role');
  await view.waitFor();
  await check(view,'基本设置',false); // real re-entry uses original default
  await header(view,'基本设置').click();
  await row(view,'文字积雪').click();
  await check(view,'基本设置',true); // still open during the same setting edit
  await identity('面具甲');
  view=await switchInPlace('B','role');
  await check(view,'聊天工具',false);
  await check(view,'基本设置',false);
  assert.deepEqual(errors,[]);
  console.log('PASS',apple?'iPhone WebKit':'Android Chromium','R21 role/group toggle, choices, saves and refresh preserve manual drawers without leaking to same-name chats');
} finally {
  await browser.close();
  await server.close();
}
