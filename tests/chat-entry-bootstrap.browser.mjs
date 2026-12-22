import assert from 'node:assert/strict';
import {webkit, chromium, devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const engine=process.env.ENGINE||'chromium', apple=engine==='webkit';
const browser=await (apple?webkit:chromium).launch(apple?{}:{executablePath:process.env.CHROMIUM_PATH||undefined});
const server=await startPwaBuiltServer({root:process.env.DIST||'dist'});
try{

  const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
  await ctx.route('**/api/accounts/me', async r=>r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}}));
  await ctx.route(origin=>origin.origin!==new URL(server.origin).origin,r=>r.abort());
  await ctx.addInitScript(()=>{
   if(!localStorage.getItem('__chat_perf_seeded')){
    localStorage.setItem('__chat_perf_seeded','1');
    localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'A',name:'独立角色样本',createdAt:1},{id:'B',name:'独立角色样本',createdAt:2}]));
    localStorage.setItem('phone_groups',JSON.stringify([{id:'G',name:'独立群聊样本',groupName:'独立群聊样本',type:'group',owner:'me',members:[{id:'A',name:'独立角色样本'},{id:'B',name:'独立角色样本'}],settings:{secretIdentity:true}}]));
    for(const id of ['A','G'])localStorage.setItem('chat_history_'+id,JSON.stringify(Array.from({length:800},(_,i)=>({mid:id+'_'+i,role:i%2?'user':'assistant',senderId:i%2?'me':i%4?'B':'A',senderName:i%2?'我':'独立角色样本',name:i%2?'我':'独立角色样本',type:'text',text:id+' 历史消息 '+i,time:1700000000000+i*1000}))));
   }
   const reads={myProfile:0,user_masks:0,phone_groups:0,v21_group_settings_G:0};
   const getItem=Storage.prototype.getItem;
   Storage.prototype.getItem=function(key){
    if(Object.hasOwn(reads,key))reads[key]++;
    return getItem.apply(this,arguments);
   };
   window.__chatReads=reads;
   window.__chatFrames=[];
   const d=Object.getOwnPropertyDescriptor(Element.prototype,'innerHTML');
   Object.defineProperty(Element.prototype,'innerHTML',{...d,set(value){
    if(this.id!=='chatStream')return d.set.call(this,value);
    const start=performance.now(), result=d.set.call(this,value);
    window.__chatFrames.push({ms:performance.now()-start,rows:this.querySelectorAll('.msg').length});
    return result;
   }});
  });
  try{
   const page=await ctx.newPage();
   await page.goto(server.origin+'/index.html');
   await page.locator('[data-drag="app_chat"]').tap();
   await page.waitForURL('**/chat/v21/home.html');
   for(const id of ['A','G']){
    const row=page.locator('[data-conversation="'+id+'"] .conversation');
    await row.tap();
    await page.waitForFunction(id=>document.querySelector('#p-chat.active')&&window.MaoV21Chat?.current()?.id===id&&window.chatLoadedRange?.()?.list.length===800&&document.querySelector('#chatStream')?.textContent.includes(id+' 历史消息 799'),id);
    const metric=await page.evaluate(()=>({frames:window.__chatFrames,scroll:document.querySelector('#chatStream').scrollTop}));
    assert.deepEqual(metric.frames.map(x=>x.rows),[28,28],id+' bootstrap and formal latest window');
    assert.ok(metric.scroll>0,id+' follows latest message');
    const identity = await page.evaluate(id=>{
      const rt=window.MaoV21Chat, state=window.__MAO_V21_R21_STATE__;
      const views=()=>state.messages[state.contact];
      for(const k of Object.keys(window.__chatReads))window.__chatReads[k]=0;
      rt.refresh();
      const reads={...window.__chatReads}, labels=[views()[0].name,views()[2].name];
      localStorage.setItem('user_masks',JSON.stringify([{id:'p1',name:'第一张面具',nickname:'第一张面具'},{id:'p2',name:'第二张面具',nickname:'第二张面具'}]));
      const self=[];
      for(const x of ['p1','p2']){
        localStorage.setItem('active_mask_id',x);
        rt.refresh();
        self.push(views().find(v=>v.from==='me')?.name);
      }
      if(id==='G'){
        const groups=JSON.parse(localStorage.phone_groups);
        groups[0].settings.secretIdentity=false;
        localStorage.setItem('phone_groups',JSON.stringify(groups));
        rt.refresh();
      }
      return {reads,labels,self,revealed:views()[0].name};
    },id);
    assert.ok(Object.values(identity.reads).every(n=>n<20),JSON.stringify(identity.reads));
    assert.deepEqual(identity.self,['第一张面具','第二张面具']);
    if(id==='G'){
      assert.deepEqual(identity.labels,['成员 01','成员 02']);
      assert.equal(identity.revealed,'独立角色样本');
      const first=await page.evaluate(()=>{const s=document.querySelector('#chatStream');s.scrollTop=s.scrollHeight;return window.chatLoadedRange().start;});
      await page.locator('#chatStream').evaluate(s=>s.scrollTop=0);
      await page.waitForFunction(first=>window.chatLoadedRange().start===first-18,first);
      assert.equal(await page.locator('#chatStream [data-archive-message]').count(),46);

    }
    await page.locator('#p-chat .chat-head button').first().tap();
    await page.waitForURL('**/chat/v21/home.html');
   }
   await page.goto(server.origin+'/chat/v21/r21.html?chat=A&name='+encodeURIComponent('独立角色样本')+'&type=role');
   await page.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='A'&&window.chatLoadedRange?.()?.list.length===800&&document.querySelector('#chatStream')?.textContent.includes('A 历史消息 799'));
   assert.deepEqual(await page.evaluate(()=>window.__chatFrames.map(x=>x.rows)),[28,28]);
   // Chromium wheel and protocol touch; WebKit scroll and synthetic touch.
   // Neither equals a physical mobile device.
   const area=await page.locator('#chatStream').boundingBox();
   await page.mouse.move(area.x+area.width/2,area.y+area.height/2);
   const scrollTop=await page.locator('#chatStream').evaluate(e=>e.scrollTop);
   if(!apple)await page.mouse.wheel(0,-scrollTop-50);
   else await page.locator('#chatStream').evaluate(e=>{
    // Mobile WebKit does not expose mouse.wheel or Chromium CDP. Exercise
    // real scrolling and the passive touch handler with synthetic events.
    e.scrollTop=0;
    const mk=y=>({identifier:1,target:e,clientX:160,clientY:y});
    function touch(type,touches,changedTouches){const ev=new Event(type,{bubbles:true});Object.defineProperties(ev,{touches:{value:touches},changedTouches:{value:changedTouches||[]}});e.dispatchEvent(ev);}
    touch('touchstart',[mk(120)]);touch('touchmove',[mk(200)]);touch('touchend',[],[mk(200)]);
   });
   await page.waitForFunction(()=>window.chatLoadedRange().start===754);
   if(!apple){
    const cdp=await ctx.newCDPSession(page);
    await page.locator('#chatStream').evaluate(e=>{e.scrollTop=80;});
    const x=Math.round(area.x+area.width/2), y=Math.round(area.y+80);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
    for(let i=1;i<=5;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+i*50}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await page.waitForFunction(()=>window.chatLoadedRange().start<=736);
    await cdp.detach();
   }
   await page.goto(server.origin+'/chat/v21/r21.html?chat=B&name='+encodeURIComponent('独立角色样本')+'&type=role');
   await page.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='B'&&window.__chatFrames.length>=2);
   assert.deepEqual(await page.evaluate(()=>window.__chatFrames.map(x=>x.rows)),[0,0],'same-name empty chat does not show earlier role history');
   await page.goto(server.origin+'/chat/v21/home.html');
   await page.getByRole('button',{name:'[ SEARCH ]',exact:true}).tap();
   await page.locator('#overlaySearch').fill('A 历史消息 25');
   await page.locator('[data-v21-r34-search-mid="A_25"]').tap();
   await page.waitForURL('**/chat/v21/r21.html?**');

   await page.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='A'&&window.chatLoadedRange?.()?.list.length===800&&document.querySelector('#chatStream [data-archive-message="25"]')&&!new URLSearchParams(location.search).has('mid'));
   const geometry=await page.evaluate(()=>{const stream=document.querySelector('#chatStream').getBoundingClientRect(),row=document.querySelector('#chatStream [data-archive-message="25"]').getBoundingClientRect();return row.top>=stream.top&&row.bottom<=stream.bottom});
   assert.ok(geometry,'explicit history result must be visible rather than lost behind first window');
   await page.locator('#messageInput').fill('合成返回草稿');
   const anchor=await page.evaluate(()=>window.currentChatHistoryAnchor());
   await page.evaluate(()=>window.v21SaveChatReturnState());
   await page.reload({waitUntil:'domcontentloaded'});
   await page.waitForFunction(anchor=>{const a=window.currentChatHistoryAnchor?.();return a?.mid===anchor.mid&&Math.abs(a.offset-anchor.offset)<3},anchor);
   assert.equal(await page.locator('#messageInput').inputValue(),'合成返回草稿');

   console.log('PASS desktop to list to role/group with 800-row histories and return',engine);
  } finally {await ctx.close();}
}finally{await browser.close();await server.close();}
