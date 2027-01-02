import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit';
const b=await (apple?webkit:chromium).launch(apple?{}:{executablePath:process.env.CHROMIUM_PATH||undefined});
const s=await startPwaBuiltServer({root:process.env.DIST||'dist'});
try{
 const c=await b.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
 await c.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}}));
 await c.route(u=>u.origin!==new URL(s.origin).origin,r=>r.abort());
 await c.addInitScript(()=>{
  localStorage.ai_custom_characters=JSON.stringify([{id:'R',name:'样本',createdAt:1}]);
  localStorage.v21_chat_settings_R=JSON.stringify({textSnow:false,chatAvatar:false});
  localStorage.chat_history_R=JSON.stringify(Array.from({length:800},(_,i)=>({mid:'R'+i,role:i%2?'user':'assistant',type:'text',text:'样本聊天 '+i,time:1700000000000+i*1000})));
 });
 const p=await c.newPage();p.setDefaultTimeout(15000);
 if(!apple)await(await c.newCDPSession(p)).send('Emulation.setCPUThrottlingRate',{rate:4});
 await p.goto(s.origin+'/chat/v21/r21.html?chat=R&name='+encodeURIComponent('样本')+'&type=role');
 // Page through the real history before measuring the full 800-row workload.
 await p.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='R'&&document.querySelector('#chatStream .msg'));
 const stream=p.locator('#chatStream');
 let count=await stream.locator('.msg').count();
 while(count<800){
  await stream.evaluate(el=>{el.scrollTop=0;el.dispatchEvent(new WheelEvent('wheel',{deltaY:-120}));});
  await p.waitForFunction(n=>document.querySelectorAll('#chatStream .msg').length>n,count);
  count=await stream.locator('.msg').count();
 }
 await p.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='R'&&document.querySelectorAll('#chatStream .msg').length===800);
 const result=await p.evaluate(async()=>{
  const stream=document.querySelector('#chatStream'),bubble=stream.querySelector('.msg-body');
  const runtime=window.MaoV21Chat, beauty=window.MAOMAOV21Beauty;
  const original=stream.querySelectorAll,selectors=[];
  stream.querySelectorAll=function(x){selectors.push(x);return original.call(this,x)};
  const restore=()=>({padding:getComputedStyle(bubble).padding,bg:getComputedStyle(bubble).backgroundColor,gap:getComputedStyle(stream).gap});
  const initial=restore(),times=[];
  for(let n=0;n<3;n++){
   let ms=0;
   for(let i=0;i<12;i++){const t=performance.now();beauty.apply(runtime);ms+=performance.now()-t;}
   times.push(ms/12);
   await new Promise(requestAnimationFrame);
  }
  const syncScans=selectors.length;
  selectors.length=0;
  for(let i=0;i<12;i++){
   window.updateStreamingBubble('合成回复 '+i,'样本');
   await new Promise(requestAnimationFrame);
   await new Promise(requestAnimationFrame);
  }
  window.updateStreamingBubble('','样本');
  await new Promise(requestAnimationFrame);
  const steadyScans=selectors.filter(s=>s.includes('data-r3-beauty-props')||s==='.msg-body'||s==='.msg'||s==='.chat-avatar-mini').length;
  ChatBeauty.save('R',{myBubbleBg:'#123456',myBubbleOpacity:100,bubblePadding:19,bubbleGap:12});
  beauty.apply(runtime);
  const custom=getComputedStyle(stream.querySelector('.msg.me .msg-body')).backgroundColor;
  // Panel CSS styles existing and future rows without per-row attributes.
  const colored=()=>Array.from(stream.querySelectorAll('.msg-body')).filter(el=>
    getComputedStyle(el).backgroundColor==='rgb(18, 52, 86)');
  const styled=colored();
  if(styled.some(el=>!el.closest('.msg.me'))) throw Error('Own bubble color leaked to peer');
  const customCount=styled.length;
  ChatBeauty.reset('R');
  beauty.apply(runtime);
  if(colored().length) throw Error('Bubble color persisted after reset');
  const final=restore(),finalCount=stream.querySelectorAll('[data-r3-beauty-props]').length;
  return {initial,final,custom,customCount,finalCount,syncScans,steadyScans,times,rows:stream.querySelectorAll('.msg').length};
 });
 assert.deepEqual(result.initial,result.final);
 assert.equal(result.custom,'rgb(18, 52, 86)');
 assert.equal(result.finalCount,0);assert.ok(result.customCount===400);
 assert.ok(result.syncScans===0,JSON.stringify(result));
 assert.ok(result.steadyScans===0,JSON.stringify(result));
 assert.equal(result.rows,800);
 console.log(JSON.stringify({engine:apple?'webkit':'chromium',...result}));
}finally{await b.close();await s.close();}
