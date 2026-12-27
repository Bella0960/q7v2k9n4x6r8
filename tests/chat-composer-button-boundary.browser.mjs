import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit';
const baseline=process.env.BASELINE==='1';
const server=await startPwaBuiltServer({root:'dist'});
const browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
const model='https://mock-maomao.test/v1', account='MAO-TESTTESTTEST0001';
try {
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:apple?{width:390,height:844}:{width:411,height:818},serviceWorkers:'block',reducedMotion:'reduce'});
 const posts=[];
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url());
  if(u.origin===server.origin){if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});if(/^\/api\//.test(u.pathname))return r.fulfill({json:{ok:false}});return r.continue();}
  if(u.origin!==new URL(model).origin)return r.abort();
  if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}});
  posts.push(r.request().postDataJSON());const text='合成回复序号 '+(posts.length===10?9:posts.length);
  return r.fulfill({status:200,headers:{'Access-Control-Allow-Origin':'*','Content-Type':'text/event-stream'},body:'data: '+JSON.stringify({choices:[{delta:{content:text},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n'});
 });
 await ctx.addInitScript(({model})=>{
  if(localStorage.getItem('__composer_seed'))return;localStorage.setItem('__composer_seed','1');
  localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'A',name:'测试角色',persona:'合成角色'},{id:'B',name:'别的角色',persona:'合成角色B'}]));localStorage.setItem('myProfile',JSON.stringify({nickname:'合成本人'}));
  localStorage.setItem('v21_chat_settings_A',JSON.stringify({autoChat:false,textSnow:false,multiBubble:false}));
  const c={id:'mock',name:'mock',provider:'custom',baseUrl:model,apiKey:'synthetic-only',model:'mock',maxTokens:512};localStorage.setItem('api_profiles_v1',JSON.stringify([c]));localStorage.setItem('api_active_profile','mock');localStorage.setItem('api_settings',JSON.stringify(c));
  localStorage.setItem('chat_history_A',JSON.stringify([{mid:'seed',role:'assistant',type:'text',time:1700000000000,text:'旧的角色消息'}]));
 },{model});
 const page=await ctx.newPage();page.setDefaultTimeout(25000);
 await page.goto(server.origin+'/chat/v21/r21.html?chat=A&type=role&name='+encodeURIComponent('测试角色'));
 await page.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='A'&&document.querySelector('#chatStream')?.textContent.includes('旧的角色消息'));
 const input=page.locator('#messageInput'),send=page.locator('#p-chat .send-pair .send'),gen=page.locator('#p-chat .send-pair .gen');
 const rows=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_A')||'[]'));
 const idle=()=>page.waitForFunction(()=>!MaoV21Chat.isBusy('A'));
 const after=async n=>{await page.waitForFunction(n=>JSON.parse(localStorage.getItem('chat_history_A')||'[]').some(m=>m.text==='合成回复序号 '+n),n);await idle();};
 const hits=await page.evaluate(()=>{const a=document.querySelector('#p-chat .gen'),b=document.querySelector('#p-chat .send');let x=a.getBoundingClientRect(),y=b.getBoundingClientRect();function check(el,r){return [r.left+2,r.left+r.width/2,r.right-2].every(xx=>{const hit=document.elementFromPoint(xx,r.top+r.height/2);return hit===el||el.contains(hit)})}return {gen:check(a,x),send:check(b,y),separated:x.right<=y.left,genType:a.type,sendType:b.type}});
 assert.deepEqual(hits,{gen:true,send:true,separated:true,genType:'button',sendType:'submit'});
 await send.tap();await page.waitForTimeout(1700);assert.equal(posts.length,0);assert.equal((await rows()).length,1);
 await input.fill('  ');await send.tap();await page.waitForTimeout(300);assert.equal(posts.length,0);assert.equal((await rows()).length,1);
 await input.fill('草稿不可被 GEN 发送');await gen.tap();await after(1);assert.equal(posts.length,1);assert.equal(await input.inputValue(),'草稿不可被 GEN 发送');assert.equal((await rows()).filter(m=>m.role==='user').length,0);
 await input.fill('SEND 正式发送这一句');await send.tap();await after(2);assert.equal(posts.length,2);assert.equal((await rows()).filter(m=>m.role==='user').length,1);assert.ok((await rows()).some(m=>m.role==='user'&&m.text==='SEND 正式发送这一句'));assert.equal(await input.inputValue(),'');
 await send.tap();await page.waitForTimeout(1700);assert.equal(posts.length,2);console.log('PASS blank SEND 0 calls, GEN 1 call with draft preserved, typed SEND persists exactly once before reply; actual distinct hit targets',apple?'WebKit':'Chromium');
 // Real asynchronous auto continuation after a typed send. Switch setting off
 // as soon as its first reply is committed; the old queued task must not fire.
 await page.evaluate(()=>{const key='v21_chat_settings_A',x=JSON.parse(localStorage.getItem(key));x.autoChat=true;localStorage.setItem(key,JSON.stringify(x));});
 await input.fill('开启自动接话后测试关闭');await send.tap();await after(3);
 await page.evaluate(()=>{const key='v21_chat_settings_A',x=JSON.parse(localStorage.getItem(key));x.autoChat=false;localStorage.setItem(key,JSON.stringify(x));window.dispatchEvent(new CustomEvent('mao:chat-setting-change',{detail:{id:'A',key:'autoChat',value:false}}));});
 await send.tap();await page.waitForTimeout(2300);await idle();console.log('after disabling autoChat and tapping empty SEND, provider calls=',posts.length);
 if(baseline){assert.equal(posts.length,4,'baseline old auto continuation should reproduce extra reply');}else {
  assert.equal(posts.length,3,'disabling automatic chat cancels pending continuation; empty SEND does not invoke API');
  await page.evaluate(()=>{const key='v21_chat_settings_A',x=JSON.parse(localStorage.getItem(key));x.autoChat=true;localStorage.setItem(key,JSON.stringify(x));});
  await input.fill('允许自动聊天时保持一次追问');await send.tap();await after(4);await after(5);await page.waitForTimeout(1900);assert.equal(posts.length,5);
  await input.fill('手动继续不应重复自动接话');await send.tap();await after(6);await gen.tap();await after(7);await page.waitForTimeout(1900);assert.equal(posts.length,7);
  await input.fill('其他窗口已接话');await send.tap();await after(8);
  await page.evaluate(()=>{
    const rows=JSON.parse(localStorage.getItem('chat_history_A'));
    rows.push({mid:'cloud_7',role:'assistant',type:'text',text:'其他设备的新回复',time:Date.now()});
    localStorage.setItem('chat_history_A',JSON.stringify(rows));
  });
  await page.waitForTimeout(2100);await idle();
  assert.equal(posts.length,8,'a newer cloud reply supersedes queued continuation');
  await input.fill('自动追问重复原文');await send.tap();await after(9);
  await page.waitForTimeout(2300);await idle();assert.equal(posts.length,10);
  assert.equal((await rows()).filter(x=>x.text==='合成回复序号 9').length,1);
  await input.fill('离开聊天时停止自动接话');await send.tap();await after(11);await page.locator('#p-chat .chat-head button').filter({hasText:'MENU'}).tap();await page.waitForFunction(()=>window.__MAO_V21_R21_STATE__.page==='chatSettings');await page.waitForTimeout(1900);assert.equal(posts.length,11);
  console.log('PASS explicitly enabled auto chat still one, manual GEN replaces queued automatic follow-up, leaving chat cancels follow-up');
 }
 await ctx.close();
}finally{await browser.close();await server.close();}
