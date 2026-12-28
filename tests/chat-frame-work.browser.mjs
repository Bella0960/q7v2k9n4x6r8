import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit', browser=await (apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH});
try {
 for(const root of [process.env.BASE,'dist'].filter(Boolean)){
  const server=await startPwaBuiltServer({root}),ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block'});
  try{
   await ctx.route('**/*',r=>new URL(r.request().url()).origin===server.origin?r.continue():r.abort());
   await ctx.addInitScript(()=>{
    const d=Object.getOwnPropertyDescriptor(HTMLElement.prototype,'offsetWidth');
    window.__rowWidth=0;Object.defineProperty(HTMLElement.prototype,'offsetWidth',{...d,get(){
      if(this.matches?.('#conversationList .conversation'))window.__rowWidth++;
      return d.get.call(this);
    }});
    if(!localStorage.getItem('frame-fixture')){
      localStorage.setItem('frame-fixture','1');
      localStorage.ai_custom_characters=JSON.stringify(Array.from({length:30},(_,i)=>({id:'role'+i,name:i===2?'Test <2> & "name"':'Test '+i,createdAt:i+1})));
      localStorage.setItem('r91_unread_role1','1');
      for(let i=0;i<30;i++)localStorage.setItem('chat_history_role'+i,JSON.stringify(Array.from({length:i===0?120:1},(_,j)=>({mid:'m'+i+'_'+j,role:'assistant',type:'text',text:'Test '+i+'/'+j,time:1700000000000+j}))));
    }
   });
   const p=await ctx.newPage();
   p.setDefaultTimeout(15000);
   await p.goto(server.origin+'/index.html');await p.locator('[data-drag="app_chat"]').tap();
   await p.locator('#conversationList .conversation').first().waitFor();
   await p.waitForFunction(()=>document.querySelectorAll('#conversationList .conversation').length===30);
   assert.equal(await p.locator('[data-conversation="role2"] .conversation').getAttribute('aria-label'),'Test <2> & "name"，已读');
   assert.equal(await p.locator('[data-conversation="role1"] .conversation').getAttribute('aria-label'),'Test 1，未读消息');
   assert.equal(await p.locator('[data-conversation="role1"] .time').textContent(),'/ UNREAD');
   const swipes=await p.evaluate(()=>{
      const a=document.querySelector('[data-conversation="role1"]'),b=document.querySelector('[data-conversation="role2"]');
      for(const n of [a,b]){n.classList.add('swiped');n.querySelector('.swipe-actions').inert=false;}
      closeSwipeRows(a);
      const kept=a.classList.contains('swiped')&&!a.querySelector('.swipe-actions').inert;
      const closed=!b.classList.contains('swiped')&&b.querySelector('.swipe-actions').inert;
      closeSwipeRows();
      return [kept,closed,document.querySelectorAll('.archive-swipe.swiped').length,a.querySelector('.swipe-actions').inert];
   });
   assert.deepEqual(swipes,[true,true,0,true]);
   const reentry=await p.evaluate(async()=>{
     const area=document.getElementById('conversationList').parentElement;
     const rows=Array.from(area.querySelectorAll('.conversation'));
     const frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
     await frame();window.__rowWidth=0;
     area.scrollTop=area.scrollHeight;await frame();await frame();
     area.scrollTop=0;await frame();await frame();
     return {forcedReads:window.__rowWidth,rows:rows.length,entered:rows.some(r=>r.classList.contains('r30-enter'))};
   });
   assert.equal(reentry.rows,30);assert.equal(reentry.entered,true);
   await p.locator('[data-conversation="role0"] .conversation').tap();
   await p.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='role0'&&window.chatLoadedRange?.()?.list.length===120);
   const probe=await p.evaluate(async()=>{
     const i=document.getElementById('messageInput'),s=document.getElementById('chatStream');
     const frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
     let reads=0;const real=window.currentChatHistoryAnchor;
     window.currentChatHistoryAnchor=function(){reads++;return real.apply(this,arguments)};
     await frame();i.focus();await frame();
     const input=t=>{i.value=t;i.dispatchEvent(new Event('input',{bubbles:true}));};
     const read=()=>JSON.parse(sessionStorage.getItem('v21_chat_return_state'));
     const start=performance.now();
     for(let k=1;k<=32;k++){input('字'.repeat(k));if(read().draft!=='字'.repeat(k))throw Error('draft not synchronously persisted');}
     const ms=performance.now()-start,burstReads=reads;
     const parent=s.parentElement, prior=parent.style.width;
     parent.style.width='75%';
     const changedWidth=s.getBoundingClientRect().width;
     input('宽度变化');
     const widthReads=reads;
     parent.style.width=prior;
     const restoredWidth=s.getBoundingClientRect().width;
     input('恢复宽度');
     if(changedWidth===restoredWidth||reads<=widthReads)throw Error('stale draft geometry before resize delivery');
     const beforeScroll=reads;
     s.scrollTop=Math.max(90,s.scrollTop-180); // immediate input, before async scroll delivery
     input('测试草稿');const saved=read(),ref=real();const refreshed=reads>beforeScroll;
     window.v21SaveChatReturnState();
     return {ms,burstReads,refreshed,savedId:saved.id,anchor:saved.anchor?.mid,ref:ref?.mid,offset:saved.anchor?.offset,expectedOffset:ref?.offset};
   });
   assert.equal(probe.refreshed,true);assert.equal(probe.savedId,'role0');
   assert.ok(probe.ref);assert.equal(probe.anchor,probe.ref);assert.equal(probe.offset,probe.expectedOffset);
   await p.reload();await p.waitForFunction(()=>document.querySelector('#messageInput')?.value==='测试草稿');
   await p.goto(server.origin+'/chat/v21/r21.html?chat=role1&type=role');await p.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='role1');assert.equal(await p.locator('#messageInput').inputValue(),'');
   if(root==='dist'){assert.equal(reentry.forcedReads,0);assert.ok(probe.burstReads<=1);}
   console.log(JSON.stringify({engine:apple?'webkit':'chromium',root,reentry,probe}));
  } finally {await ctx.close();await server.close();}
 }
} finally {await browser.close();}
