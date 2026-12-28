import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const a=process.env.ENGINE==='webkit',engine=a?webkit:chromium,b=await engine.launch({executablePath:a?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH});
const stock=u=>{const m=new URL(u).pathname.match(/\/r21-(snow|forest|ridge)(?:-[^/]+)?\.jpg$/);return m?.[1]};
try{for(const root of [process.env.BASE,'dist'].filter(Boolean)){
 const s=await startPwaBuiltServer({root}),c=await b.newContext({...devices[a?'iPhone 13':'Pixel 7'],serviceWorkers:'block'}),p=await c.newPage();p.setDefaultTimeout(11000);
 try{
  let release,received;const waiting=new Promise(ok=>{received=ok}),held=new Promise(ok=>{release=ok});
  await c.route('**/*',async r=>{const u=r.request().url();if(new URL(u).origin!==s.origin)return r.abort();if(root==='dist'&&stock(u)==='forest'){received();await held;}return r.continue();});
  await c.addInitScript(()=>{localStorage.ai_custom_characters=JSON.stringify([{id:'r',name:'角色'}]);localStorage.chat_history_r=JSON.stringify([{mid:'u',role:'user',text:'一条普通的消息',time:1000}]);});
  const req=[];p.on('request',r=>{const k=stock(r.url());if(k)req.push(k)});
  await p.goto(s.origin+'/chat/v21/r21.html?chat=r&type=role');await p.waitForFunction(()=>window.MaoV21Chat?.current?.()?.id==='r'&&document.querySelector('#p-chat.active #chatStream .msg-body')?.textContent.includes('普通'));
  await p.waitForTimeout(550);const before=req.slice();assert.deepEqual([...new Set(before)].sort(),root==='dist'?[]:['forest','ridge','snow']);
  await p.locator('#p-chat .chat-head > button').last().tap();await p.waitForFunction(()=>document.querySelector('#p-chatSettings.active .hero .forest'));const cover=p.locator('#p-chatSettings.active .hero .forest');
  if(root==='dist'){
   await Promise.race([waiting,p.waitForTimeout(5000).then(()=>{throw Error('visible cover never requested')})]);
   // The real menu/back actions can be used while the actual first-use JPG is
   // stalled; do not delay the navigation to hide its network latency.
   await p.locator('#p-chatSettings.active .nav button').first().tap();await p.locator('#p-chat.active').waitFor();release();await p.waitForTimeout(420);await p.locator('#p-chat .chat-head > button').last().tap();await cover.waitFor();
  }
  const decoded=async el=>el.evaluate(async e=>{const field=getComputedStyle(e).backgroundImage,u=field.match(/^url\(["']?(.+?)["']?\)$/)?.[1];if(!u)throw Error('visible stock photo missing: '+field);const img=new Image();img.src=u;await img.decode();return [img.naturalWidth,img.naturalHeight,new URL(u,location.href).pathname]});
  const actual=await decoded(cover);assert.equal(stock(new URL(actual[2],s.origin)), 'forest');assert.ok(actual[0]>60&&actual[1]>60);assert.ok(req.includes('forest'));
  // Transitioning out must keep the actual outgoing photo until the ordinary
  // page motion is finished, instead of flashing empty on the way out.
  await p.locator('#p-chatSettings.active .nav button').first().tap();await p.waitForFunction(()=>document.querySelector('#p-chat.active'));const departing=await p.locator('#p-chatSettings').evaluate(e=>[e.classList.contains('route-exit'),getComputedStyle(e.querySelector('.hero .forest')).backgroundImage]);
  if(departing[0])assert.match(departing[1],/r21-forest/);await p.waitForTimeout(450);
  // Explicit page navigation used in the real app. Original embedded defaults and
  // dimensions survive even though hidden pages no longer request their content.
  const vars=await p.evaluate(()=>{const e=document.getElementById('phone'),s=getComputedStyle(e);return ['snow','forest','ridge'].map(x=>[x,s.getPropertyValue('--'+x)])});
  for(const [label,v] of vars){assert.ok(v.includes('r21-'+label),v)}
  const allSizes=await p.evaluate(async()=>{const style=getComputedStyle(document.getElementById('phone'));return Promise.all(['snow','forest','ridge'].map(async n=>{const url=style.getPropertyValue('--'+n).trim().replace(/^url\(["']?|["']?\)$/g,'');const img=new Image();img.src=url;await img.decode();return[n,img.naturalWidth,img.naturalHeight]}));});assert.ok(allSizes.every(([,w,h])=>w>60&&h>60));
  console.log(JSON.stringify({engine:engine.name(),root,before,visibleSettingsCover:actual,originals:allSizes,outgoing:departing[0]}));
 }finally{await c.close();await s.close();}
}}finally{await b.close();}
