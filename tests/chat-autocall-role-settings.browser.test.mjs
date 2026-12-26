import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const BASE='https://mock-maomao.test/v1', ROLE='role_autocall_qa', OTHER='role_autocall_other';
test('R21 actual auto-call control: a role can save silent calls, opt to ring, disable a delayed ring, and direct requests still work', {timeout:240000}, async()=>{
 const server=await startPwaBuiltServer({root:'dist'});
 try{for(const engine of [chromium,webkit]){
  const browser=await engine.launch(engine===chromium?{headless:true,executablePath:process.env.CHROMIUM_PATH||undefined}:{headless:true});
  try{
   const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block',reducedMotion:'reduce'});
   let calls=0,queue=[];
   await ctx.route('**/*',async route=>{
    const req=route.request();
    if(req.url().startsWith(server.origin+'/'))return route.continue();
    if(!req.url().startsWith(BASE+'/'))return route.abort();
    const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST, OPTIONS'};
    if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
    calls++;const payload=JSON.parse(req.postData()||'{}');
    assert.match(JSON.stringify(payload),/AUTOCALL_PERSONA/);
    const content=queue.shift()||'自然的回应。';
    if(payload.stream===false)return route.fulfill({status:200,headers:cors,json:{choices:[{message:{content}}]}});
    return route.fulfill({status:200,headers:{...cors,'Content-Type':'text/event-stream'},body:'data: '+JSON.stringify({choices:[{delta:{content}}]})+'\n\ndata: [DONE]\n\n'});
   });
   await ctx.addInitScript(({role,other,base})=>{
    if(localStorage.getItem('__auto_call_seed'))return;
    localStorage.setItem('__auto_call_seed','1');localStorage.setItem('myProfile',JSON.stringify({nickname:'本人'}));
    localStorage.setItem('ai_custom_characters',JSON.stringify([{id:role,name:'测试角色',persona:'AUTOCALL_PERSONA: 偶尔来电，尊重对方设置。',createdAt:1},{id:other,name:'另一个角色',persona:'AUTOCALL_PERSONA',createdAt:2}]));
    const p={id:'call_test_profile',name:'测试',provider:'custom',baseUrl:base,apiKey:'synthetic',model:'mock',temperature:0.7,maxTokens:256};
    localStorage.setItem('api_profiles_v1',JSON.stringify([p]));localStorage.setItem('api_active_profile',p.id);localStorage.setItem('api_settings',JSON.stringify(p));
    localStorage.setItem('chat_history_'+role,'[]');localStorage.setItem('chat_history_'+other,'[]');
    localStorage.setItem('call_ai_initiate','true');localStorage.setItem('call_dnd','false');
    localStorage.setItem('chat_auto_call_'+role,'true');
    localStorage.setItem('v21_chat_settings_'+role,JSON.stringify({autoCall:false,contextCount:'20 条'}));
    localStorage.setItem('chat_auto_call_'+other,'true');
   },{role:ROLE,other:OTHER,base:BASE});
   const page=await ctx.newPage();page.setDefaultTimeout(15000);
   const history=()=>page.evaluate(id=>JSON.parse(localStorage.getItem('chat_history_'+id)||'[]'),ROLE);
   async function open(){
    await page.goto(server.origin+'/chat/v21/r21.html?id='+ROLE+'&type=role',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.MaoV21Chat&&typeof window.go==='function');
    await page.evaluate(id=>{MaoV21Chat.open({id,type:'role',name:'测试角色'});MaoV21Chat.refresh();window.openChat('测试角色','role',id);if(!document.querySelector('#p-chat.active'))window.go('chat');},ROLE);
    await page.locator('#p-chat.active').waitFor();
   }
   async function toggle(){
    await page.evaluate(()=>window.go('chatSettings'));
    const folder=page.locator('#p-chatSettings .folder').filter({has:page.locator('.folder-head').filter({hasText:'通话'})}).last();
    if(!(await folder.getAttribute('class')).includes(' open'))await folder.locator('.folder-head').click();
    const btn=folder.locator('button.setting-row').filter({hasText:'自动来电'});
    await btn.click();
    await page.evaluate(()=>window.go('chat'));
   }
   async function send(text,response){
    if(response)queue.push(response);
    await page.fill('#messageInput',text);
    await page.evaluate(()=>document.querySelector('#messageInput').closest('form').requestSubmit());
   }
   const synthetic='想跟你聊聊。\n{"type":"call","call":{"type":"voice"}}\n[心声:想陪你]';
   await open();
   assert.equal(await page.evaluate(id=>MaoV21Chat.chatSettings(id).autoCall,ROLE),false,'canonical false overrides old true');
   assert.equal(await page.evaluate(id=>MaoV21Chat.chatSettings(id).autoCall,OTHER),true,'legacy role fallback');
   await send('今天还好吗',synthetic);
   await page.waitForFunction(id=>JSON.parse(localStorage.getItem('chat_history_'+id)||'[]').some(m=>m.type==='call'&&m.call?.text==='未接听'),ROLE);
   await page.waitForFunction(id=>!MaoV21Chat.isBusy(id),ROLE);
   await page.waitForTimeout(2700);
   assert.match(page.url(),/r21\.html/);
   assert.equal(calls,1);
   assert.equal((await history()).filter(m=>m.type==='call').length,1);
   await page.locator('#p-chat').getByText('未接听',{exact:true}).waitFor();

   await toggle();
   assert.equal(await page.evaluate(id=>MaoV21Chat.chatSettings(id).autoCall,ROLE),true);
   await page.reload();await page.locator('#p-chat.active').waitFor();
   assert.equal(await page.evaluate(id=>MaoV21Chat.chatSettings(id).autoCall,ROLE),true);
   await send('今天有空吗',synthetic);
   await page.waitForURL('**/voice-call.html?**',{timeout:15000});
   await page.locator('#incomingDecline').click();
   await page.waitForURL('**/r21.html?**');
   await page.locator('#p-chat.active').waitFor();
   assert.equal(calls,2,'the model action called once, not twice');

   // Disable during the deferred invitation; the bridge must recheck.
   await page.evaluate(()=>{
    const original=MaoV21Chat.inviteCall;
    MaoV21Chat.inviteCall=function(conversation,...args){
     setTimeout(()=>window.v21R4Toggle(conversation.id,'autoCall',false),600);
     return original.call(this,conversation,...args);
    };
   });
   const before=(await history()).filter(m=>m.type==='call'&&m.call?.text==='未接听').length;
   await send('你在忙吗',synthetic);
   await page.waitForFunction(({id,before})=>JSON.parse(localStorage.getItem('chat_history_'+id)||'[]').filter(m=>m.type==='call'&&m.call?.text==='未接听').length>before,{id:ROLE,before});
   assert.match(page.url(),/r21\.html/);assert.equal(calls,3);
   assert.equal(await page.evaluate(id=>MaoV21Chat.chatSettings(id).autoCall,OTHER),true,'another role is untouched');

   // A direct spoken request is an in-app command and bypasses both auto switches, not DND.
   await page.evaluate(()=>{localStorage.setItem('call_ai_initiate','false');});
   await send('给我打视频电话');
   await page.waitForURL('**/video-call.html?**',{timeout:15000});
   await page.locator('#incomingDecline').click();
   await page.waitForURL('**/r21.html?**');
   assert.equal(calls,3);
   await page.locator('#p-chat.active').waitFor();
   await page.evaluate(()=>localStorage.setItem('call_dnd','true'));
   await send('给我打电话');
   await page.getByText('已开启通话免打扰，未发起来电',{exact:true}).waitFor();
   assert.match(page.url(),/r21\.html/);assert.equal(calls,3);
   await ctx.close();
  }finally{await browser.close();}
 }}finally{await server.close();}
});
