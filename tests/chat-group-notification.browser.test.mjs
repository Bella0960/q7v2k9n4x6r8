import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const BASE='https://mock-maomao.test/v1',GID='group_notify_qa';
test('group notification settings control actual message feedback and persist through the two settings routes',{timeout:180000},async()=>{
 const server=await startPwaBuiltServer({root:'dist'});
 try{for(const engine of [chromium,webkit]){
  const browser=await engine.launch({headless:true});
  try{
   const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block',reducedMotion:'reduce'});
   await context.route('**/*',async route=>{
    const req=route.request();
    if(req.url().startsWith(server.origin+'/'))return route.continue();
    if(!req.url().startsWith(BASE+'/'))return route.abort();
    const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST, OPTIONS'};
    if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
    return route.fulfill({status:200,headers:{...headers,'Content-Type':'text/event-stream'},body:'data: '+JSON.stringify({choices:[{delta:{content:'合成群回复。'}}]})+'\n\ndata: [DONE]\n\n'});
   });
   await context.addInitScript(({gid,base})=>{
    if(localStorage.getItem('__group_notify_seed'))return;
    localStorage.setItem('__group_notify_seed','1');localStorage.setItem('myProfile',JSON.stringify({nickname:'本人'}));
    const role={id:'A',name:'测试角色',persona:'合成角色',createdAt:1};
    localStorage.setItem('ai_custom_characters',JSON.stringify([role]));
    localStorage.setItem('phone_groups',JSON.stringify([{id:gid,name:'通知测试群',groupName:'通知测试群',type:'group',ownerId:'__user',userMembership:'joined',members:[{...role,type:'character'}],settings:{autoTalkEnabled:false}},{id:'other',name:'另一群',type:'group',ownerId:'__user',userMembership:'joined',members:[{...role,type:'character'}],preferences:{muted:true}}]));
    const p={id:'notify_test_profile',name:'测试',provider:'custom',baseUrl:base,apiKey:'synthetic',model:'mock',temperature:0.7,maxTokens:128};
    localStorage.setItem('api_profiles_v1',JSON.stringify([p]));localStorage.setItem('api_active_profile',p.id);localStorage.setItem('api_settings',JSON.stringify(p));
    localStorage.setItem('chat_history_'+gid,'[]');localStorage.setItem('v21_group_settings_'+gid,JSON.stringify({mute:true,sound:'CHIME'}));
   },{gid:GID,base:BASE});
   const page=await context.newPage();page.setDefaultTimeout(12000);
   async function openChat(){
    await page.goto(server.origin+'/chat/v21/r21.html?id='+GID+'&type=group',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.MaoV21Chat&&window.MaoGroupNotificationPrefs&&window.SoundSystem&&typeof window.go==='function');
    await page.evaluate(gid=>{window.MaoV21Chat.open({id:gid,name:'通知测试群',type:'group'});window.MaoV21Chat.refresh();window.openChat('通知测试群','group',gid);if(!document.querySelector('#p-chat.active'))window.go('chat');window.__observedSound=[];window.SoundSystem.play=(event,id,options)=>window.__observedSound.push({event,id,key:options?.soundKey||''});},GID);
   }
   async function noticeRow(label){
    if(!await page.locator('#p-groupSettings.active').count())await page.locator('#p-chat.active .chat-head > button:last-child').click();
    const panel=page.locator('#p-groupSettings.active');await panel.waitFor();
    const head=panel.locator('.folder-head').filter({hasText:'通知'});
    if(!await head.evaluate(e=>e.parentElement.classList.contains('open')))await head.click();
    const row=panel.locator('.setting-row').filter({hasText:label});await row.waitFor();return row;
   }
   async function assertMuteState(row, muted){
    assert.equal(await row.locator('.value').innerText(), muted ? '[ 开 ]' : '[ 关 ]');
    assert.equal(await row.getAttribute('aria-pressed'), String(muted));
    assert.equal(await page.evaluate(id => window.MaoGroupNotificationPrefs.read(id).muted, GID), muted);
   }
   async function sendCheck(text,expected){
    await page.evaluate(()=>{window.__observedSound.length=0;window.go('chat');});
    const before=await page.evaluate(id=>JSON.parse(localStorage.getItem('chat_history_'+id)||'[]').length,GID);
    await page.fill('#messageInput',text);await page.evaluate(()=>document.querySelector('#messageInput').closest('form').requestSubmit());
    await page.waitForFunction(({id,before})=>{const l=JSON.parse(localStorage.getItem('chat_history_'+id)||'[]');return l.length>before&&l.at(-1)?.role==='assistant';},{id:GID,before});
    const sounds=await page.evaluate(()=>window.__observedSound);
    if(expected)assert.ok(sounds.some(s=>s.event==='receive'&&s.key==='ding'));else assert.equal(sounds.length,0);
   }
   await openChat();let row=await noticeRow('消息免打扰');await assertMuteState(row,true);
   await sendCheck('免打扰仍收到真实记录',false);
   row=await noticeRow('消息免打扰');await row.click();await assertMuteState(row,false);
   await sendCheck('解除免打扰',true);
   row=await noticeRow('消息提示音');await row.click();await page.locator('#overlay .setting-row').filter({hasText:'静音'}).click();
   await sendCheck('静音仍收到记录',false);
   assert.equal(await page.evaluate(()=>window.MaoGroupNotificationPrefs.read('other').muted),true);
   await page.goto(server.origin+'/chat/chat/chat-settings.html?roleId='+GID+'&groupOptions=1');
   const dnd=page.locator('#actionGroupDnd');await dnd.evaluate(button=>{for(let el=button.parentElement;el;el=el.parentElement)if(el.tagName==='DETAILS')el.open=true;});
   await dnd.click();
   assert.equal(await page.evaluate(id=>window.MaoGroupNotificationPrefs.read(id).muted,GID),true);
   await openChat();row=await noticeRow('消息免打扰');await assertMuteState(row,true);
   row=await noticeRow('消息提示音');assert.match(await row.innerText(),/静音/);
   await context.close();
  }finally{await browser.close();}
 }}finally{await server.close();}
});
