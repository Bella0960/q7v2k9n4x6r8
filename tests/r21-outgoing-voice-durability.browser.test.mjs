import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

for(const [name,engine] of Object.entries({chromium,webkit})) test('voice draft is durable before display, retryable and isolated: '+name,{timeout:120000},async()=>{
 const server=await startPwaBuiltServer(),origin=server.origin;
 const A='MAO-VOICEACCOUNT01',B='MAO-VOICEACCOUNT02',id='voice-probe';
 let account=A,browser;
 try{
  browser=await engine.launch();
  const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  await ctx.route('**/*',async route=>{
    const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();
    if(u.pathname==='/api/accounts/me')return route.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});
    if(u.pathname.startsWith('/api/'))return route.fulfill({status:404,json:{ok:false}});
    if(u.pathname!=='/chat/v21/r21.html')return route.continue();
    const response=await route.fetch();
    const tags='<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script><script>if(window.__MAO_ACCOUNT_SCOPE__?.ready&&!localStorage.getItem("ai_custom_characters")){localStorage.ai_custom_characters=JSON.stringify([{id:"voice-probe",name:"测试角色",createdAt:1}]);localStorage.setItem("chat_history_voice-probe","[]");}</script>';
    return route.fulfill({response,body:(await response.text()).replace(/<head\b[^>]*>/i,head=>head+tags)});
  });
  const page=await ctx.newPage(),peer=await ctx.newPage();page.setDefaultTimeout(9000);
  await peer.goto(origin+'/pwa-release.json');
  const url=origin+'/chat/v21/r21.html?chat='+id+'&type=role&name='+encodeURIComponent('测试角色');
  const openChat=async()=>{await page.goto(url);await page.waitForFunction(({a,id})=>window.__MAO_ACCOUNT_SCOPE__?.ready&&window.__MAO_ACCOUNT_SCOPE__.accountId===a&&window.MaoV21Chat?.current()?.id===id,{a:account,id});};
  const form=page.locator('#r11VoiceForm'),send=form.locator('button').filter({hasText:'SEND'}),notes=page.locator('#chatStream .voice-note');
  const draft=async(t)=>{await page.locator('#plusBtn').tap();await page.locator('#matrix.active [data-main="5"]').tap();await form.locator('#r11VoiceSeconds').fill('37');await form.locator('#r11VoiceText').fill(t);};
  const rows=async()=>page.evaluate(id=>JSON.parse(localStorage.getItem('chat_history_'+id)||'[]').filter(m=>m.type==='voice').map(m=>({mid:m.mid,t:m.transcript,n:Number(m.duration)})),id);
  const hold=async()=>{const key='maomao:chat-history:'+encodeURIComponent(account)+':'+id;await peer.evaluate(key=>new Promise(ok=>{navigator.locks.request(key,{mode:'exclusive'},()=>new Promise(release=>{window.releaseFixtureLock=release;ok();}));}),key);return key;};
  const entered=async()=>page.evaluate(()=>{const real=ChatHistoryAtomic.appendManyIf;window.voiceWriteStarted=false;ChatHistoryAtomic.appendManyIf=function(id,ms,...rest){if(ms.some(m=>m.type==='voice'))window.voiceWriteStarted=true;return real.call(this,id,ms,...rest);};});
  const release=()=>peer.evaluate(()=>window.releaseFixtureLock());
  try {
   await openChat();await draft('确认后显示');await hold();await entered();await send.tap();
   await page.waitForFunction(()=>window.voiceWriteStarted);
   const shown=await notes.count(),stored=(await rows()).length;
   if(shown!==0 || stored!==0){
     await page.reload();await release();await page.locator('#p-chat.active').waitFor();
     console.log('PRECOMMIT_PHANTOM',name,JSON.stringify({shown,stored,reloadedRows:(await rows()).length}));
     assert.fail('a completed-looking voice note was shown before the durable write');
   }
   assert.equal(await form.getAttribute('aria-busy'),'true');assert.equal(await send.isDisabled(),true);
   await page.evaluate(()=>window.b1SendRecord());await release();await notes.first().waitFor();
   await page.reload();await notes.first().waitFor();
   const saved=await rows();assert.equal(saved.length,1);assert.equal(saved[0].t,'确认后显示');assert.equal(saved[0].n,37);
   assert.equal(await notes.count(),1);
   // A failed write must retain the form for retry without showing a false row.
   await draft('失败可重试');await page.evaluate(()=>{const real=ChatHistoryAtomic.appendManyIf;ChatHistoryAtomic.appendManyIf=function(id,ms,...rest){if(ms.some(m=>m.type==='voice')){ChatHistoryAtomic.appendManyIf=real;return Promise.resolve({ok:false,error:{code:'QUOTA_EXCEEDED'}});}return real.call(this,id,ms,...rest);};});
   await send.tap();await form.locator('#r11VoiceError').filter({hasText:'内容已保留'}).waitFor();
   assert.equal(await form.locator('#r11VoiceText').inputValue(),'失败可重试');assert.equal(await form.locator('#r11VoiceSeconds').inputValue(),'37');
   assert.equal(await notes.count(),1);assert.deepEqual(await rows(),saved);
   await send.tap();await page.waitForFunction(()=>document.querySelectorAll('#chatStream .voice-note').length===2);await page.reload();await notes.nth(1).waitFor();
   let next=await rows();assert.equal(next.filter(m=>m.t==='失败可重试').length,1);assert.equal(new Set(next.map(m=>m.mid)).size,2);
   // Hold A's real writer lock with an independent tab; change authenticated
   // account before release. A delayed write must never emerge in B.
   await draft('旧账号未完成');await hold();await entered();await send.tap();await page.waitForFunction(()=>window.voiceWriteStarted);
   await page.evaluate(()=>window[Symbol.for('mao.account.scope.runtime.v1')].invalidate());
   account=B;await openChat();await draft('新账号草稿');await release();assert.equal(await form.locator('#r11VoiceText').inputValue(),'新账号草稿');
   assert.deepEqual(await rows(),[]);assert.equal(await notes.count(),0);
   account=A;await openChat();next=await rows();assert.deepEqual(next.map(m=>m.t),['确认后显示','失败可重试']);
   console.log('VOICE_DURABLE_OK',name,'inflight=hidden reload=1 failure=retained retry=once account=isolated');
  }finally{await peer.evaluate(()=>window.releaseFixtureLock?.()).catch(()=>{});await ctx.close();}
 }finally{await browser?.close();await server.close();}
});
