import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const BASE='https://mock-maomao.test/v1', ROLE='role_human_qa', GROUP='group_human_qa';
test('persona-led normal text, optional typo and own recall stay in the correct conversation and survive reload',{timeout:180000},async()=>{
 const server=await startPwaBuiltServer({root:'dist'});
 try{for(const engine of [chromium,webkit]){
  const browser=await engine.launch({headless:true});
  try{
   const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block',reducedMotion:'reduce'});
   const queue=[],prompts=[];
   await context.route('**/*',async route=>{
    const req=route.request();
    if(req.url().startsWith(server.origin+'/'))return route.continue();
    if(!req.url().startsWith(BASE+'/'))return route.abort();
    const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST, OPTIONS'};
    if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
    const payload=JSON.parse(req.postData()||'{}');prompts.push(payload.messages?.find(m=>m.role==='system')?.content||'');
    const text=queue.length?queue.shift():'正常回话。';
    const body=String(text).match(/[\s\S]{1,5}/g).map(content=>'data: '+JSON.stringify({choices:[{delta:{content}}]})+'\n\n').join('')+'data: [DONE]\n\n';
    return route.fulfill({status:200,headers:{...headers,'Content-Type':'text/event-stream'},body});
   });
   await context.addInitScript(({role,group,base})=>{
    if(localStorage.getItem('__human_seed'))return;
    localStorage.setItem('__human_seed','1');localStorage.setItem('myProfile',JSON.stringify({nickname:'本人'}));
    const person={id:role,name:'严谨的测试角色',persona:'重视准确，偶尔犹豫，不强制打错字。',createdAt:1};
    localStorage.setItem('ai_custom_characters',JSON.stringify([person,{id:'other_human',name:'另一角色'}]));
    localStorage.setItem('phone_groups',JSON.stringify([{id:group,name:'测试群',groupName:'测试群',type:'group',ownerId:'__user',userMembership:'joined',members:[{...person,type:'character'}],settings:{secretIdentity:true,autoTalkEnabled:false}}]));
    const p={id:'human_test_profile',name:'测试',provider:'custom',baseUrl:base,apiKey:'synthetic',model:'mock',temperature:0.7,maxTokens:256};
    localStorage.setItem('api_profiles_v1',JSON.stringify([p]));localStorage.setItem('api_active_profile',p.id);localStorage.setItem('api_settings',JSON.stringify(p));
    localStorage.setItem('chat_history_'+role,'[]');localStorage.setItem('chat_history_'+group,'[]');localStorage.setItem('chat_history_other_human','[]');
   },{role:ROLE,group:GROUP,base:BASE});
   const page=await context.newPage();page.setDefaultTimeout(12000);
   async function open(id,type){
    await page.goto(server.origin+'/chat/v21/r21.html?id='+id+'&type='+type,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.MaoV21Chat&&typeof window.go==='function');
    await page.evaluate(({id,type})=>{window.MaoV21Chat.open({id,type,name:type==='group'?'测试群':'严谨的测试角色'});window.MaoV21Chat.refresh();window.openChat(type==='group'?'测试群':'严谨的测试角色',type,id);if(!document.querySelector('#p-chat.active'))window.go('chat');},{id,type});
   }
   const history=id=>page.evaluate(id=>JSON.parse(localStorage.getItem('chat_history_'+id)||'[]'),id);
   async function send(id,user,response,expected){
    const before=(await history(id)).length,requestCount=prompts.length;
    queue.push(response);
    await page.fill('#messageInput',user);await page.evaluate(()=>document.querySelector('#messageInput').closest('form').requestSubmit());
    await page.waitForFunction(({id,before,expected})=>{
     const list=JSON.parse(localStorage.getItem('chat_history_'+id)||'[]');
     return list.length>=before+1+expected && list.at(-1)?.role==='assistant';
    },{id,before,expected});
    await page.waitForFunction(id=>!window.MaoV21Chat.isBusy(id),id);
    const raw=(await history(id)).slice(before);
    assert.equal(prompts.length-requestCount,1,'no extra model request');
    assert.equal(raw[0].role,'user');assert.equal(raw[0].text,user);
    return raw.slice(1);
   }
   await open(ROLE,'role');
   const normal=await send(ROLE,'今天好吗','很好，谢谢。\n[心声:今天我很平静。]',1);
   assert.equal(normal.length,1);assert.equal(normal[0].type??'text','text');
   assert.ok(prompts.at(-1).includes('当前发言角色自己的人设'));
   assert.equal(await page.locator('#chatStream .mao-role-thought').count(),0);
   assert.ok(normal[0].innerVoice.includes('今天我很平静'));
   const setThought=async(want)=>{
    await page.locator('#p-chat.active .chat-head > button:last-child').click();
    const header=page.locator('#p-chatSettings .folder-head').filter({hasText:'消息偏好'});
    const control=page.locator('#p-chatSettings .setting-row').filter({hasText:'角色思考'});
    if(!await header.evaluate(el=>el.parentElement.classList.contains('open')))await header.click();
    await control.waitFor({state:'visible'});
    const on=(await control.innerText()).includes('[ ON ]');
    if(on!==want)await control.click();
    assert.equal((await control.innerText()).includes('[ ON ]'),want);
    await page.locator('#p-chatSettings header button').filter({hasText:'[ BACK ]'}).click();
    await page.locator('#p-chat').waitFor({state:'visible'});
   };
   await setThought(true);
   assert.equal(await page.evaluate(()=>window.MaoV21Chat.chatSettings('other_human').roleThoughtDisplay),false);
   const withThought=await send(ROLE,'想我了吗','[角色思考:我其实一直在等她。]\n当然想你。\n[心:我没敢说刚刚有点想念。]',1);
   assert.equal(withThought[0].roleThoughtDisplay,true);
   assert.equal(withThought[0].roleThoughtText,'我其实一直在等她。');assert.equal(withThought[0].innerVoice,'我没敢说刚刚有点想念。');assert.equal(withThought[0].text,'当然想你。');
   assert.ok(prompts.at(-1).includes('可折叠的角色内心独白'));
   const thought=page.locator('#chatStream details.mao-role-thought');
   await thought.waitFor({state:'visible'});
   assert.equal(await thought.count(),1);
   assert.equal(await thought.getAttribute('open'),null);
   await thought.locator('summary').click();
   assert.equal(await thought.getAttribute('open'),'');
   assert.match(await thought.locator('p').innerText(),/我其实一直在等她/);
   assert.ok(!(await page.locator('#chatStream .msg-body').allTextContents()).join(' ').includes('我其实一直在等她'));
   await open(ROLE,'role');
   await thought.waitFor({state:'visible'});
   assert.equal(await thought.getAttribute('open'),null);
   // Alternate compatible JSON fields and provider reasoning are checked through
   // the real settings toggle, streamed model adapter and stored chat history.
   const second=await send(ROLE,'说点什么','<think>[角色思考:不允许显示的模型推理]</think>【角色思考：我得放轻松一点】\n我会慢慢说。\n（心聲：其实我并不紧张。）',1);
   assert.equal(second[0].text,'我会慢慢说。');assert.equal(second[0].roleThoughtText,'我得放轻松一点');assert.equal(second[0].innerVoice,'其实我并不紧张。');
   assert.ok(!JSON.stringify(await history(ROLE)).includes('不允许显示的模型推理'));
   assert.equal(await thought.count(),2);
   const structured=await send(ROLE,'说个小约定','{"text":"那就明天见。","roleThought":"我很期待。","heart":"记着明天。","reasoning_content":"模型内部不应该显示"}',1);
   assert.equal(structured[0].text,'那就明天见。');assert.equal(structured[0].roleThoughtText,'我很期待。');assert.equal(structured[0].innerVoice,'记着明天。');
   assert.equal(await thought.count(),3);assert.ok(!JSON.stringify(await history(ROLE)).includes('模型内部不应该显示'));
   const beforeOff=JSON.stringify(await history(ROLE));
   await setThought(false);
   assert.equal(await thought.count(),0);assert.equal(JSON.stringify(await history(ROLE)),beforeOff);
   const off=await send(ROLE,'今天真开心','[角色思考:关闭后不会存入的内容]\n真替你高兴！\n[心:她今天好开心。]',1);
   assert.equal(off[0].text,'真替你高兴！');assert.equal(off[0].innerVoice,'她今天好开心。');assert.ok(!off[0].roleThoughtText);assert.equal(await thought.count(),0);

   assert.ok((await history(ROLE)).some(m=>m.roleThoughtText==='我其实一直在等她。'&&m.innerVoice==='我没敢说刚刚有点想念。'));

   const typo=await send(ROLE,'晚安','{"type":"chat_typo","text":"晚安哇哇","correction":"晚安哇"}',2);
   assert.equal(typo[0].text,'晚安哇哇');assert.equal(typo[0].roleTypingSlip,true);assert.equal(typo[1].text,'晚安哇');
   assert.ok(typo.every(m=>m.role==='assistant'));
   const rec=await send(ROLE,'想说什么','{"type":"chat_recall","text":"不保留的内容"}\n还是明天再说吧。',2);
   assert.equal(rec[0].type,'recalled');assert.equal(rec[0].text,'');assert.equal(rec[1].text,'还是明天再说吧。');
   assert.ok(!JSON.stringify(await history(ROLE)).includes('不保留的内容'));
   await page.locator('#chatStream').getByText(/严谨的测试角色.*撤回了一条消息/).waitFor();
   const only=await send(ROLE,'再说一次','{"type":"chat_recall","text":"仅撤回的内容"}',1);
   assert.equal(only[0].type,'recalled');assert.equal(only[0].content,'');
   const invalid=await send(ROLE,'不许删我的话','{"type":"chat_recall","text":"不执行","targetMid":"user"}\n我知道了。',1);
   assert.equal(invalid.length,1);assert.equal(invalid[0].type??'text','text');
   const raw=await history(ROLE);assert.ok(raw.some(m=>m.role==='user'&&m.text==='不许删我的话'));
   assert.ok(raw.filter(m=>m.type==='recalled').every(m=>m.role==='assistant'&&m.text===''));
   await open(ROLE,'role');
   assert.equal((await history(ROLE)).filter(m=>m.type==='recalled').length,2);
   assert.ok(!JSON.stringify(await history('other_human')).includes('撤回'));
   await open(GROUP,'group');
   const groupReply=await send(GROUP,'群里好','{"type":"chat_recall","text":"群内短句"}\n你们好。',2);
   assert.equal(groupReply[0].memberId,ROLE);assert.equal(groupReply[0].type,'recalled');
   await page.locator('#chatStream').getByText(/成员 01.*撤回了一条消息/).waitFor();
   assert.ok(!(await page.locator('#chatStream').innerText()).includes('严谨的测试角色'));
   assert.ok(!JSON.stringify(await history(GROUP)).includes('群内短句'));
   await context.close();
  }finally{await browser.close();}
 }}finally{await server.close();}
});
