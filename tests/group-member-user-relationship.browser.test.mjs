import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

for(const [name,engine] of Object.entries({chromium,webkit})) test('R21 group member relationship is scoped to this speaker, group and account: '+name,{timeout:150000},async()=>{
 const server=await startPwaBuiltServer();let browser;
 try{
  const exe=name==='webkit'?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH;
  browser=await engine.launch({...(exe?{executablePath:exe}:{}),...(name==='chromium'?{args:['--no-sandbox']}:{})});
  const ctx=await browser.newContext({...devices[name==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
  const p=await ctx.newPage();p.setDefaultTimeout(12000);
  let account='MAO-AAAAAAAAAAAA';const requests=[];
  await ctx.route('**/*',async r=>{
   const u=new URL(r.request().url());if(['data:','blob:'].includes(u.protocol))return r.continue();
   if(u.origin!==server.origin)return r.abort();
   if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});
   if(u.pathname==='/fixture-provider/chat/completions'){requests.push(r.request().postDataJSON());return r.fulfill({contentType:'text/event-stream',body:'data: {"choices":[{"delta":{"content":"收到"}}]}\n\ndata: [DONE]\n\n'});}
   if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});
   if(!u.pathname.endsWith('.html'))return r.continue();
   const res=await r.fetch(),html=await res.text(),tags='<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>';
   return r.fulfill({response:res,body:html.replace(/<head\b[^>]*>/i,z=>z+tags)});
  });
  async function mount(id){
   await p.goto(server.origin+'/chat/v21/r21.html?type=group&id='+id,{waitUntil:'domcontentloaded'});
   await p.waitForFunction(a=>window.__MAO_ACCOUNT_SCOPE__?.ready===true&&window.__MAO_ACCOUNT_SCOPE__.accountId===a,account);
  }
  async function seed(){
   await mount('G1');
   await p.evaluate(({origin,account})=>{
    if(localStorage.getItem('__group_relation_fixture')===account)return;
    localStorage.setItem('__group_relation_fixture',account);
    const roles=[{id:'A',name:'阿青',persona:'温和的绘图员'},{id:'B',name:'阿禾',persona:'话少的校对员'}];
    const group=(id,settings={},meta={})=>({id,name:id,groupName:id,type:'group',ownerId:'__user',userMembership:'joined',settings:{autoTalkEnabled:false,autoTalkTotalRounds:1,...settings},members:roles.map((r,i)=>({id:r.id,name:r.name,type:'character',meta:i?{relation:'他人专属备注'}:{...meta}}))});
    localStorage.setItem('ai_custom_characters',JSON.stringify(roles));localStorage.setItem('myProfile',JSON.stringify({nickname:'本人'}));
    localStorage.setItem('phone_groups',JSON.stringify([group('G1'),group('G2',{},{relation:'同群以外的搭档'}),group('G3',{secretIdentity:true},{relation:'秘密身份的备注'}),group('G4',{spectatorMode:true},{relation:'旁观时的备注'}),group('G5',{},{secretIdentity:true,relation:'成员匿名备注'})]));
    const profile={id:'fixture',apiKey:'synthetic',baseUrl:origin+'/fixture-provider',model:'fixture',provider:'custom'};
    localStorage.setItem('api_profiles_v1',JSON.stringify([profile]));localStorage.setItem('api_active_profile',profile.id);localStorage.setItem('api_settings',JSON.stringify(profile));
   },{origin:server.origin,account});
  }
  async function enter(id){
   await mount(id);await p.locator('#p-chat.active').waitFor();
   await p.waitForFunction(id=>window.MaoV21Chat?.current?.()?.id===id,id);
  }
  const settings=p.locator('#p-groupSettings.active');
  async function fields(member='A'){
   await p.locator('#p-chat.active .chat-head > button:last-child').tap();
   await settings.waitFor();const folder=settings.locator('.folder').filter({has:p.locator('.folder-head').filter({hasText:'群聊玩法'})});
   if(!await folder.evaluate(x=>x.classList.contains('open')))await folder.locator('.folder-head').tap();
   await folder.locator('.setting-row').filter({hasText:'成员关系与熟悉度'}).tap();
   await p.locator('button[onclick*="v21R4GroupMemberFields"]').filter({hasText:member==='A'?'阿青':'阿禾'}).tap();
   await p.locator('#r4MemberFamiliarity').waitFor();
  }
  async function save(relation,fam){
   await p.locator('#r4MemberRelation').fill(relation);await p.locator('#r4MemberFamiliarity').fill(fam);
   await p.locator('button[onclick*="v21R4GroupMemberSave"]').tap();
   await p.locator('#r4MemberFamiliarity').waitFor({state:'hidden'});
  }
  async function ask(id,member='A'){
   await enter(id);const before=requests.length;
   const count=await p.evaluate(id=>JSON.parse(localStorage.getItem('chat_history_'+id)||'[]').filter(m=>m.role==='assistant').length,id);
   await p.locator('#messageInput').fill('@'+(member==='A'?'阿青':'阿禾')+' 说说今天的安排');
   await p.locator('#p-chat.active .composer-row button[type=submit]').tap();
   await p.waitForFunction(({id,count})=>JSON.parse(localStorage.getItem('chat_history_'+id)||'[]').filter(m=>m.role==='assistant').length>count,{id,count});
   assert.equal(requests.length,before+1);return requests.at(-1).messages.filter(m=>m.role==='system').map(m=>m.content).join('\n');
  }
  await seed();await enter('G1');await fields();await save('排练室的老搭档','73');
  await enter('G1');await fields();assert.equal(await p.locator('#r4MemberRelation').inputValue(),'排练室的老搭档');assert.equal(await p.locator('#r4MemberFamiliarity').inputValue(),'73');
  let text=await ask('G1');assert.match(text,/排练室的老搭档/);assert.match(text,/熟悉度：73\/100/);assert.doesNotMatch(text,/他人专属备注|同群以外的搭档/);
  text=await ask('G1','B');assert.match(text,/他人专属备注/);assert.doesNotMatch(text,/排练室的老搭档|熟悉度：73\/100/);
  text=await ask('G2');assert.match(text,/同群以外的搭档/);assert.doesNotMatch(text,/排练室的老搭档/);
  assert.doesNotMatch(await ask('G3'),/秘密身份的备注|他人专属备注/);
  assert.doesNotMatch(await ask('G4'),/旁观时的备注|他人专属备注/);
  assert.doesNotMatch(await ask('G5'),/成员匿名备注|他人专属备注/);
  await p.evaluate(()=>localStorage.setItem('system-terminal-role-depth-preview',JSON.stringify({version:1,depth:4,mode:'balanced',sources:['protocol','worldbook','memory']})));
  assert.doesNotMatch(await ask('G1'),/排练室的老搭档|熟悉度：73\/100/);
  await p.evaluate(()=>localStorage.removeItem('system-terminal-role-depth-preview'));
  account='MAO-BBBBBBBBBBBB';await seed();await enter('G1');await fields();assert.equal(await p.locator('#r4MemberRelation').inputValue(),'');
  await save('初次见面的邻居','0');text=await ask('G1');assert.match(text,/初次见面的邻居/);assert.match(text,/熟悉度：0\/100/);assert.doesNotMatch(text,/排练室的老搭档/);
  account='MAO-AAAAAAAAAAAA';await enter('G1');await fields();assert.equal(await p.locator('#r4MemberFamiliarity').inputValue(),'73');
  await save('','');await enter('G1');await fields();assert.equal(await p.locator('#r4MemberFamiliarity').inputValue(),'');
  text=await ask('G1');assert.doesNotMatch(text,/\[本群发言者与用户的关系\]|熟悉度：0\/100|排练室的老搭档|初次见面的邻居/);
  assert.equal(requests.length,9);
  await p.evaluate(() => {
    const roles = ['A','B','C','D'].map((id,i) => ({id,name:i<2?'同 名[甲]':id,persona:'成员'+id}));
    localStorage.setItem('ai_custom_characters',JSON.stringify(roles));
    localStorage.setItem('phone_groups',JSON.stringify([{id:'G6',name:'点名',type:'group',ownerId:'__user',
      userMembership:'joined',settings:{autoTalkEnabled:false,autoTalkTotalRounds:1},members:roles.map(r=>({...r,type:'character'}))}]));
  });
  await enter('G6');
  const composer = p.locator('#messageInput');
  await composer.fill('@');
  await p.locator('#r8Members button').filter({hasText:'同 名[甲] · B'}).tap();
  await composer.press('End');
  await p.keyboard.insertText('说说看');
  await p.locator('#p-chat.active .composer-row button[type=submit]').tap();
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('chat_history_G6')||'[]').some(m=>m.role==='assistant'));
  const rows = await p.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_G6')));
  assert.deepEqual(rows.find(m=>m.role==='user').mentionIds,['B']);
  assert.equal(rows.find(m=>m.role==='assistant').memberId,'B');
  await composer.fill('@A @B @C @D 请回答');
  await p.locator('#p-chat.active .composer-row button[type=submit]').tap();
  await p.getByText('一次最多点名 3 人，请分开发送。').waitFor();
  assert.equal(await composer.inputValue(),'@A @B @C @D 请回答');
  assert.equal(requests.length,10);
  // A saved structured mention must survive the cross-page retry lock.
  // The label alone is ambiguous, so retry must use the preserved member ID.
  await p.evaluate(()=>{
    const key='chat_history_G6', history=JSON.parse(localStorage.getItem(key)||'[]');
    history.push({mid:'structured-retry-761',role:'user',type:'text',text:'@同 名[甲] 再试一次',
      mentionIds:['B'],sendFailed:true,sendFailedReason:'api-error',time:Date.now()});
    localStorage.setItem(key,JSON.stringify(history));
    window.MaoV21Chat.refresh();
  });
  const retry=await p.evaluate(()=>window.MaoV21Chat.retryMessage('structured-retry-761'));
  assert.equal(retry.ok,true,JSON.stringify(retry));
  const retried=await p.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_G6')));
  assert.equal(retried.at(-1).memberId,'B');
  assert.deepEqual(retried.find(m=>m.mid==='structured-retry-761').mentionIds,['B']);
  assert.equal(retried.find(m=>m.mid==='structured-retry-761').retryCompleted,true);
  assert.equal(retried.find(m=>m.mid==='structured-retry-761').sendFailed,undefined);
  const repeated=await p.evaluate(()=>window.MaoV21Chat.retryMessage('structured-retry-761'));
  assert.equal(repeated.code,'RETRY_ALREADY_HANDLED');
  assert.equal(requests.length,11);
  await ctx.close();
 }finally{await browser?.close();await server.close();}
});
