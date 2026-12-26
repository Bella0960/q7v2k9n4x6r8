// Real UI and role-scoped stores; only the model response and account are synthetic.
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
import {installLifeFixture} from './life-browser-scope.mjs';
const apple=process.env.ENGINE==='webkit',baseline=process.env.EXPECT_BASELINE==='1';
const s=await startPwaBuiltServer();const exe=apple?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH;
const b=await (apple?webkit:chromium).launch(exe?{executablePath:exe}:{});
try{
 const c=await b.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'}),outside=[];
 await c.route('**/*',r=>{if(new URL(r.request().url()).origin!==s.origin){outside.push(r.request().url());return r.abort();}return r.continue();});
 await installLifeFixture(c);
 await c.addInitScript(origin=>{if(localStorage.sourceProof)return;localStorage.sourceProof='1';localStorage.ai_custom_characters=JSON.stringify([{id:'a',name:'同名角色',occupation:'古籍修复师',persona:'甲角色只修古籍',relationship:'朋友'},{id:'b',name:'同名角色',occupation:'插画师',persona:'乙角色专属'}]);localStorage.api_profiles_v1=JSON.stringify([{id:'fixture',apiKey:'local-fixture-only',baseUrl:origin+'/no-network',model:'fixture'}]);localStorage.api_active_profile='fixture';},s.origin);
 const p=await c.newPage();p.setDefaultTimeout(15000);await p.goto(s.origin+'/inspect-phone/select.html');await p.locator('.role[data-id="a"]').tap();
 await p.waitForFunction(()=>window.MaoInspectLife?.getDefault()?.roleId==='a');
 await p.evaluate(async()=>{
   const n=Date.now()-3600000;window.when=n;window.calls={};
   const core=MaoInspectLife.getDefault();
   await core.events.record({type:'finance.transaction_created',sourceApp:'finance',occurredAt:n,title:'当前角色账目',data:{merchant:'档案纸行',type:'expense',amount:37}});
   await core.events.record({type:'map.visit',sourceApp:'map',occurredAt:n,title:'当前角色行程',data:{place:'旧籍修复室'}});
   PhoneStorage.saveChatHistory('a',[{role:'user',mid:'m1',type:'text',text:'稍后会撤回的原句',time:n},{role:'assistant',mid:'m2',type:'text',text:'仍然可见的原句',time:n+1}]);
   PhoneStorage.saveChatHistory('b',[{role:'user',type:'text',text:'另一个同名角色的私有聊天',time:n+1}]);
   window.PhoneAPI.completeJSON=async opt=>{const id=opt.user.match(/当前板块：(wallet|map|chat)/)?.[1];window.calls[id]=opt.user;
     if(id==='wallet')return {ok:true,data:{balance:900,transactions:[{merchant:'稿酬',amount:80,type:'收入',time:n+300},{merchant:'档案纸行',amount:-37,type:'支出',time:n},...[1,2,3,4].map(i=>({merchant:'文具铺'+i,type:'支出',amount:-i,time:n+200+i}))]}};
     if(id==='map')return {ok:true,data:{stops:['旧籍修复室','标本室','小院'].map((place,i)=>({place,arrival:n+i*1000,durationMinutes:0,thought:'整理笔记'})),steps:14,distanceKm:.2,outHours:0,frequentPlace:'旧籍修复室'}};
     return {ok:true,data:{contacts:[{id:'user',name:'我',messages:[{side:'ai',text:'模型不得替我说',time:n}]},{id:'npc',name:'师傅',relationship:'同事',messages:[{side:'ai',text:'校样完成了',time:n}]}]}};
   };
 });
 async function tap(sel){const el=p.locator(sel).first();await el.scrollIntoViewIfNeeded();await el.tap();}
 await tap('#lock');await tap('[data-action="grant"]');await tap('[data-action="all"]');await tap('[data-action="start"]');await tap('[data-app="chat"]');
 const read=()=>p.evaluate(()=>JSON.parse(localStorage.getItem(InspectPhoneAccountGuard.storyKey('a'))));
 assert.ok((await read()).sections.chat.contacts[0].messages.some(m=>m.text==='稍后会撤回的原句'));
 assert.deepEqual(await p.evaluate(()=>Object.keys(calls)),[]);
 await tap('#appReload');await tap('[data-action="refresh"]');await p.waitForFunction(()=>JSON.parse(localStorage.getItem(InspectPhoneAccountGuard.storyKey('a'))).source.chat==='ai');
 await p.evaluate(()=>{const k=InspectPhoneAccountGuard.storyKey('a'),d=JSON.parse(localStorage.getItem(k)),user=d.sections.chat.contacts[0];user.messages.push({text:'手机内手动写下的对话',side:'me',time:when+4,status:'sent',origin:'player_as_role'});localStorage.setItem(k,JSON.stringify(d));PhoneStorage.saveChatHistory('a',[{role:'user',mid:'m1',type:'recalled',text:'原内容已撤回',time:when},{role:'assistant',mid:'m2',type:'text',text:'仍然可见的原句',time:when+1},{role:'user',mid:'m3',type:'text',text:'修复进度已更新',time:when+3}]);});
 await tap('#appHome');await tap('[data-app="chat"]');
 const user=(await read()).sections.chat.contacts[0];const stale=user.messages.some(m=>m.text==='稍后会撤回的原句');
 assert.equal(stale,baseline);assert.ok(user.messages.some(m=>m.text==='手机内手动写下的对话'));assert.ok(user.messages.some(m=>m.text==='修复进度已更新'));assert.ok(!user.messages.some(m=>m.text==='另一个同名角色的私有聊天'));
 // The current chat cache still contains this projected line when the user
 // hides its authoritative source and opens another app directly.
 await p.evaluate(()=>{const rows=PhoneStorage.getChatHistory('a');rows.find(m=>m.mid==='m3').hiddenInV21=true;PhoneStorage.saveChatHistory('a',rows);});
 for(const app of ['wallet','map']){
   await tap('#appHome');await tap('[data-app="'+app+'"]');await tap('#appReload');await tap('[data-action="refresh"]');
   await p.waitForFunction(app=>window.calls[app]&&/当前板块已更新|原记录已保留/.test(document.querySelector('#appBody').innerText),app);
   const prompt=await p.evaluate(app=>calls[app],app),store=await read();
   const line=prompt.split('\n').find(l=>l.startsWith('统一生活事实时间线'));const facts=JSON.parse(line.slice(line.indexOf('：')+1));
   if(baseline){assert.ok(facts.some(f=>f.id==='e1'||f.id==='e2'||f.id==='e3'));assert.notEqual(store.source[app],'ai');}
   else {assert.ok(!facts.some(f=>['e1','e2','e3','e4'].includes(f.id)));assert.ok(facts.some(f=>f.place===(app==='wallet'?'档案纸行':'旧籍修复室')));assert.equal(store.source[app],'ai');assert.ok(!prompt.includes('稍后会撤回的原句'));assert.ok(!prompt.includes('乙角色专属'));assert.ok(!prompt.includes('修复进度已更新'),'do not send stale projected content to another app');}
 }
 await p.goto(s.origin+'/inspect-phone/select.html');await p.locator('.role[data-id="b"]').tap();
 await p.waitForFunction(()=>window.MaoInspectLife?.getDefault()?.roleId==='b');
 await tap('#lock');await tap('[data-action="grant"]');await tap('[data-action="all"]');await tap('[data-action="start"]');await tap('[data-app="chat"]');
 const other=await p.evaluate(()=>JSON.parse(localStorage.getItem(InspectPhoneAccountGuard.storyKey('b'))));
 assert.ok(other.sections.chat.contacts[0].messages.some(m=>m.text==='另一个同名角色的私有聊天'));
 assert.ok(!JSON.stringify(other.sections.chat.contacts[0].messages).includes('仍然可见的原句'));
 assert.equal(outside.length,0);console.log(JSON.stringify({engine:apple?'WebKit':'Chromium',baseline,stale,networkCalls:outside.length,apps:['chat','wallet','map']}));
}finally{await b.close();await s.close();}
