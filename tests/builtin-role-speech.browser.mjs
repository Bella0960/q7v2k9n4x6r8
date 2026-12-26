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
 if(new URL(r.url).pathname==='/api/accounts/me')return r.headers.get('cookie')?.includes('mao_synthetic=1')?Response.json({ok:true,account:fixture}):Response.json({error:{code:'LOGIN_REQUIRED'}},{status:401});
 return Response.json({ok:false},{status:404});
 }})}};
const server=http.createServer(async(req,res)=>{
 try{const r=await worker.fetch(new Request('http://'+req.headers.host+req.url,{headers:req.headers,method:req.method}),env);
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
   window.voiceProof={starts:[],systemCalls:0,spoken:[],packEvents:[]};const workerPost=Worker.prototype.postMessage,observedWorkers=new WeakSet();Worker.prototype.postMessage=function(m,...args){if((m?.action==='prepare'||m?.action==='speak')&&!observedWorkers.has(this)){observedWorkers.add(this);this.addEventListener('message',e=>{if(e.data?.kind)window.voiceProof.packEvents.push({kind:e.data.kind,verified:e.data.verified===true});});}if(m?.action==='speak')window.voiceProof.spoken.push(m.text);return workerPost.call(this,m,...args);};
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
 const p=await ctx.newPage();p.setDefaultTimeout(30000);
 const packRequests=[];p.on('request',r=>{if(r.url().includes('/shared/voice-pack/pack/model-'))packRequests.push(r.url());});
 await p.goto(origin+'/settings/settings.html');
 await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready===true);
 await p.evaluate(()=>{localStorage.ai_custom_characters=JSON.stringify([{id:'a',name:'同名角色'},{id:'b',name:'同名角色'}]);localStorage.chat_history_a=JSON.stringify([{mid:'m1',role:'assistant',type:'voice',duration:3,transcript:'你好，今天很开心。早点休息吧。',time:Date.now()}]);});
 await p.locator('.lp-item[data-idx="2"]').tap();
 const host=p.locator('.v9-shadow-host[data-v9-page="03"]');
 await host.locator('#openRoleSpeech').tap();
 const panel=host.locator('#localRoleSpeech03'),field=k=>panel.locator('[data-field="'+k+'"]');
 await panel.locator('h2').waitFor();
 assert.equal(packRequests.length,0,'voice pack must not download on entry');
 assert.equal(await field('voice').locator('option').count(),1,'system voice empty');
 await field('mode').selectOption('builtin');
 assert.equal(await field('voice').locator('option').count(),43,'twelve Chinese and thirty verified-language preset choices independent of device');
 assert.equal(packRequests.length,0,'choosing mode is not permission to download');
 assert.equal(await field('voice').inputValue(),'2','user-preferred female 02 recommended in draft');
 assert.equal(await panel.locator('[data-speech-advanced]').getAttribute('open'),null,'advanced controls default folded');
 assert.equal(await panel.locator('[data-voice-preset]').count(),4);
 await panel.locator('[data-voice-preset="soft"]').tap();
 assert.equal(await field('rate').inputValue(),'0.9');
 await panel.locator('[data-advanced-label]').tap();
 assert.equal(await field('pitch').getAttribute('step'),'0.01');assert.equal(await field('rate').getAttribute('step'),'0.01');
 assert.equal(await field('brightness').inputValue(),'-1');assert.equal(await field('pause').inputValue(),'0.24');
 // Verify the actual precise draft and custom preset state, not fake controls.
 await field('brightness').fill('-0.5');assert.equal(await panel.locator('[data-voice-preset][aria-pressed="true"]').count(),0);
 await panel.locator('[data-voice-preset="soft"]').tap();
 await panel.locator('[data-advanced-label]').tap();
 await field('voice').selectOption('2');
 await panel.locator('[data-pack-download]').waitFor();
 if(process.env.VOICE_DOWNLOAD_SHOT){await panel.locator('[data-pack-download]').scrollIntoViewIfNeeded();await p.screenshot({path:process.env.VOICE_DOWNLOAD_SHOT});}
 await panel.locator('[data-pack-download]').tap();
 if(process.env.VOICE_PROGRESS_SHOT){await panel.locator('.voice-pack-download progress').waitFor();await p.screenshot({path:process.env.VOICE_PROGRESS_SHOT});}
 await p.waitForFunction(()=>document.querySelector('.v9-shadow-host[data-v9-page="03"]').shadowRoot.querySelector('#localRoleSpeech03 [data-pack-download]').textContent.includes('检查已下载'),{},{timeout:150000});
 assert.equal(await p.evaluate(()=>voiceProof.starts.length),0,'explicit download must not synthesize or play');
 assert.equal(packRequests.length,6,'explicit download fetches exactly six verified model chunks');
 const downloadEvents=await p.evaluate(()=>voiceProof.packEvents);
 assert.ok(downloadEvents.some(x=>x.kind==='installed'&&x.verified));
 assert.ok(!downloadEvents.some(x=>['initializing','ready','audio'].includes(x.kind)),'verified download does not initialize an inference session or generate audio');
 assert.equal(await p.evaluate(()=>MaoRoleSpeech.read('a').mode),'off','download must not bind role');
 await panel.locator('[data-audition-text]').fill('你好');
 await panel.locator('[data-action="preview"]').tap();
 await p.waitForFunction(()=>window.voiceProof.starts.length===1,{},{timeout:150000});
 const firstSpeechEvents=await p.evaluate(()=>voiceProof.packEvents.map(x=>x.kind));assert.ok(firstSpeechEvents.includes('initializing')&&firstSpeechEvents.includes('ready')&&firstSpeechEvents.includes('audio'));
 const female=await p.evaluate(()=>window.voiceProof.starts[0]);assert.equal(await p.evaluate(()=>voiceProof.spoken[0]),'你好','typed audition reaches the actual worker');
 assert.ok(female.finite&&female.rms>0.001&&female.frames>0);assert.ok(Math.abs(female.rate-1.02)<.001);assert.equal(female.brightness,-1);assert.ok(Math.abs(female.volume-.94)<.001);
 await panel.locator('[data-action="preview"]').filter({hasText:'试听'}).waitFor({timeout:30000});
 assert.equal(await p.evaluate(()=>MaoRoleSpeech.read('a').mode),'off','preview does not bind');
 await panel.locator('[data-audition-text]').fill('');
 await field('voice').selectOption('3');await panel.locator('[data-voice-preset="deep"]').tap();
 await panel.locator('[data-action="preview"]').tap();
 await p.waitForFunction(()=>window.voiceProof.starts.length===2,{},{timeout:90000});
 const male=await p.evaluate(()=>window.voiceProof.starts[1]);
 assert.ok(male.finite&&male.rms>0.001&&male.frames>0);
 assert.notEqual(female.rms,male.rms,'actual independent speaker embeddings');
 await panel.locator('[data-action="preview"]').filter({hasText:'试听'}).waitFor({timeout:30000});
 // Additional verified male presets use the same real engine and exact distinct
 // embeddings. Cover one extra voice per engine, plus both common voices.
 await field('voice').selectOption(engine==='chromium'?'5':'6');
 await panel.locator('[data-action="preview"]').tap();
 await p.waitForFunction(()=>window.voiceProof.starts.length===3,{},{timeout:90000});
 const extra=await p.evaluate(()=>voiceProof.starts[2]);
 assert.ok(extra.finite&&extra.rms>0.001);assert.notEqual(extra.rms,male.rms);
 await panel.locator('[data-action="preview"]').filter({hasText:'试听'}).waitFor({timeout:30000});
 await panel.locator('[data-audition-text]').fill('你好');
 const added=engine==='chromium'?[7,8,9]:[10,11,12],newProof=[];
 for(const index of added){const n=await p.evaluate(()=>voiceProof.starts.length);await field('voice').selectOption(String(index));await panel.locator('[data-action="preview"]').tap();await p.waitForFunction(n=>voiceProof.starts.length===n+1,n,{timeout:90000});const audio=await p.evaluate(()=>voiceProof.starts.at(-1));assert.ok(audio.finite&&audio.rms>0.001&&audio.frames>0);newProof.push(audio.rms);await panel.locator('[data-action="preview"]').filter({hasText:'试听'}).waitFor({timeout:30000});}
 assert.equal(new Set(newProof).size,3,'three additional actual male embeddings have distinct output');
 console.log('NEW MALE PRESET PCM PASS',engine,newProof);
 await field('voice').selectOption('3');
 await panel.locator('[data-action="save"]').tap();
 assert.equal(await p.evaluate(()=>MaoRoleSpeech.read('a').mode),'builtin');
 assert.match(await p.evaluate(()=>MaoRoleSpeech.read('a').voice.uri),/zm_010/);
 assert.deepEqual(await p.evaluate(()=>{const v=MaoRoleSpeech.read('a');return [v.rate,v.pitch,v.pause,v.brightness]}),[.9,.94,.26,-1.5]);
 assert.equal(await p.evaluate(()=>MaoRoleSpeech.read('b').mode),'off','same-name role remains isolated');
 assert.equal(await p.evaluate(()=>voiceProof.systemCalls),0,'no system fallback');
 assert.equal(requests.length,0,'no third-party requests or paid endpoint');
 console.log('BUILTIN ACTUAL SETTINGS PASS', {engine,female,male,packRequests:packRequests.length,external:requests.length});
 await p.goto(origin+'/chat/v21/r21.html?chat=a');await p.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='a');
 await p.locator('.r11-voice-transcript').waitFor({state:'attached'});
 const transcript=p.locator('.r11-voice-transcript').first();
 if(!await transcript.isVisible())await transcript.locator('..').locator('button[aria-expanded]').first().tap();
 await transcript.getByText('你好，今天很开心。早点休息吧。').waitFor();
 assert.equal(await transcript.locator('.r11-role-playback span').textContent(),'AI 合成');
 await transcript.locator('.r11-role-playback span').evaluate(el=>{window.voiceProof.transitions=[];new MutationObserver(()=>window.voiceProof.transitions.push(el.textContent)).observe(el,{childList:true,characterData:true,subtree:true});});
 await transcript.locator('.r11-role-playback button').tap();
 await p.waitForFunction(()=>window.voiceProof.starts.length===1,{},{timeout:150000});
 assert.equal(await p.evaluate(()=>voiceProof.systemCalls),0);
 assert.equal(requests.length,0);
 assert.ok((await p.evaluate(()=>voiceProof.starts[0])).rms>0.001);
 await p.waitForFunction(()=>voiceProof.starts.length===2,{},{timeout:90000});
 const played=await p.evaluate(()=>({starts:voiceProof.starts,transitions:voiceProof.transitions}));
 assert.ok(played.transitions.some(t=>t.includes('句间停顿')),'real sentence pause state observed');
 const firstDuration=played.starts[0].frames/played.starts[0].sampleRate/played.starts[0].rate*1000;
 assert.ok(played.starts[1].time-played.starts[0].time>=firstDuration+180,'second audio follows actual playback and configured pause');
 assert.ok(played.starts[1].rms>0.001);
 assert.equal(packRequests.length,6,'downloaded local voice pack survives navigation; not a second 114MB download');
 console.log('BUILTIN ACTUAL CHAT PASS', {engine,packRequests:packRequests.length});
}catch(e){console.log('BUILTIN FAILURE',String(e));throw e;}
finally{await browser.close();await new Promise(r=>server.close(r));}
