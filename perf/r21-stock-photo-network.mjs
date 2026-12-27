// One cold role conversation, fresh local origin/profile per sample. Paired
// order is reversed every other sample. The local server is not a mobile carrier.
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from '../tests/helpers/pwa-built-server.mjs';
const a=process.env.ENGINE==='webkit',e=a?webkit:chromium,b=await e.launch({executablePath:a?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH}),dirs=[process.env.BASE,'dist'].filter(Boolean);
try{for(let n=0;n<Number(process.env.N||4);n++)for(const dir of n%2?[...dirs].reverse():dirs){
 const s=await startPwaBuiltServer({root:dir}),c=await b.newContext({...devices[a?'iPhone 13':'Pixel 7'],serviceWorkers:'block'}),p=await c.newPage();
 try{
  if(!a){const d=await c.newCDPSession(p);await d.send('Emulation.setCPUThrottlingRate',{rate:4});await d.send('Network.emulateNetworkConditions',{offline:false,latency:120,downloadThroughput:500000,uploadThroughput:150000});}
  await c.addInitScript(()=>{localStorage.ai_custom_characters=JSON.stringify([{id:'r',name:'甲'}]);localStorage.chat_history_r=JSON.stringify(Array.from({length:60},(_,i)=>({mid:'r'+i,role:i%2?'assistant':'user',type:'text',text:'历史 '+i,time:1700000000+i})));function check(){const cell=document.querySelector('#p-chat.active #chatStream .msg-body');if(cell?.textContent&&getComputedStyle(cell).visibility==='visible'){requestAnimationFrame(()=>{window.__firstChat=performance.now()});return;}requestAnimationFrame(check);}requestAnimationFrame(check);});
  await p.goto(s.origin+'/chat/v21/r21.html?chat=r&type=role&name=r');await p.waitForFunction(()=>window.__firstChat&&window.MaoV21Chat?.current?.()?.id==='r');const data=await p.evaluate(()=>{const nav=performance.getEntriesByType('navigation')[0],pics=performance.getEntriesByType('resource').filter(r=>/\/r21-(snow|forest|ridge)(?:-[^/]+)?\.jpg$/.test(new URL(r.name).pathname));return{first:Math.round(__firstChat),load:Math.round(nav.loadEventEnd),pictures:pics.length,bytes:pics.reduce((s,r)=>s+r.decodedBodySize,0)}});
  assert.equal(data.pictures,dir==='dist'?0:3);console.log(JSON.stringify({dir,n,engine:e.name(),...data}));
 }finally{await c.close();await s.close();}
}}finally{await b.close();}
