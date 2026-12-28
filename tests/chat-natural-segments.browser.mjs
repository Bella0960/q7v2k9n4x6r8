import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit';
const server=await startPwaBuiltServer({root:'dist'});
const browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
const model='https://mock-maomao.test/v1', account='MAO-TESTTESTTEST0001';
const long='到家了。今天刚好下雨，路上堵车。先洗澡，等会儿再找你。';
const segments=['嗯。','我说真的。今天有点累。','等你忙完再聊，晚一点也行。'];
const code='这是示例：\n```js\nlet a=1;\n\nlet b=2;\n```';
const pokeWire=JSON.stringify({type:'poke',targetId:'user',verb:'pat'});
const pokeExample='示例代码：\n```json\n'+pokeWire+'\n```';
const shots=[
 {text:long+'\n【角色心声：藏起那张蓝色车票】',expected:[long]},
 {text:segments.join('\n\n'),expected:segments},
 {text:segments.join('\n'),expected:segments},
 {text:segments.join('\n\n'),expected:[segments.join('\n')]},
 {text:code,expected:[code]},
 {text:'Hello! Fine.\n[中译:你好！很好。]',expected:['Hello! Fine.']},
 {text:segments.join('\n\n')+'\n'+JSON.stringify({type:'voice',duration:8,transcript:'一句语音。'}),expected:segments},
 {text:segments.join('\n\n')+'\n'+pokeWire+'\n[心声:想逗你开心]',expected:segments},
 {text:pokeExample,expected:[pokeExample]},
 {text:segments.join('\n\n')+'\n'+JSON.stringify({type:'poke',targetId:'B',verb:'poke'}),expected:segments},
 {text:long+'\n[角色心聲:收好紫色书签]',expected:[long]}
];
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:apple?{width:390,height:844}:{width:411,height:818},serviceWorkers:'block',reducedMotion:'reduce'});
 const posts=[];
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url());
  if(u.origin===server.origin){if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});if(/^\/api\//.test(u.pathname))return r.fulfill({json:{ok:false}});return r.continue();}
  if(u.origin!==new URL(model).origin)return r.abort();
  if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}});
  const shot=shots[posts.length];posts.push(r.request().postDataJSON());assert.ok(shot,'unexpected additional provider request');
  const body=shot.text.match(/[\s\S]{1,6}/g).map(content=>'data: '+JSON.stringify({choices:[{delta:{content}}]})+'\n\n').join('')+'data: [DONE]\n\n';
  return r.fulfill({status:200,headers:{'Access-Control-Allow-Origin':'*','Content-Type':'text/event-stream'},body});
 });
 await ctx.addInitScript(({model})=>{
  if(localStorage.getItem('__natural_seed'))return;localStorage.setItem('__natural_seed','1');
  localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'A',name:'测试角色',persona:'合成角色A，表达随语义自然变化'},{id:'B',name:'别的角色',persona:'合成角色B，简短'}]));
  localStorage.setItem('phone_groups',JSON.stringify([{id:'G',name:'测试群',groupName:'测试群',type:'group',members:[{id:'A',name:'测试角色',type:'character'},{id:'B',name:'别的角色',type:'character'}],settings:{autoTalkEnabled:false}}]));
  localStorage.setItem('myProfile',JSON.stringify({nickname:'合成本人'}));
  localStorage.setItem('v21_chat_settings_A',JSON.stringify({autoChat:false,textSnow:false}));
  const c={id:'mock',name:'mock',provider:'custom',baseUrl:model,apiKey:'synthetic-only',model:'mock',maxTokens:1024};localStorage.setItem('api_profiles_v1',JSON.stringify([c]));localStorage.setItem('api_active_profile','mock');localStorage.setItem('api_settings',JSON.stringify(c));
  localStorage.setItem('chat_history_A',JSON.stringify([{mid:'seed',role:'assistant',type:'text',time:1700000000000,text:'旧的角色消息'}]));
  localStorage.setItem('chat_history_G','[]');
 },{model});
 const page=await ctx.newPage();page.setDefaultTimeout(30000);
 async function open(id,type='role'){
  await page.goto(server.origin+'/chat/v21/r21.html?chat='+id+'&type='+type+'&name='+encodeURIComponent(type==='group'?'测试群':'测试角色'));
  await page.waitForFunction(id=>window.MaoV21Chat?.current()?.id===id,id);
 }
 await open('A');
 const rows=id=>page.evaluate(id=>JSON.parse(localStorage.getItem('chat_history_'+id)||'[]'),id);
 async function setMode(mode,multi=true){await page.evaluate(({mode,multi})=>{
  const k='v21_chat_settings_A',x=JSON.parse(localStorage.getItem(k));x.bubbleMode=mode;x.multiBubble=multi;localStorage.setItem(k,JSON.stringify(x));
 },{mode,multi})}
 async function turn(idx,id='A',mention=''){
  const before=await rows(id),seen=new Set(before.map(m=>m.mid));
  await page.locator('#messageInput').fill(mention+'测试 '+idx);await page.locator('#p-chat .send-pair .send').tap();
  await page.waitForFunction(({id,seen})=>JSON.parse(localStorage.getItem('chat_history_'+id)||'[]').some(m=>m.role==='assistant'&&!seen.includes(m.mid)),{id,seen:[...seen]});
  await page.waitForFunction(id=>!window.MaoV21Chat.isBusy(id),id);
  const fresh=(await rows(id)).filter(m=>m.role==='assistant'&&!seen.has(m.mid));
  const text=fresh.filter(m=>!m.type||m.type==='text');
  assert.deepEqual(text.map(m=>m.text),shots[idx].expected);
  assert.doesNotMatch(await page.locator("#p-chat").innerText(),/藏起那张蓝色车票|收好紫色书签/);
  assert.equal(new Set(fresh.map(m=>m.mid)).size,fresh.length);
  assert.equal(new Set(text.map(m=>m.turnId)).size,1);
  assert.equal(posts.length,idx+1,'one provider request per explicit message, no extra split request');
  assert.match(JSON.stringify(posts[idx]),/本轮消息节奏/);
  return fresh;
 }
 await turn(0);await turn(1);
 await setMode('连续多条');await turn(2);
 await setMode('连续多条',false);await turn(3);
 await setMode('自动');await turn(4);
 await setMode('连续多条');const translated=await turn(5);assert.equal(translated[0].translation,'你好！很好。');
 await setMode('自动');const special=await turn(6);assert.equal(special.filter(m=>m.type==='voice').length,1);
 const poked=await turn(7);const event=poked.find(m=>m.type==='poke');
 assert.equal(poked.filter(m=>m.type==='poke').length,1);assert.equal(event.poke.actorId,'A');assert.equal(event.poke.targetId,'user');
 assert.ok(poked.every(m=>m.turnId===event.turnId));assert.equal(poked.filter(m=>!m.type||m.type==='text').at(-1).innerVoice,'想逗你开心');
 const literal=await turn(8);assert.equal(literal.filter(m=>m.type==='poke').length,0);
 const snapshot=await rows('A');await page.reload();await page.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='A');assert.deepEqual(await rows('A'),snapshot);
 assert.equal(snapshot[0].text,'旧的角色消息');
 await open('G','group');const alpha=await turn(9,'G','@测试角色 '),beta=await turn(10,'G','@别的角色 ');
 assert.ok(alpha.every(m=>m.memberId==='A'&&m.name==='测试角色'));
 const groupPoke=alpha.filter(m=>m.type==='poke');assert.equal(groupPoke.length,1);
 assert.equal(groupPoke[0].poke.actorId,'A');assert.equal(groupPoke[0].poke.targetId,'B');
 assert.ok(alpha.every(m=>m.turnId===groupPoke[0].turnId));
 assert.ok(beta.every(m=>m.memberId==='B'&&m.name==='别的角色'));
 assert.deepEqual(await rows('A'),snapshot,'group never modifies private history');
 const groupSnapshot=await rows('G');await page.reload();await page.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='G');assert.deepEqual(await rows('G'),groupSnapshot);
 console.log('PASS genuine R21 single/group natural boundaries, mode, code, translation, voice, sender ownership, refresh and exact request count',apple?'WebKit':'Chromium');
 await ctx.close();
}finally{await browser.close();await server.close();}
