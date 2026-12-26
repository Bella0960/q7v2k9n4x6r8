import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

for (const [name, engine] of Object.entries({chromium,webkit})) test('R21 IME follows the visible bottom without moving the chat wallpaper or losing the last row: '+name,{timeout:145000},async()=>{
 const server=await startPwaBuiltServer();let browser;
 try {
  const path=name==='chromium'?process.env.CHROMIUM_PATH:process.env.WEBKIT_PATH;
  browser=await engine.launch({...(path?{executablePath:path}:{}),...(name==='chromium'?{args:['--no-sandbox']}:{})});
  for(const [width,height] of [[411,818],[390,844],[600,960]]){
   const ctx=await browser.newContext({...devices[name==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width,height},serviceWorkers:'block',reducedMotion:'reduce'});
   const requests=[];
   await ctx.route('**/*',r=>{
    const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();
    if(u.pathname==='/fixture-provider/chat/completions'){requests.push(r.request().postDataJSON());return r.fulfill({contentType:'text/event-stream',body:'data: {"choices":[{"delta":{"content":"合成回复"}}]}\n\ndata: [DONE]\n\n'});}
    if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});
    return r.continue();
   });
   await ctx.addInitScript(origin=>{
    if(sessionStorage.getItem('__kb_case'))return;sessionStorage.setItem('__kb_case','1');
    localStorage.ai_custom_characters=JSON.stringify([{id:'A',name:'甲',persona:'一位绘图员'},{id:'B',name:'乙',persona:'一位校对员'}]);
    for(const id of ['A','B'])localStorage.setItem('chat_history_'+id,JSON.stringify(Array.from({length:35},(_,i)=>({mid:id+i,role:i%2?'user':'assistant',type:'text',text:id+' 合成消息 '+i,time:1700000000000+i*1000}))));
    const pixel=document.createElement('canvas');pixel.width=pixel.height=2;const g=pixel.getContext('2d');g.fillStyle='#b9a8a1';g.fillRect(0,0,2,2);localStorage.chat_bg_A=pixel.toDataURL('image/png');
    const profile={id:'fake',name:'仅本机',provider:'custom',apiKey:'synthetic-only',model:'fixture',baseUrl:origin+'/fixture-provider'};
    localStorage.api_profiles_v1=JSON.stringify([profile]);localStorage.api_active_profile='fake';localStorage.api_settings=JSON.stringify(profile);
   },server.origin);
   const p=await ctx.newPage();p.setDefaultTimeout(15000);
   async function go(id){await p.goto(server.origin+'/chat/v21/r21.html?chat='+id+'&type=role&name='+encodeURIComponent(id==='A'?'甲':'乙'));await p.waitForFunction(id=>window.MaoV21Chat?.current?.()?.id===id&&document.getElementById('chatStream').textContent.includes(id+' 合成消息 34'),id);}
   async function frame(){await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));}
   async function vv(h,top=0){
    await p.evaluate(([h,t])=>{const v=visualViewport;for(const k of ['height','offsetTop'])delete v[k];if(h!=null)Object.defineProperties(v,{height:{configurable:true,value:h},offsetTop:{configurable:true,value:t}});v.dispatchEvent(new Event('resize'));v.dispatchEvent(new Event('scroll'));},[h,top]);await frame();
   }
   const rect=()=>p.evaluate(()=>{const r=q=>document.querySelector(q).getBoundingClientRect(),s=document.querySelector('#chatStream');return {wall:getComputedStyle(document.querySelector('#p-chat')).backgroundImage,shell:r('#phone').height,canvas:r('#p-chat').height,w:r('#phone').width,header:r('#p-chat .chat-head').top,edge:visualViewport.offsetTop+visualViewport.height,top:visualViewport.offsetTop,row:r('#p-chat .composer').bottom,input:r('#messageInput').bottom,tail:r('#chatStream > :last-child').bottom,stream:r('#chatStream').bottom,scroll:s.scrollTop,docWidth:document.documentElement.scrollWidth,innerWidth,scrollY,on:document.querySelector('#phone').hasAttribute('data-v21-chat-ime')};});
   await go('A');await p.locator('#messageInput').tap();await frame();
   await p.evaluate(()=>{const s=document.getElementById('chatStream');s.scrollTop=s.scrollHeight});
   const base=await rect(),visible=height-323;assert.match(base.wall,/data:image\/png/);
   async function fit(label,follow=true){const m=await rect(),desc=name+' '+width+' '+label+' '+JSON.stringify(m);assert.ok(Math.abs(m.row-m.edge)<=2,desc);assert.ok(m.edge-m.input>=0&&m.edge-m.input<=16,desc);assert.ok(Math.abs(m.header-m.top)<=2,desc);assert.ok(Math.abs(m.canvas-base.canvas)<=2 && Math.abs(m.shell-base.shell)<=2 && Math.abs(m.w-base.w)<=2,desc);assert.equal(m.wall,base.wall);assert.ok(m.docWidth<=m.innerWidth+1,desc);if(follow)assert.ok(m.tail<=m.stream+1&&m.tail>=m.stream-50,desc);}
   await vv(visible,0);await fit('visual-only');
   await vv(visible-40,40);await fit('visual pan');
   await vv(null);await p.setViewportSize({width,height:visible});await frame();await p.evaluate(()=>window.scrollTo(0,240));await frame();await fit('resizes-content/pan');
   await vv(visible-75,55);await fit('mixed');
   // Someone reading earlier messages must not be dragged to the newest one.
   await p.locator('#chatStream').dispatchEvent('wheel',{deltaY:-150});
   await p.evaluate(()=>document.getElementById('chatStream').scrollTop=140);await vv(visible-95,50);
   let m=await rect();assert.ok(m.scroll<300 && m.tail>m.stream+80,JSON.stringify(m));await fit('browsing earlier messages',false);
   await p.locator('#messageInput').fill('键盘中发送');
   await p.locator('#p-chat .composer-row button.send').tap();await p.waitForFunction(()=>JSON.parse(localStorage.chat_history_A).some(m=>m.role==='assistant'&&m.text==='合成回复'));
   assert.equal(await p.locator('#messageInput').inputValue(),'');assert.equal(requests.length,1);
   await vv(null);await p.setViewportSize({width,height});await p.locator('#messageInput').blur();await p.waitForFunction(()=>!document.querySelector('#phone[data-v21-keyboard]'));await frame();
   m=await rect();assert.ok(Math.abs(m.row-base.row)<=1&&Math.abs(m.canvas-base.canvas)<=1&&m.scrollY===0,JSON.stringify(m));
   await go('B');assert.equal(await p.locator('#messageInput').inputValue(),'');assert.doesNotMatch(await p.locator('#chatStream').innerText(),/键盘中发送/);
   await ctx.close();
  }
 }finally{await browser?.close();await server.close();}
});
