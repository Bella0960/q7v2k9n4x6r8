import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const BASE='https://mock-maomao.test/v1',ROLE='role_time_qa';
test('actual R21 time option updates next synthetic prompt and old settings route, never silently uses real time', {timeout:180000}, async ()=>{
 const server=await startPwaBuiltServer({root:'dist'});
 try{
  for(const engine of [chromium,webkit]){
   const browser=await engine.launch({headless:true});
   try{
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block',reducedMotion:'reduce'});
    const prompts=[];
    await context.route('**/*',async route=>{
     const req=route.request();
     if(req.url().startsWith(server.origin+'/'))return route.continue();
     if(!req.url().startsWith(BASE+'/'))return route.abort();
     const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST, OPTIONS'};
     if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
     try{const x=JSON.parse(req.postData()||'{}');prompts.push(x.messages?.find(m=>m.role==='system')?.content||'');}catch(_){}
     return route.fulfill({status:200,headers:{...headers,'Content-Type':'text/event-stream'},body:'data: '+JSON.stringify({choices:[{delta:{content:'收到。'}}]})+'\n\ndata: [DONE]\n\n'});
    });
    await context.addInitScript(({id,base})=>{
     if(localStorage.getItem('__time_seed'))return;
     localStorage.setItem('__time_seed','1');localStorage.setItem('myProfile',JSON.stringify({nickname:'本人'}));
     localStorage.setItem('ai_custom_characters',JSON.stringify([{id,name:'时间测试',persona:'合成角色',createdAt:1},{id:'other_time',name:'另一角色'}]));
     const p={id:'time_test_profile',name:'测试',provider:'custom',baseUrl:base,apiKey:'synthetic',model:'mock',temperature:0.7,maxTokens:128};
     localStorage.setItem('api_profiles_v1',JSON.stringify([p]));localStorage.setItem('api_active_profile',p.id);localStorage.setItem('api_settings',JSON.stringify(p));
     localStorage.setItem('chat_history_'+id,'[]');localStorage.setItem('chat_time_config_'+id,JSON.stringify({mode:'virtual',virtualTimeStr:'旧时间测试'}));localStorage.setItem('chat_time_config_other_time',JSON.stringify({mode:'off',virtualTimeStr:''}));
    },{id:ROLE,base:BASE});
    const page=await context.newPage();page.setDefaultTimeout(12000);
    async function openChat(){
     await page.goto(server.origin+'/chat/v21/r21.html?id='+ROLE+'&type=role',{waitUntil:'domcontentloaded'});
     await page.waitForFunction(()=>window.MaoV21Chat&&window.MaoChatTimeSettings&&typeof window.go==='function');
     await page.evaluate(id=>{window.MaoV21Chat.open({id,name:'时间测试',type:'role'});window.MaoV21Chat.refresh();if(!document.querySelector('#p-chat.active'))window.go('chat');},ROLE);
    }
    async function timeRow(){
     await page.locator('#p-chat.active').getByRole('button',{name:'[ MENU ]',exact:true}).click();
     const panel=page.locator('#p-chatSettings.active');await panel.waitFor();
     const head=panel.locator('.folder-head').filter({hasText:'消息偏好'});
     if(await head.getAttribute('aria-expanded')!=='true')await head.click();
     const row=panel.locator('.setting-row').filter({hasText:'时间感知'});await row.waitFor();return row;
    }
    async function sendCheck(text,expected,absent=false){
     await page.evaluate(()=>window.go('chat'));
     const before=await page.evaluate(id=>JSON.parse(localStorage.getItem('chat_history_'+id)||'[]').length,ROLE);
     const count=prompts.length;await page.fill('#messageInput',text);
     await page.evaluate(()=>document.querySelector('#messageInput').closest('form').requestSubmit());
     await page.waitForFunction(({id,before})=>{const l=JSON.parse(localStorage.getItem('chat_history_'+id)||'[]');return l.length>before&&l.at(-1)?.role==='assistant';},{id:ROLE,before});
     assert.ok(prompts.length>count);assert.equal(prompts.at(-1).includes(expected),!absent);
    }
    await openChat();let row=await timeRow();assert.match(await row.innerText(),/VIRTUAL/);
    await row.click();await page.locator('#overlay .setting-row').filter({hasText:'虚拟时间'}).click();
    assert.equal(await page.locator('#r21VirtualTime').inputValue(),'旧时间测试');
    await page.fill('#r21VirtualTime','');await page.click('#r21VirtualTimeSave');
    assert.equal(await page.evaluate(id=>window.MaoChatTimeSettings.read(id).virtualTimeStr,ROLE),'旧时间测试');
    await page.fill('#r21VirtualTime','深秋傍晚小雨');await page.locator('#overlay').getByRole('button',{name:'[ CANCEL ]',exact:true}).click();
    assert.equal(await page.evaluate(id=>window.MaoChatTimeSettings.read(id).virtualTimeStr,ROLE),'旧时间测试');
    await row.click();await page.locator('#overlay .setting-row').filter({hasText:'虚拟时间'}).click();
    await page.fill('#r21VirtualTime','深秋傍晚小雨');await page.click('#r21VirtualTimeSave');
    assert.equal(await page.evaluate(id=>JSON.parse(localStorage.getItem('chat_time_config_'+id)).virtualTimeStr,ROLE),'深秋傍晚小雨');
    await sendCheck('测试时间','当前时间：深秋傍晚小雨');
    row=await timeRow();await row.click();await page.locator('#overlay .setting-row').filter({hasText:'关闭'}).click();
    await sendCheck('关闭时间感知','[时间感知]',true);
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('chat_time_config_other_time')).mode),'off');
    await page.goto(server.origin+'/chat/chat/chat-settings.html?roleId='+ROLE);
    await page.waitForFunction(id=>window.MaoChatTimeSettings?.read(id).mode==='off'&&document.querySelector('#actionTimeAware .archive-settings-value')?.textContent.trim()==='[ OFF ]',ROLE);
    assert.equal(await page.locator('#actionTimeAware .archive-settings-value').textContent(),'[ OFF ]');
    await page.locator('#actionTimeAware').evaluate(button=>{for(let el=button.parentElement;el;el=el.parentElement)if(el.tagName==='DETAILS')el.open=true;});
    await page.click('#actionTimeAware');await page.click('#tcOverlay [data-mode="virtual"]');
    await page.fill('#tcVirtualInput','独立页时间');await page.click('#tcSaveBtn');
    await openChat();row=await timeRow();assert.match(await row.innerText(),/VIRTUAL/);
    await sendCheck('旧页保存也生效','当前时间：独立页时间');
    await context.close();
   }finally{await browser.close();}
  }
 }finally{await server.close();}
});
