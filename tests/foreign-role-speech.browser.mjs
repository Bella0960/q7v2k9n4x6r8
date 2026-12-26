import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import {webkit,chromium,devices} from 'playwright';
import worker from '../worker.js';
const engine=process.env.ENGINE||'chromium';
const cold=process.env.CASE==='cold';
const noncancelable=process.env.CASE==='noncancelable';
let blockBridge=false, releaseBridge;
const bridgeDelay=new Promise(resolve=>{releaseBridge=resolve;});
const android=process.env.DEVICE==='android';
const folder=process.env.DIST||'dist';
let licenseAccepted=false;const version='supertonic3-3cadd1ee6394adea1bd021217a0e650ede09a323';
const fixture={id:'MAO-TESTTESTTEST0001',username:'QA Synthetic',role:'user',status:'active'};
const assets={async fetch(request){
 const u=new URL(request.url);const name=u.pathname.replace(/^\//,'')||'index.html';
 if(name.includes('..'))return new Response(null,{status:400});
 if(blockBridge&&u.pathname==='/settings/js/v9-real-bridge.js')await bridgeDelay;
 const types={html:'text/html',js:'text/javascript',mjs:'text/javascript',css:'text/css',json:'application/json',png:'image/png',svg:'image/svg+xml',woff2:'font/woff2'};
 const type=types[name.split('.').at(-1)]|| (name.endsWith('.wasm')?'application/wasm':'application/octet-stream');
 try{return new Response(await fs.readFile(folder+'/'+name),{headers:{'content-type':type,'access-control-allow-origin':'*'}})}
 catch{return new Response(null,{status:404})}
}};
const env={ASSETS:assets,CLOUD_DB:{idFromName:()=>1,get:()=>({fetch:async r=>{
 if(new URL(r.url).pathname==='/api/voice-license/accept'){const b=await r.json();if(b.accepted!==true||b.version!==version)return Response.json({ok:false},{status:400});licenseAccepted=true;return Response.json({ok:true,accepted:true,version});}
 if(new URL(r.url).pathname==='/api/voice-license/status')return Response.json({ok:true,accepted:licenseAccepted,version});
 if(new URL(r.url).pathname==='/api/accounts/me')return r.headers.get('cookie')?.includes('mao_synthetic=1')?Response.json({ok:true,account:fixture}):Response.json({error:{code:'LOGIN_REQUIRED'}},{status:401});
 return Response.json({ok:false},{status:404});
 }})}};
const server=http.createServer(async(req,res)=>{
 try{const chunks=[];if(!['GET','HEAD'].includes(req.method))for await(const chunk of req)chunks.push(chunk);const r=await worker.fetch(new Request('http://'+req.headers.host+req.url,{headers:req.headers,method:req.method,...(chunks.length?{body:Buffer.concat(chunks)}:{})}),env);
 res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));}
 catch(e){console.error(e);res.writeHead(500).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await (engine==='webkit'?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
const ctx=await browser.newContext({...devices[android?'Pixel 7':process.env.DEVICE||'iPhone 13'],...(process.env.SCREEN_390==='1'?{viewport:{width:390,height:844},screen:{width:390,height:844}}:{}),serviceWorkers:'block',reducedMotion:'reduce'});
try {
 await ctx.addCookies([{name:'mao_synthetic',value:'1',url:origin}]);
 const requests=[];
 await ctx.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.origin!==origin||url.pathname.includes('t2a_v2')){requests.push(url.href);return route.abort();}
   return route.continue();
 });

 await ctx.addInitScript(()=>{
   window.voiceProof={starts:[],systemCalls:0,spoken:[],packEvents:[]};const workerPost=Worker.prototype.postMessage,observedWorkers=new WeakSet();Worker.prototype.postMessage=function(m,...args){if((m?.action==='prepare'||m?.action==='speak')&&!observedWorkers.has(this)){observedWorkers.add(this);this.addEventListener('message',e=>{if(e.data?.kind)window.voiceProof.packEvents.push({kind:e.data.kind,verified:e.data.verified===true});});}if(m?.action==='speak')window.voiceProof.spoken.push({text:m.text,lang:m.lang,voice:m.voice});return workerPost.call(this,m,...args);};
   const t=new EventTarget();
   Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{
     getVoices:()=>[],addEventListener:(...a)=>t.addEventListener(...a),removeEventListener:(...a)=>t.removeEventListener(...a),
     speak:()=>window.voiceProof.systemCalls++,cancel:()=>{}
   }});
   const makeGain=AudioContext.prototype.createGain;
   AudioContext.prototype.createGain=function(...a){const node=makeGain.apply(this,a);window.voiceProof.lastGain=node;return node;};
   const makeFilter=AudioContext.prototype.createBiquadFilter;
   AudioContext.prototype.createBiquadFilter=function(...a){const node=makeFilter.apply(this,a);window.voiceProof.lastTone=node;return node;};
   const start=AudioBufferSourceNode.prototype.start;
   AudioBufferSourceNode.prototype.start=function(...args){
     const b=this.buffer;if(b){const a=b.getChannelData(0);let sum=0;for(const x of a)sum+=x*x;
       window.voiceProof.starts.push({frames:a.length,rms:Math.sqrt(sum/a.length),finite:a.every(Number.isFinite),sampleRate:b.sampleRate,rate:this.playbackRate.value,brightness:window.voiceProof.lastTone?.gain.value,volume:window.voiceProof.lastGain?.gain.value,time:performance.now()});
     }return start.apply(this,args);
   };
 });
 const p=await ctx.newPage();p.setDefaultTimeout(30000);p.on('console',m=>{if(m.type()==='error'||m.type()==='warning')console.log('BROWSER',m.text().slice(0,250));});p.on('pageerror',e=>console.log('PAGEERROR',e.message));p.on('response',r=>{if(r.url().includes('foreign-voice-pack')||r.url().includes('voice-license'))console.log('HTTP',r.status(),new URL(r.url()).pathname);});
 const packRequests=[];p.on('request',r=>{if(r.url().includes('/shared/foreign-voice-pack/pack/')&&r.url().endsWith('.bin'))packRequests.push(r.url());});
 await p.goto(origin+'/settings/settings.html');
 await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready===true);
 await p.evaluate(()=>{localStorage.ai_custom_characters=JSON.stringify([{id:'a',name:'同名角色'},{id:'b',name:'同名角色'}]);localStorage.chat_history_a=JSON.stringify([{mid:'m1',role:'assistant',type:'voice',duration:3,transcript:'こんにちは。',time:Date.now()}]);});
 await p.locator('.lp-item[data-idx="2"]').tap();
 const host=p.locator('.v9-shadow-host[data-v9-page="03"]');
 await host.locator('#openRoleSpeech').tap();
 const panel=host.locator('#localRoleSpeech03'),field=k=>panel.locator('[data-field="'+k+'"]');
 await panel.locator('h2').waitFor();
 assert.equal(packRequests.length,0);
 await field('mode').selectOption('builtin');
 assert.equal(await field('voice').locator('option').count(),43);
 await field('voice').selectOption('23');
 await panel.locator('[data-foreign-license]').waitFor();
 assert.equal(await panel.locator('[data-foreign-license]').evaluate(el=>el.open),false);assert.match(await panel.locator('[data-foreign-license] summary').innerText(),/模型来源与许可/);
 assert.equal(packRequests.length,0,'no model before explicit consent');
 await panel.locator('[data-pack-download]').tap();assert.equal(packRequests.length,0);assert.equal(await panel.locator('[data-foreign-license]').evaluate(el=>el.open),true);assert.match(await panel.locator('[data-foreign-license]').innerText(),/OpenRAIL-M/);assert.match(await panel.locator('[data-foreign-license]').innerText(),/AI 合成/);
 await panel.locator('[data-foreign-accept]').tap();await p.waitForFunction(()=>MaoBuiltinSpeech.licenseAccepted());
 assert.ok(licenseAccepted,'server acceptance written');assert.equal(packRequests.length,0,'consent alone does not start large download');await p.waitForFunction(()=>document.querySelector('.v9-shadow-host[data-v9-page="03"]').shadowRoot.querySelector('#localRoleSpeech03 [data-foreign-license]').open===false);assert.match(await panel.locator('[data-foreign-license] summary').innerText(),/已确认/);assert.equal(await panel.locator('[data-foreign-accept]').isVisible(),false);if(process.env.LICENSE_SHOT){await panel.locator('[data-foreign-license]').scrollIntoViewIfNeeded();await p.screenshot({path:process.env.LICENSE_SHOT});}
 await panel.locator('[data-pack-download]').tap();
 const debug=setInterval(async()=>{try{console.log('PACK',await panel.locator('.voice-pack-download').first().innerText({timeout:1000}));}catch{}},5000);debug.unref();
 await p.waitForFunction(()=>document.querySelector('.v9-shadow-host[data-v9-page="03"]').shadowRoot.querySelector('#localRoleSpeech03 [data-pack-download]').textContent.includes('检查已下载'),{},{timeout:180000});
 clearInterval(debug);assert.equal(await p.evaluate(()=>voiceProof.starts.length),0);assert.equal(new Set(packRequests).size,12);assert.equal(packRequests.length,12);
 const downloadEvents=await p.evaluate(()=>voiceProof.packEvents);assert.ok(downloadEvents.some(x=>x.kind==='installed'&&x.verified));assert.ok(!downloadEvents.some(x=>['initializing','ready','audio'].includes(x.kind)),'download does not initialize four foreign ONNX sessions');
 for(const [index,lang,utterance] of [['23','ja','こんにちは。'],['33','ko','안녕하세요.'],['13','en','Hello there.'],['28','ja','おやすみなさい。']]){
  await field('voice').selectOption(index);await panel.locator('[data-audition-text]').fill(utterance);
  const n=await p.evaluate(()=>voiceProof.starts.length);await panel.locator('[data-action="preview"]').tap();await p.waitForFunction(n=>voiceProof.starts.length===n+1,n,{timeout:90000});
  const eventKinds=await p.evaluate(()=>voiceProof.packEvents.map(x=>x.kind));assert.ok(eventKinds.includes('initializing')&&eventKinds.includes('ready')&&eventKinds.includes('audio'));
  const v=await p.evaluate(()=>({pcm:voiceProof.starts.at(-1),call:voiceProof.spoken.at(-1)}));assert.ok(v.pcm.finite&&v.pcm.rms>0.001&&v.pcm.frames>0);assert.equal(v.call.lang,lang);assert.equal(v.call.text,utterance);assert.equal(v.call.voice,index==='28'?'F1':'M1');
  await panel.locator('[data-action="preview"]').filter({hasText:'试听'}).waitFor({timeout:30000});
 }
 await field('voice').selectOption('23');await panel.locator('[data-action="save"]').tap();assert.match(await p.evaluate(()=>MaoRoleSpeech.read('a').voice.uri),/foreign-v1:ja:M1/);
 assert.equal(await p.evaluate(()=>MaoRoleSpeech.read('b').mode),'off');
 await p.goto(origin+'/chat/v21/r21.html?chat=a');await p.waitForFunction(()=>MaoV21Chat?.current()?.id==='a');const transcript=p.locator('.r11-voice-transcript').first();await transcript.waitFor({state:'attached'});if(!await transcript.isVisible())await transcript.locator('..').locator('button[aria-expanded]').first().tap();assert.match(await transcript.locator('.r11-role-playback').innerText(),/AI 合成/);await transcript.locator('.r11-role-playback button').tap();await p.waitForFunction(()=>voiceProof.starts.length===1,{},{timeout:150000});assert.ok((await p.evaluate(()=>voiceProof.starts[0])).rms>0.001);assert.equal(packRequests.length,12,'verified foreign model reused across pages');assert.equal(requests.length,0);assert.equal(await p.evaluate(()=>voiceProof.systemCalls),0);
 console.log('FOREIGN ACTUAL JA KO EN / R21 PASS',engine,packRequests.length);
}catch(e){console.log('FOREIGN FAILURE',String(e));throw e;}finally{await browser.close();await new Promise(r=>server.close(r));}
