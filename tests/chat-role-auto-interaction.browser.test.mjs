import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const BASE='https://mock-maomao.test/v1',ACCOUNT='MAO-FOUNDER000001',ROLE='interact_a';
test('role auto-interaction performs one genuine other-role comment in the normal R21 model request only when enabled',{timeout:180000},async()=>{
 const server=await startPwaBuiltServer({root:'dist'});
 try{for(const engine of [chromium,webkit]){
  const browser=await engine.launch(engine===chromium?{headless:true,executablePath:process.env.CHROMIUM_PATH||undefined}:{headless:true});
  try{
   const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block',reducedMotion:'reduce'});
   const prompts=[],responses=[];
   await ctx.route('**/*',async route=>{
    const req=route.request();
    if(req.url().startsWith(server.origin+'/'))return route.continue();
    if(!req.url().startsWith(BASE+'/'))return route.abort();
    const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST, OPTIONS'};
    if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
    const payload=JSON.parse(req.postData()||'{}');prompts.push(JSON.stringify(payload.messages));
    const content=responses.shift()||'自然回话。';
    if(payload.stream===false)return route.fulfill({status:200,headers:cors,json:{choices:[{message:{content}}]}});
    const body=String(content).match(/[\s\S]{1,8}/g).map(p=>'data: '+JSON.stringify({choices:[{delta:{content:p}}]})+'\n\n').join('')+'data: [DONE]\n\n';
    return route.fulfill({status:200,headers:{...cors,'Content-Type':'text/event-stream'},body});
   });
   await ctx.route(server.origin+'/api/accounts/me',route=>route.fulfill({json:{ok:true,account:{id:ACCOUNT,role:'super_admin',status:'active'}}}));
   const page=await ctx.newPage();
   await page.route('**/chat/v21/r21.html?**',async route=>{
    const response=await route.fetch();
    const source=await response.text(),tags='<meta name="mao-account-id" content="'+ACCOUNT+'"><meta name="mao-account-role" content="super_admin"><script src="/shared/js/mao-account-scope.js"></script>';
    const body=source.replace(/<head\b[^>]*>/i,h=>h+tags);assert.notEqual(body,source);
    return route.fulfill({response,body});
   });
   await ctx.addInitScript(({base,id})=>{
    if(localStorage.getItem('__interact_seed'))return;
    localStorage.setItem('__interact_seed','1');localStorage.setItem('myProfile',JSON.stringify({nickname:'本人'}));
    localStorage.setItem('ai_custom_characters',JSON.stringify([{id,name:'甲',persona:'INTERACT_PERSONA：温柔，按自己的感觉评论。',createdAt:1},{id:'interact_b',name:'乙',persona:'书生',createdAt:2},{id:'interact_c',name:'丙',persona:'花店',createdAt:3}]));
    const p={id:'interact_test',name:'测试',provider:'custom',baseUrl:base,apiKey:'synthetic',model:'mock',temperature:0.7,maxTokens:256};
    localStorage.setItem('api_profiles_v1',JSON.stringify([p]));localStorage.setItem('api_active_profile',p.id);localStorage.setItem('api_settings',JSON.stringify(p));
    const post=(id,authorId,visibility,content,extra={})=>({id,authorId,visibility,content,text:content,time:Date.now(),comments:0,commentList:[],likes:0,...extra});
    localStorage.setItem('moments',JSON.stringify([post('m_public','interact_b','public','PUBLIC_ROLE_POST 雨后的花朵可爱'),post('m_private','interact_b','private','PRIVATE_DENIED'),post('m_friend','interact_b','friends','UNVERIFIED_FRIEND_DENIED'),post('m_custom','interact_c','custom','CUSTOM_ROLE_POST',{visibleTo:[id]}),post('m_hidden_custom','interact_c','custom','WRONG_AUDIENCE_DENIED',{visibleTo:['interact_b']}),post('m_user','me','public','OWNER_POST_DENIED')]));
    localStorage.setItem('v21_chat_settings_'+id,JSON.stringify({roleAutoInteract:false}));
    localStorage.setItem('chat_auto_interact_'+id,'true');localStorage.setItem('chat_history_'+id,'[]');
   },{base:BASE,id:ROLE});
   page.setDefaultTimeout(18000);
   await page.goto(server.origin+'/chat/v21/r21.html?id='+ROLE+'&type=role',{waitUntil:'domcontentloaded'});
   await page.waitForFunction(id=>window.MaoV21Chat&&typeof window.go==='function'&&window.__MAO_ACCOUNT_SCOPE__?.ready===true&&window.__MAO_ACCOUNT_SCOPE__.accountId===id,ACCOUNT);
   await page.evaluate(id=>{MaoV21Chat.open({id,type:'role',name:'甲'});MaoV21Chat.refresh();window.openChat('甲','role',id);if(!document.querySelector('#p-chat.active'))window.go('chat');},ROLE);
   async function send(text,out){
    const previous=await page.evaluate(id=>JSON.parse(localStorage.getItem('chat_history_'+id)||'[]').length,ROLE),before=prompts.length;
    responses.push(out);
    await page.fill('#messageInput',text);await page.evaluate(()=>document.querySelector('#messageInput').closest('form').requestSubmit());
    await page.waitForFunction(({id,previous})=>JSON.parse(localStorage.getItem('chat_history_'+id)||'[]').length>=previous+2,{id:ROLE,previous});
    await page.waitForFunction(id=>!MaoV21Chat.isBusy(id),ROLE);
    assert.equal(prompts.length,before+1,'exactly one normal model request');
   }
   const post=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('moments')).find(p=>p.id==='m_public'));
   const wire='自然聊天正文。\n{"type":"moment_interact","postId":"m_public","text":"花朵好漂亮呀。"}\n[心声:看着花很开心]';
   await send('下午好',wire);
   assert.equal((await post()).commentList.length,0);assert.doesNotMatch(prompts[0],/可选角色间动态互动/);
   await page.evaluate(()=>window.go('chatSettings'));
   const row=page.locator('#p-chatSettings button.setting-row').filter({hasText:'角色自动互动'});
   const folder=row.locator('xpath=ancestor::div[contains(concat(" ", normalize-space(@class), " "), " folder ")][1]');
   if(!(await folder.getAttribute('class')).includes(' open'))await folder.locator('.folder-head .folder-sign').click();
   await row.click();await page.evaluate(()=>window.go('chat'));
   await send('今天天气不错',wire);
   assert.match(prompts[1],/INTERACT_PERSONA/);assert.match(prompts[1],/可选角色间动态互动/);
   const section=prompts[1].split('【可选角色间动态互动】')[1].split('[应用内动作协议 v2]')[0];
   assert.match(section,/PUBLIC_ROLE_POST/);assert.match(section,/CUSTOM_ROLE_POST/);
   assert.doesNotMatch(section,/PRIVATE_DENIED|UNVERIFIED_FRIEND_DENIED|WRONG_AUDIENCE_DENIED|OWNER_POST_DENIED/);
   const saved=await post();assert.equal(saved.content,'PUBLIC_ROLE_POST 雨后的花朵可爱');assert.equal(saved.commentList.length,1);
   assert.equal(saved.commentList[0].authorId,ROLE);assert.equal(saved.commentList[0].content,'花朵好漂亮呀。');
   await send('还在看花吗',wire);
   assert.equal((await post()).commentList.length,1);
   const raw=await page.evaluate(id=>JSON.parse(localStorage.getItem('chat_history_'+id)||'[]'),ROLE);
   assert.ok(raw.some(m=>m.text==='自然聊天正文。'));assert.ok(!raw.some(m=>String(m.text).includes('moment_interact')));
   await ctx.close();
  }finally{await browser.close();}
 }}finally{await server.close();}
});
