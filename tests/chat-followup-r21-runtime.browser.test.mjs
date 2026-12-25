import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const BASE='https://mock-maomao.test/v1',ROLE='follow_up_r21',OTHER='follow_up_other';
test('R21 natural follow-up only loads after opt-in and permits real rounds two and three without duplicate sends',{timeout:180000},async()=>{
 const server=await startPwaBuiltServer({root:'dist'});
 try{for(const engine of [chromium,webkit]){
  const browser=await engine.launch(engine===chromium?{headless:true,executablePath:process.env.CHROMIUM_PATH||undefined}:{headless:true});
  try{
   const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block',timezoneId:'Asia/Shanghai'});
   const prompts=[];
   await ctx.route('**/*',async route=>{
    const req=route.request();
    if(req.url().startsWith(server.origin+'/'))return route.continue();
    if(!req.url().startsWith(BASE+'/'))return route.abort();
    const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST, OPTIONS'};
    if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
    const payload=JSON.parse(req.postData()||'{}'),prompt=JSON.stringify(payload);
    prompts.push(prompt);
    assert.match(prompt,/FOLLOWUP_PERSONA/);
    const content=JSON.stringify({send:true,text:prompts.length===1?'等你有空再聊。':'先忙你的吧。'});
    return route.fulfill({status:200,headers:cors,json:{choices:[{message:{content}}]}});
   });
   await ctx.addInitScript(({role,other,base})=>{
    window.__followClock=new Date('2026-12-26T12:00:00+08:00').getTime();
    Date.now=()=>window.__followClock;
    if(localStorage.getItem('__follow_seed'))return;
    const now=Date.now(), user=now-4*60*60000, anchor=now-3*60*60000, first=now-2*60*60000;
    localStorage.setItem('__follow_seed','1');
    localStorage.setItem('myProfile',JSON.stringify({nickname:'本人',name:'本人'}));
    localStorage.setItem('ai_custom_characters',JSON.stringify([{id:role,name:'测试角色',persona:'FOLLOWUP_PERSONA 温柔，尊重对方，不强迫回复。',createdAt:1},{id:other,name:'另一角色',persona:'OTHER_ROLE',createdAt:2}]));
    localStorage.setItem('cloud_devices',JSON.stringify({contact:true,permissions:[true,true,true,true,false]}));
    const p={id:'follow_test',name:'测试',provider:'custom',baseUrl:base,apiKey:'synthetic',model:'mock',temperature:0.7,maxTokens:256};
    localStorage.setItem('api_profiles_v1',JSON.stringify([p]));localStorage.setItem('api_active_profile',p.id);localStorage.setItem('api_settings',JSON.stringify(p));
    localStorage.setItem('v21_chat_settings_'+role,JSON.stringify({followUp:false}));
    localStorage.setItem('chat_followup_enabled_'+role,'true');
    localStorage.setItem('chat_followup_enabled_'+other,'false');
    const history=[{mid:'u1',type:'text',role:'user',text:'最近看书呢',time:user},{mid:'a1',type:'text',role:'assistant',text:'看到哪一章了',time:anchor},{mid:'f1',type:'text',role:'assistant',text:'有空我们继续聊',time:first,proactiveFollowUp:true,followUpRound:1,followUpTopic:'最近看书呢'}];
    localStorage.setItem('chat_history_'+role,JSON.stringify(history));
    localStorage.setItem('chat_history_'+other,'[]');
    const state={followUpCount:1,ignoredCount:1,anchorMessageAt:anchor,lastObservedAssistantAt:first,lastUserMessageAt:user,nextRound:2,dueAt:now-1,topicKey:'最近看书呢',userReceptivityScore:0.55};
    localStorage.setItem('chat_followup_state_private_'+role,JSON.stringify(state));
   },{role:ROLE,other:OTHER,base:BASE});
   const page=await ctx.newPage();page.setDefaultTimeout(18000);
   await page.goto(server.origin+'/chat/v21/r21.html?id='+ROLE+'&type=role',{waitUntil:'domcontentloaded'});
   await page.waitForFunction(()=>window.MaoV21Chat&&typeof window.go==='function');
   await page.evaluate(id=>{MaoV21Chat.open({id,type:'role',name:'测试角色'});MaoV21Chat.refresh();window.openChat('测试角色','role',id);if(!document.querySelector('#p-chat.active'))window.go('chat');},ROLE);
   await page.locator('#p-chat.active').waitFor();
   await page.waitForTimeout(500);
   assert.equal(prompts.length,0);assert.equal(await page.evaluate(()=>!!window.ChatNotifier),false);
   await page.evaluate(()=>window.go('chatSettings'));
   const row=page.locator('#p-chatSettings button.setting-row').filter({hasText:'自然追问'});
   const folder=row.locator('xpath=ancestor::div[contains(concat(" ", normalize-space(@class), " "), " folder ")][1]');
   if(!(await folder.getAttribute('class')).includes(' open'))await folder.locator('.folder-head .folder-sign').click();
   await row.click();await page.evaluate(()=>window.go('chat'));
   await page.waitForFunction(id=>JSON.parse(localStorage.getItem('chat_history_'+id)||'[]').some(m=>m.proactiveFollowUp&&m.followUpRound===2),ROLE);
   assert.equal(prompts.length,1);assert.match(prompts[0],/第 2 次追问/);
   await page.getByText('等你有空再聊。',{exact:true}).waitFor();
   await page.waitForFunction(()=>!localStorage.getItem('chat_followup_request_lock'));
   // Simulate the next due time, then dispatch twice to exercise the
   // real scheduler entry and lock. No duplicate model requests.
   await page.evaluate(id=>{
    window.__followClock+=120*60000;
    // The first completion has already set dueAt=0; getFollowUpCandidate
    // observes round 2 and calculates the next due time from its timestamp.
    window.dispatchEvent(new CustomEvent('mao:conversation-open'));
    window.dispatchEvent(new CustomEvent('mao:conversation-open'));
   },ROLE);
   await page.waitForFunction(id=>JSON.parse(localStorage.getItem('chat_history_'+id)||'[]').some(m=>m.proactiveFollowUp&&m.followUpRound===3),ROLE);
   assert.equal(prompts.length,2);assert.match(prompts[1],/第 3 次追问/);
   await page.getByText('先忙你的吧。',{exact:true}).waitFor();
   await page.waitForFunction(()=>!localStorage.getItem('chat_followup_request_lock'));
   await page.evaluate(()=>{window.__followClock+=120*60000;window.dispatchEvent(new CustomEvent('mao:conversation-open'));});
   await page.waitForTimeout(1000);
   assert.equal(prompts.length,2);
   assert.equal(await page.evaluate(id=>JSON.parse(localStorage.getItem('chat_history_'+id)).length,OTHER),0);
   await ctx.close();
  }finally{await browser.close();}
 }}finally{await server.close();}
});
