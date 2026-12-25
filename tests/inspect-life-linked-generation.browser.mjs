import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
import {installLifeFixture} from './life-browser-scope.mjs';
const apple=process.env.ENGINE==='webkit';
const server=await startPwaBuiltServer();
const browser=await(apple?webkit:chromium).launch({executablePath:apple?undefined:process.env.CHROMIUM_PATH,args:apple?[]:['--no-sandbox']});
try{
 const context=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
 await context.route('**/*',route=>new URL(route.request().url()).origin===server.origin?route.continue():route.abort());await installLifeFixture(context);
 await context.addInitScript(origin=>{if(localStorage.getItem('_fixtureLifeLinked'))return;localStorage.setItem('_fixtureLifeLinked','1');
 localStorage.ai_custom_characters=JSON.stringify([{id:'role-a',name:'甲角色',persona:'合成甲独有人设，古籍修复学徒',relationship:'朋友',worldBookIds:['world-a']},{id:'role-b',name:'乙角色',persona:'乙独有人设，独立设计师'}]);
 localStorage.phone_worldbooks=JSON.stringify([{id:'world-a',name:'甲绑定世界书',content:'甲书店周三闭店'},{id:'world-b',name:'乙隐私世界书',content:'乙不应混入甲'}]);
 localStorage.api_profiles_v1=JSON.stringify([{id:'fixture',apiKey:'fixture-only',baseUrl:origin+'/never-call',model:'fixture'}]);localStorage.api_active_profile='fixture';},server.origin);
 const p=await context.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.goto(server.origin+'/inspect-phone/phone.html?id=role-a');await p.waitForFunction(()=>!!window.MaoInspectLife?.getDefault(),null,{polling:100});
 await p.evaluate(async()=>{const core=MaoInspectLife.getDefault();await core.events.record({type:'note.created',sourceApp:'notes',sourceEventId:'fixture-a-1',title:'甲确实去过旧书店',description:'旧书店真实生活事件'});
 // Actual role context through PhoneStorage; seed the same existing role history API used by chat.
 const history=[{role:'user',type:'text',text:'用户真实可见对话',time:Date.now()-6000},{role:'assistant',type:'text',text:'角色真实可见答复',time:Date.now()-5000},{role:'assistant',type:'text',text:'隐藏秘密不可发送',time:Date.now()-4000,hiddenInV21:true}];
 if(typeof PhoneStorage.saveChatHistory!=='function')throw Error('missing history API');PhoneStorage.saveChatHistory('role-a',history);
 window.fixtureLifeRequests=[];window.fixtureLifeSerial=0;
 PhoneAPI.completeJSON=async opts=>{window.fixtureLifeRequests.push(opts.user);const n=++window.fixtureLifeSerial;return {ok:true,data:{contacts:[{id:'user',name:'我',messages:[{side:'ai',text:'模型捏造的用户话不应出现',time:Date.now()-1000}]},{id:'npc-friend',name:'修复室好友',relationship:'同事',messages:[{side:'ai',text:'实际生成的好友消息'+n,time:Date.now()-1000+n}]}]}};};
 });
 const tap=async sel=>{await p.locator(sel).waitFor({state:'attached'});await p.locator(sel).evaluate(e=>e.scrollIntoView({block:'center'}));console.log('tap',sel);if(!apple)return p.locator(sel).tap();const point=await p.waitForFunction(sel=>{const e=document.querySelector(sel);if(!e||e.disabled)return null;const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,h=document.elementFromPoint(x,y);return r.width&&r.height&&(h===e||e.contains(h))?{x,y}:null},sel,{polling:100,timeout:10000});const {x,y}=await point.jsonValue();await p.touchscreen.tap(x,y)};
 await tap('#lock');await tap('[data-action="grant"]');await tap('[data-action="all"]');await tap('[data-action="start"]');await tap('[data-app="chat"]');await p.waitForTimeout(300);
 assert.equal(await p.evaluate(()=>fixtureLifeRequests.length),0,'opening phone and chat never auto calls AI');
 const read=()=>p.evaluate(()=>JSON.parse(localStorage.getItem(InspectPhoneAccountGuard.storyKey('role-a'))));
 let previous=await read();let player=previous.sections.chat.contacts.find(c=>c.id==='user');assert.ok(player.messages.some(m=>m.text==='用户真实可见对话'&&m.side==='ai'));assert.ok(player.messages.some(m=>m.text==='角色真实可见答复'&&m.side==='me'));assert.ok(!player.messages.some(m=>m.text.includes('隐藏秘密')));
 await tap('#appReload');await tap('[data-action="refresh"]');await p.waitForFunction(()=>JSON.parse(localStorage.getItem(InspectPhoneAccountGuard.storyKey('role-a'))).source.chat==='ai',null,{polling:100});
 let after=await read();assert.equal(await p.evaluate(()=>fixtureLifeRequests.length),1);const prompt=await p.evaluate(()=>fixtureLifeRequests[0]);assert.ok(prompt.includes('甲确实去过旧书店'));assert.ok(prompt.includes('甲独有人设'));assert.ok(prompt.includes('甲绑定世界书'));assert.ok(!prompt.includes('乙独有人设'));assert.ok(!prompt.includes('隐藏秘密不可发送'));
 player=after.sections.chat.contacts.find(c=>c.id==='user');assert.ok(!player.messages.some(m=>m.text.includes('模型捏造')));assert.ok(after.sections.chat.contacts.some(c=>c.messages.some(m=>m.text==='实际生成的好友消息1')));
 assert.deepEqual(after.sections.moments,previous.sections.moments);
 await tap('#appReload');await tap('[data-action="refresh"]');await p.waitForFunction(()=>JSON.parse(localStorage.getItem(InspectPhoneAccountGuard.storyKey('role-a'))).sections.chat.contacts.some(c=>c.messages.some(m=>m.text==='实际生成的好友消息2')),null,{polling:100});
 after=await read();assert.ok(after.sections.chat.contacts.some(c=>c.messages.some(m=>m.text==='实际生成的好友消息1')&&c.messages.some(m=>m.text==='实际生成的好友消息2')));
 await p.reload();await p.waitForFunction(()=>!!window.MaoInspectLife?.getDefault(),null,{polling:100});const restored=await read();assert.equal(restored.source.chat,'ai');assert.ok(restored.sections.chat.contacts.some(c=>c.messages.some(m=>m.text==='实际生成的好友消息1')));
 assert.deepEqual(errors,[]);console.log('PASS '+(apple?'WebKit':'Chromium')+' real inspect entry, explicit model calls only, persona/worldbook/life facts, actual player projection/private filter, history merge and refresh');
}finally{await browser.close();await server.close()}
