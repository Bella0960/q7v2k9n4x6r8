import assert from 'node:assert/strict';
import { chromium,webkit,devices } from 'playwright';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit', expected=process.env.BASELINE==='1'?2:1;
const server=await startPwaBuiltServer({root:process.env.DIST||'dist'});
const browser=apple?null:await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const account='MAO-REFRESH000001',other='MAO-REFRESH000002';
try { for(const n of (process.env.COUNTS||'800,1600,5000').split(',').map(Number)){
 const profile=apple?mkdtempSync(join(tmpdir(),'mao-refresh-wpe-')):null;
 const opts={...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'};
 const ctx=apple?await webkit.launchPersistentContext(profile,opts):await browser.newContext(opts);
 let calls=0;
 async function open(ac){
  const p=await ctx.newPage();p.setDefaultTimeout(30000);
  await p.route('**/*',async r=>{const u=new URL(r.request().url());
   if(u.origin!==server.origin)return r.abort();
   if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:ac,role:'user',status:'active'}}});
   if(u.pathname.startsWith('/__fixture_translate/')){calls++;const data=r.request().postDataJSON();assert.ok(data.messages.at(-1).content.includes('This is manual translation fixture.'));return r.fulfill({status:200,contentType:'text/event-stream',body:'data: '+JSON.stringify({choices:[{delta:{content:'手动合成译文'}}]})+'\n\ndata: [DONE]\n\n'});}
   if(/\/(?:profile\/profile|chat\/v21\/r21)\.html$/.test(u.pathname)){const resp=await r.fetch(),html=await resp.text(),tags='<meta name="mao-account-id" content="'+ac+'"><meta name="mao-account-role" content="user"><script src="/account/account-scope.js?v=2"></script><script src="/shared/js/mao-account-scope.js?v=4"></script>';return r.fulfill({response:resp,body:html.replace(/<head[^>]*>/i,x=>x+tags)});}
   if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});return r.continue();
  });
  await p.addInitScript(()=>{
   const pr=window.__historyProbe={active:false,reads:0,parse:0,stringify:0,refresh:0,failed:0};
   const r=Storage.prototype.getItem,s=Storage.prototype.setItem,jp=JSON.parse,js=JSON.stringify;
   Storage.prototype.getItem=function(k){if(pr.active&&String(k).endsWith('chat_history_A'))pr.reads++;return r.call(this,k)};
   Storage.prototype.setItem=function(k,v){if(window.__rejectWrite&&String(k).endsWith('chat_history_A')){pr.failed++;throw new DOMException('quota fixture','QuotaExceededError');}return s.call(this,k,v)};
   JSON.parse=function(v,...a){if(pr.active&&typeof v==='string'&&v.length>10000&&v.includes('"mid":"refresh-'))pr.parse++;return jp.call(this,v,...a)};
   JSON.stringify=function(v,...a){if(pr.active&&Array.isArray(v)&&v.length>100&&String(v[0]?.mid||'').startsWith('refresh-'))pr.stringify++;return js.call(this,v,...a)};
   window.__peekHistory=()=>{const a=pr.active;pr.active=false;try{return jp(localStorage.getItem('chat_history_A')||'[]')}finally{pr.active=a}};
  });
  await p.goto(server.origin+'/profile/profile.html');
  await p.waitForFunction(ac=>window.__MAO_ACCOUNT_SCOPE__?.ready===true&&window.__MAO_ACCOUNT_SCOPE__.accountId===ac,ac);
  return p;
 }
 async function seed(p,size){await p.evaluate(({size,png})=>{
  localStorage.ai_custom_characters=JSON.stringify([{id:'A',name:'同名角色',persona:'仅合成',avatar:png},{id:'B',name:'同名角色',persona:'另一角色',avatar:png}]);
  localStorage.v21_chat_settings_A=JSON.stringify({textSnow:false});localStorage.myProfile=JSON.stringify({nickname:'合成本人',avatar:png});
  const baseUrl=location.origin+'/__fixture_translate/v1';const config={id:'mock',name:'mock',provider:'custom',baseUrl,apiKey:'synthetic-only',model:'fixture',maxTokens:512};
  localStorage.api_profiles_v1=JSON.stringify([config]);localStorage.api_active_profile='mock';localStorage.api_settings=JSON.stringify(config);
  const rows=Array.from({length:size},(_,i)=>({mid:'refresh-'+i,role:i%2?'user':'assistant',type:i%10===0?'image':i%10===2?'sticker':'text',text:'合成历史'+i,time:1700000000000+i*1000,...(i%10===0||i%10===2?{photo:png}:{})}));
  const t=(k,o)=>Object.assign(rows[size-k],{type:'text',role:'user',text:'操作'+k,photo:undefined},o);
  t(1,{text:'This is manual translation fixture.'});t(2,{role:'assistant',text:'Existing translation fixture.',translation:'已有译文',translationLanguage:'ZH',translationHidden:false});t(3,{text:'撤回目标'});t(4,{role:'assistant',text:'隐藏目标'});t(5,{text:'编辑目标',content:'编辑目标',message:'编辑目标'});t(6,{text:'回滚目标'});t(7,{type:'voice',duration:8,transcript:'语音旧内容',text:'8 SEC',content:'语音旧内容',message:'8 SEC',translation:'旧译文',translationHidden:false,innerVoice:'旧心声'});t(8,{text:'取消目标'});t(9,{text:'冲突目标'});t(10,{text:'切换目标'});
  localStorage.chat_history_A=JSON.stringify(rows);localStorage.chat_history_B=JSON.stringify([{mid:'other-only',role:'assistant',type:'text',time:100,text:'角色隔离'}]);
 },{size,png});}
 const page=await open(account);await seed(page,n);
 const chat=p=>p.goto(server.origin+'/chat/v21/r21.html?chat=A&type=role&name='+encodeURIComponent('同名角色'));
 await chat(page);await page.waitForFunction(n=>MaoV21Chat?.current()?.id==='A'&&window.chatLoadedRange?.()?.list.length===n&&document.querySelector('#chatStream').textContent.includes('撤回目标'),n);
 await page.waitForTimeout(350);await page.evaluate(()=>{const rt=MaoV21Chat,old=rt.refresh;rt.refresh=function(...a){if(window.__historyProbe.active)window.__historyProbe.refresh++;return old.apply(this,a)}});
 const mid=k=>'refresh-'+(n-k),row=async k=>{const i=await page.evaluate(m=>{const s=window.__MAO_V21_R21_STATE__;return s.messages[s.contact].findIndex(x=>x.mid===m)},mid(k));assert.ok(i>=0);return page.locator('#chatStream [data-archive-message="'+i+'"]');};
 const hold=async(k,label)=>{const node=await row(k);await node.evaluate(e=>e.scrollIntoView({block:'center'}));const box=await node.boundingBox();assert.ok(box);await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.locator('#r12Menu').waitFor();await page.mouse.up();await page.locator('#r12Menu .add-option').filter({hasText:label}).tap();};
 const reset=()=>page.evaluate(()=>Object.assign(window.__historyProbe,{active:true,reads:0,parse:0,stringify:0,refresh:0,failed:0}));
 const settled=async(k,field,value)=>{await page.waitForFunction(({m,field,value})=>window.__peekHistory().find(x=>x.mid===m)?.[field]===value,{m:mid(k),field,value});await page.waitForTimeout(180);};
 const finish=async(label,cnt=expected)=>{const out=await page.evaluate(()=>{window.__historyProbe.active=false;return {...window.__historyProbe}});console.log(JSON.stringify({n,engine:apple?'webkit':'chromium',label,...out}));assert.equal(out.refresh,cnt,label+' refresh count');if(cnt===1){assert.ok(out.reads<=(label==='撤回'?7:6),label+' full history reads');assert.ok(out.parse<=(label==='撤回'?5:4),label+' full history parses');assert.ok(out.stringify<=5,label+' large serializations');}return out;};
 // Actual edit menu, existing modal and real commit. No new UI or model.
 await hold(5,'编辑');
 await page.locator('#r12EditText').fill('新版真实编辑结果');
 await reset();await page.locator('#r12Commit').tap();await settled(5,'text','新版真实编辑结果');await finish('文字编辑',1);
 assert.equal(await page.locator('#overlay.active').count(),0);
 assert.ok(await page.locator('#chatStream').getByText('新版真实编辑结果',{exact:true}).count());
 await hold(7,'编辑');
 const secs=page.locator('#r12Seconds');
 assert.equal(await secs.inputValue(),'8');
 for(const bad of ['0','61','2.5']){await secs.fill(bad);await page.locator('#r12Commit').tap();assert.ok(await page.locator('#r12EditError').textContent());assert.equal((await page.evaluate(()=>window.__peekHistory())).find(m=>m.transcript==='语音旧内容').duration,8);}
 await secs.fill('12');await page.locator('#r12EditText').fill('语音新内容');
 await reset();await page.locator('#r12Commit').tap();await settled(7,'transcript','语音新内容');await finish('语音编辑',1);
 const savedVoice=(await page.evaluate(()=>window.__peekHistory())).find(m=>m.transcript==='语音新内容');
 assert.equal(savedVoice.duration,12);assert.equal(savedVoice.type,'voice');assert.equal(savedVoice.text,'12 SEC');assert.equal(savedVoice.content,'语音新内容');assert.equal(savedVoice.message,'12 SEC');assert.equal(savedVoice.translation,undefined);assert.equal(savedVoice.innerVoice,undefined);assert.equal(savedVoice.heartCleared,true);
 await hold(6,'编辑');await page.locator('#r12EditText').fill('不得写入');
 await reset();await page.evaluate(()=>window.__rejectWrite=true);await page.locator('#r12Commit').tap();
 await page.waitForFunction(()=>window.__historyProbe.failed>0);await page.waitForFunction(()=>document.querySelector('#r12EditError').textContent.includes('保存失败'));
 await page.evaluate(()=>window.__rejectWrite=false);await finish('编辑失败回滚',0);
 assert.equal(await page.locator('#r12EditText').inputValue(),'不得写入');await page.getByRole('button',{name:'[ CANCEL ]',exact:true}).tap();
 // Hold the real atomic call and cancel before it acquires its own lock;
 // routeGuard must reject the stale editor instead of committing.
 await hold(8,'编辑');await page.locator('#r12EditText').fill('取消后禁止写入');
 await page.evaluate(()=>{const a=ChatHistoryAtomic,old=a.replaceIfUnchanged;let release;const gate=new Promise(r=>release=r);window.__editGateRelease=release;window.__editGateEntered=false;a.replaceIfUnchanged=async function(...args){window.__editGateEntered=true;await gate;return old.apply(this,args)};window.__restoreEditAtomic=()=>a.replaceIfUnchanged=old;});
 await reset();await page.locator('#r12Commit').tap();await page.waitForFunction(()=>window.__editGateEntered);
 await page.getByRole('button',{name:'[ CANCEL ]',exact:true}).tap();await page.evaluate(()=>window.__editGateRelease());await page.waitForTimeout(350);
 assert.equal((await page.evaluate(()=>window.__peekHistory())).find(m=>m.text==='取消目标')?.text,'取消目标');await finish('取消迟到编辑',0);await page.evaluate(()=>window.__restoreEditAtomic());
 // Simulate an independently committed newer value while the old editor is open.
 await hold(9,'编辑');await page.locator('#r12EditText').fill('不能覆盖另一编辑');
 await page.evaluate(m=>{const h=window.__peekHistory();h.find(x=>x.mid===m).text='外部标签新值';localStorage.setItem('chat_history_A',JSON.stringify(h))},mid(9));
 await reset();await page.locator('#r12Commit').tap();await page.waitForFunction(()=>document.querySelector('#r12EditError').textContent.includes('保存失败'));await finish('陈旧编辑拒绝',0);
 assert.equal((await page.evaluate(()=>window.__peekHistory())).find(m=>m.text==='外部标签新值')?.text,'外部标签新值');await page.getByRole('button',{name:'[ CANCEL ]',exact:true}).tap();
 await hold(10,'编辑');await page.locator('#r12EditText').fill('切换后禁止写入');
 await page.evaluate(()=>{const a=ChatHistoryAtomic,old=a.replaceIfUnchanged;let release;const gate=new Promise(r=>release=r);window.__editGateRelease=release;window.__editGateEntered=false;a.replaceIfUnchanged=async function(...args){window.__editGateEntered=true;await gate;return old.apply(this,args)};window.__restoreEditAtomic=()=>a.replaceIfUnchanged=old;});
 await reset();await page.locator('#r12Commit').tap();await page.waitForFunction(()=>window.__editGateEntered);
 await page.evaluate(()=>{const rt=MaoV21Chat,st=window.__MAO_V21_R21_STATE__;rt.open({id:'B',type:'role',name:'同名角色'});st.contact='同名角色';st.contactType='role';rt.refresh();window.__editGateRelease();});
 await page.waitForTimeout(350);assert.equal((await page.evaluate(()=>window.__peekHistory())).find(m=>m.text==='切换目标')?.text,'切换目标');
 assert.equal(await page.evaluate(()=>MaoV21Chat.current().id),'B');assert.ok(await page.locator('#chatStream').getByText('角色隔离').count());
 await finish('切换同名角色迟到编辑',1);await page.evaluate(()=>window.__restoreEditAtomic());
 await chat(page);await page.waitForFunction(()=>MaoV21Chat?.current()?.id==='A'&&document.querySelector('#chatStream').textContent.includes('新版真实编辑结果'));

 const history=await page.evaluate(()=>window.__peekHistory());assert.equal(history.length,n);assert.equal(history[n-5].text,'新版真实编辑结果');assert.equal(history[n-5].content,'新版真实编辑结果');assert.equal(history[n-5].message,'新版真实编辑结果');assert.equal(history[n-7].transcript,'语音新内容');assert.equal(history[n-7].duration,12);assert.equal(history[n-6].text,'回滚目标');assert.equal(history[n-8].text,'取消目标');assert.equal(history[n-9].text,'外部标签新值');assert.equal(history[n-10].text,'切换目标');
 await page.goto(server.origin+'/chat/v21/r21.html?chat=B&type=role&name='+encodeURIComponent('同名角色'));await page.waitForFunction(()=>MaoV21Chat?.current()?.id==='B'&&document.querySelector('#chatStream').textContent.includes('角色隔离'));assert.equal(await page.locator('#chatStream').getByText('新版真实编辑结果').count(),0);
 const pageB=await open(other);await pageB.evaluate(()=>{localStorage.ai_custom_characters=JSON.stringify([{id:'A',name:'同名角色'}]);localStorage.chat_history_A=JSON.stringify([{mid:'account-b-only',role:'user',type:'text',time:100,text:'另账号隔离'}]);});
 await chat(pageB);await pageB.waitForFunction(()=>MaoV21Chat?.current()?.id==='A'&&document.querySelector('#chatStream').textContent.includes('另账号隔离'));assert.equal((await pageB.evaluate(()=>window.__peekHistory())).length,1);assert.equal(await pageB.locator('#chatStream').getByText('新版真实编辑结果').count(),0);
 assert.equal(calls,0);
 await ctx.close();if(profile)rmSync(profile,{recursive:true,force:true});
}} finally {await browser?.close();await server.close()}
