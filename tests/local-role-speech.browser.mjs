import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import {webkit,chromium,devices} from 'playwright';
import worker from '../worker.js';
const engine=process.env.ENGINE||'webkit';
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
 const type=types[name.split('.').at(-1)]||'application/octet-stream';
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
   // Register synthetic voices and instrument browser speech API only; the
   // app policy, Settings/R21 scripts, account scope and navigation are real.
   window.fixture={spoken:[],cancel:0,listeners:0,voices:[
     {localService:true,voiceURI:'os:a',name:'系统甲',lang:'zh-CN'},
     {localService:true,voiceURI:'os:b',name:'系统乙',lang:'en-US'},
     {localService:false,voiceURI:'remote:r',name:'远程声线',lang:'zh-CN'}]};
   const t=new EventTarget();
   Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{
     getVoices:()=>fixture.voices,
     addEventListener:(...a)=>{fixture.listeners++;t.addEventListener(...a);},
     removeEventListener:(...a)=>{fixture.listeners--;t.removeEventListener(...a);},
     speak:u=>fixture.spoken.push(u),cancel:()=>fixture.cancel++
   }});
   window.triggerVoices=()=>t.dispatchEvent(new Event('voiceschanged'));
   window.SpeechSynthesisUtterance=function(text){this.text=text;};
   let hidden=false;
   Object.defineProperty(document,'hidden',{configurable:true,get:()=>hidden});
   window.fixtureHidden=next=>{hidden=next;document.dispatchEvent(new Event('visibilitychange'));};
 });
 const p=await ctx.newPage();p.setDefaultTimeout(12000);
 await p.goto(origin+'/settings/settings.html');
 await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready===true);
 await p.evaluate(()=>{
   localStorage.ai_custom_characters=JSON.stringify([{id:'a',name:'同名角色'},{id:'b',name:'同名角色'}]);
   localStorage.chat_history_a=JSON.stringify([{mid:'m1',role:'assistant',type:'voice',duration:5,transcript:'合成段落',time:Date.now()}]);
 });
 await p.locator('.lp-item[data-idx="2"]').tap();
 const host=p.locator('.v9-shadow-host[data-v9-page="03"]');
 await host.locator('#previewButton').waitFor();
 const panel=host.locator('#localRoleSpeech03');
 const capture=process.env.SCREEN_PREFIX;
 assert.equal(await host.locator('#stepRoleSpeech').count(),0);
 assert.ok(await host.locator('#openRoleSpeech').evaluate(b=>!!(b.compareDocumentPosition(b.getRootNode().getElementById('saveAll'))&Node.DOCUMENT_POSITION_PRECEDING)));
 await host.locator('#openRoleSpeech').scrollIntoViewIfNeeded();
 if(capture)await p.screenshot({path:capture+'-entry.png',animations:'disabled',scale:'css'});
 await host.locator('#openRoleSpeech').tap();
 await panel.locator('h2').waitFor({state:'visible'});
 assert.equal(await panel.getAttribute('aria-hidden'),'false');
 const field=k=>panel.locator('[data-field="'+k+'"]');
 await p.waitForFunction(()=>fixture.listeners===1);
 assert.equal(await field('role').locator('option').count(),2);
 assert.doesNotMatch(await field('voice').textContent(),/远程声线/);
 assert.equal(await field('voice').locator('optgroup').count(),2);
 if(capture){
   await p.screenshot({path:capture+'-page.png',animations:'disabled',scale:'css'});
   await panel.evaluate(el=>{el.scrollTop=el.scrollHeight});
   await p.screenshot({path:capture+'-lower.png',animations:'disabled',scale:'css'});
   await panel.evaluate(el=>{el.scrollTop=0});
 }
 const hit=panel.locator('[data-speech-range]').first(),pitch=field('pitch');
 await hit.scrollIntoViewIfNeeded();const box=await hit.boundingBox();
 await pitch.fill('1');
 await p.mouse.move(box.x+box.width/2,box.y+12);await p.mouse.down();
 await p.mouse.move(box.x+box.width/2+2,box.y+58,{steps:6});await p.mouse.up();
 assert.equal(await pitch.inputValue(),'1','vertical movement must not change value');
 await p.mouse.move(box.x+box.width*.2,box.y+12);await p.mouse.down();
 await p.mouse.move(box.x+box.width*.8,box.y+13,{steps:6});await p.mouse.up();
 assert.ok(Number(await pitch.inputValue())>1.4,'horizontal drag adjusts value');
 await pitch.fill('1');await pitch.press('ArrowRight');
 assert.equal(Number(await pitch.inputValue()),1.05,'native keyboard increment');
 if(engine==='chromium'){
   const cdp=await ctx.newCDPSession(p);await hit.scrollIntoViewIfNeeded();
   const b=await hit.boundingBox(),x=b.x+b.width/2,y=b.y+b.height/2;
   await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
   for(let i=1;i<=8;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+1,y:y-i*8}]});
   await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   assert.equal(Number(await pitch.inputValue()),1.05,'vertical touchscreen drag must not alter value');
 }
 await panel.locator('[data-action="reset"]').tap();
 for(const key of ['pitch','rate','volume'])assert.equal(Number(await field(key).inputValue()),1);


 const catalog=host.locator('#speechCatalog');
 // An unbound role may browse the built-in library immediately. Its pack
 // download/permission controls must be present even before any role binding.
 const packRequests=[];p.on('request',request=>{const u=new URL(request.url());if(/\/shared\/(?:foreign-)?voice-pack\/(?:pack|voices)\//.test(u.pathname))packRequests.push(u.pathname);});
 await field('mode').selectOption('off');
 await panel.locator('#openSpeechCatalog').tap();
 await catalog.locator('h2').waitFor({state:'visible'});
 assert.equal(await catalog.locator('#speechCatalogList .bind-item').count(),42);
 await catalog.locator('[data-pack-download]').waitFor({state:'visible'});
 assert.equal(await p.evaluate(()=>MaoRoleSpeech.read('a').mode),'off');
 await catalog.locator('#speechGroup').selectOption('lang:ja-JP');
 assert.equal(await catalog.locator('#speechCatalogList .bind-item').count(),10);
 await catalog.locator('[data-foreign-license]').waitFor({state:'visible'});
 assert.equal(await catalog.locator('[data-foreign-license]').evaluate(el=>el.open),false);
 await catalog.locator('[data-pack-download]').tap();
 assert.equal(await catalog.locator('[data-foreign-license]').evaluate(el=>el.open),true);
 const license=catalog.locator('[data-foreign-license]');
 assert.equal(await panel.locator('[data-foreign-license]').evaluate(el=>el.open),false,'background page stays closed');
 await license.locator('summary').tap();
 assert.equal(await license.evaluate(el=>el.open),false);
 await catalog.locator('[data-pack-download]').tap();
 assert.equal(await license.evaluate(el=>el.open),true);
 assert.equal(packRequests.length,0,'opening library and license must not download model assets');
 await catalog.locator('#speechGroup').selectOption('');
 await catalog.locator('[data-back]').tap();
 assert.equal(await catalog.getAttribute('aria-hidden'),'true');
 // Device voices remain an explicit fallback alongside built-in voices.
 await field('mode').selectOption('local');
 await panel.locator('#openSpeechCatalog').tap();
 await catalog.locator('h2').waitFor({state:'visible'});
 assert.equal(await catalog.getAttribute('aria-hidden'),'false');
 assert.equal(await catalog.locator('#speechCatalogList .bind-item').count(),2);
 if(capture){
   await catalog.locator('#speechGroup').selectOption('lang:en-US');
   assert.equal(await catalog.locator('#speechCatalogList .bind-item').count(),1);
   await p.screenshot({path:capture+'-group.png',animations:'disabled',scale:'css'});
   await catalog.locator('#speechGroup').selectOption('');
 }

 if(capture)await p.screenshot({path:capture+'-catalog.png',animations:'disabled',scale:'css'});
 await catalog.locator('#speechSearch').fill('en-US');
 assert.equal(await catalog.locator('#speechCatalogList .bind-item').count(),1);
 await catalog.getByRole('button',{name:'[ 收藏 ]',exact:true}).tap();
 await catalog.locator('#speechSearch').fill('');
 await catalog.locator('#speechGroup').selectOption('favorites');
 assert.equal(await catalog.locator('#speechCatalogList .bind-item').count(),1);
 await catalog.getByRole('button',{name:'[ 试听 ]',exact:true}).tap();
 assert.equal(await p.evaluate(()=>fixture.spoken.at(-1).lang),'en-US');
 assert.equal(await p.evaluate(()=>MaoRoleSpeech.read('a').mode),'off','catalog trial does not save a binding');
 await p.evaluate(()=>fixture.spoken.at(-1).onstart());
 await catalog.locator('#speechGroup').selectOption('recent');
 assert.equal(await catalog.locator('#speechCatalogList .bind-item').count(),1);
 await catalog.getByRole('button',{name:'[ 选用 ]',exact:true}).tap();
 assert.equal(await catalog.getAttribute('aria-hidden'),'true');
 assert.equal(await field('mode').inputValue(),'local');
 assert.equal(await field('voice').inputValue(),'2');
 await p.evaluate(()=>{fixture.spoken.length=0;fixture.cancel=0;});
 await field('mode').selectOption('local');
 await field('voice').selectOption('1');
 await field('rate').fill('1.3');await field('volume').fill('0.6');await field('pitch').fill('0.8');
 await panel.locator('[data-action="save"]').tap();
 assert.equal(await p.evaluate(()=>MaoRoleSpeech.read('b').mode),'off');
 const play=panel.locator('[data-action="preview"]');
 await play.tap();
 const inspect=()=>p.evaluate(()=>fixture.spoken.map(u=>[u.voice.voiceURI,u.lang,u.rate,u.pitch,u.volume,u.text]));
 assert.deepEqual((await inspect())[0].slice(0,5),['os:a','zh-CN',1.3,.8,.6]);
 assert.match(await panel.locator('[data-state]').textContent(),/等待/);
 await p.evaluate(()=>fixture.spoken[0].onstart());
 assert.match(await panel.locator('[data-state]').textContent(),/正在播放/);
 await p.evaluate(()=>fixtureHidden(true));
 assert.equal(await p.evaluate(()=>fixture.cancel),1);
 assert.equal(await p.evaluate(()=>fixture.listeners),0);
 await p.evaluate(()=>{fixture.spoken[0].onstart();fixtureHidden(false);});
 assert.doesNotMatch(await panel.locator('[data-state]').textContent(),/正在播放/);
 await field('background').tap();
 assert.equal(await field('background').getAttribute('aria-pressed'),'true');
 await panel.locator('[data-action="save"]').tap();await play.tap();
 await p.evaluate(()=>{fixture.spoken[1].onstart();fixtureHidden(true);});
 assert.equal(await p.evaluate(()=>fixture.cancel),1);
 await p.evaluate(()=>{fixtureHidden(false);fixture.voices=fixture.voices.filter(v=>v.voiceURI!=='os:a');triggerVoices();});
 await play.tap();
 await play.tap();
 assert.match(await panel.locator('[data-state]').textContent(),/重新选择/);
 assert.equal((await inspect()).length,2);
 await field('role').selectOption('b');
 await field('mode').selectOption('local');await field('voice').selectOption('1');
 await panel.locator('[data-action="save"]').tap();await play.tap();
 assert.deepEqual((await inspect())[2].slice(0,2),['os:b','en-US']);
 // No device callback: one finite startup deadline (accelerate only the
 // named local-speech timer, without changing any Settings UI schedule).
 await p.evaluate(()=>{
   const clock=window.setTimeout;
   window.setTimeout=function(fn,ms,...args){
     if(fn.name!=='roleSpeechStartDeadline')return clock(fn,ms,...args);
     window.setTimeout=clock; // Only shorten this one missing-device-callback scenario.
     return clock(fn,60,...args);
   };
 });
 await play.tap();await play.tap();
 await panel.locator('[data-state]').getByText('设备没有开始播放',{exact:false}).waitFor();
 assert.match(await play.textContent(),/试听/);
 // Old configured MiniMax preview and the new local path are mutually
 // exclusive. Test only its lifecycle callback, never an actual paid request.
 await p.evaluate(()=>{
   window.mm={calls:[],stops:0};
   MaomaoTTS={isConfigured:()=>true,stop:()=>mm.stops++,speak:(text,options)=>{
     mm.calls.push({text,options});options.onState('playing');return Promise.resolve({played:true});
   }};
 });
 await play.tap();
 await p.evaluate(()=>fixture.spoken.at(-1).onstart());
 const priorCancel=await p.evaluate(()=>fixture.cancel);
 await panel.locator('[data-back=localRoleSpeech03]').tap();
 await p.waitForFunction(()=>fixture.listeners===0);
 assert.equal(await p.evaluate(()=>fixture.cancel),priorCancel+1);
 await host.locator('#previewText').fill('旧入口合成试听');
 await host.locator('#previewButton').tap();
 assert.equal(await p.evaluate(()=>fixture.cancel),priorCancel+1);
 assert.equal(await p.evaluate(()=>mm.calls.length),1);
 const oldStopped=await p.evaluate(()=>mm.stops);
 await host.locator('#openRoleSpeech').tap();
 await p.waitForFunction(()=>fixture.listeners===1);
 await play.tap();
 assert.equal(await p.evaluate(()=>mm.stops),oldStopped+1);
 assert.equal(await p.evaluate(()=>mm.calls.length),1,'本机试听不触发计费预览');
 await play.tap();
 await field('mode').selectOption('minimax');await panel.locator('[data-action="save"]').tap();
 await play.tap();await panel.locator('[data-state]').getByText('正在播放',{exact:true}).waitFor();
 await p.evaluate(()=>mm.calls.at(-1).options.onState('error',{code:'AUDIO_DECODE'}));
 await panel.locator('[data-state]').getByText('MiniMax 未能播放',{exact:false}).waitFor();
 assert.match(await play.textContent(),/试听/);
 // A free draft audition must not dispatch the still-saved paid role mode.
 const paidBefore=await p.evaluate(()=>mm.calls.length),localBefore=await p.evaluate(()=>fixture.spoken.length);
 assert.equal(await p.evaluate(()=>MaoRoleSpeech.read('b').mode),'minimax');
 await field('mode').selectOption('local');await field('voice').selectOption('1');
 await panel.locator('[data-audition-text]').fill('你好，这是免费试听。');await field('rate').fill('1.25');
 await play.tap();
 assert.equal(await p.evaluate(()=>mm.calls.length),paidBefore);
 assert.equal(await p.evaluate(()=>fixture.spoken.length),localBefore+1);
 assert.deepEqual((await inspect()).at(-1),['os:b','en-US',1.25,1,1,'你好，这是免费试听。']);
 assert.equal(await p.evaluate(()=>MaoRoleSpeech.read('b').mode),'minimax','audition does not persist the draft');
 await p.evaluate(()=>fixture.spoken.at(-1).onstart());
 await play.tap();
 assert.equal(await p.evaluate(()=>fixture.spoken.length),localBefore+1,'stop must not restart a draft');
 await field('mode').selectOption('off');await play.tap();
 assert.equal(await p.evaluate(()=>mm.calls.length),paidBefore);
 assert.equal(await p.evaluate(()=>fixture.spoken.length),localBefore+1);
 assert.match(await panel.locator('[data-state]').textContent(),/已关闭播放/);
 await panel.locator('[data-back=localRoleSpeech03]').tap();
 assert.equal(await panel.getAttribute('aria-hidden'),'true');
 await p.waitForFunction(()=>fixture.listeners===0);
 await p.goto(origin+'/chat/v21/r21.html?chat=a&name='+encodeURIComponent('同名角色')+'&type=role');
 await p.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='a');
 const transcript=p.locator('.r11-voice-transcript').first();
 await transcript.locator('..').locator('button[aria-expanded]').first().tap();
 await transcript.getByText('合成段落').waitFor();
 await transcript.locator('.r11-role-playback button').tap();
 assert.equal((await inspect())[0][5],'合成段落');
 await p.evaluate(()=>{
   fixture.spoken[0].onstart();
   // Actual incoming-history refresh, not a synthetic DOM button removal.
   const history=JSON.parse(localStorage.chat_history_a);
   history.push({mid:'incoming-arrived',role:'assistant',type:'text',text:'刷新收到新消息',time:Date.now()});
   localStorage.chat_history_a=JSON.stringify(history);
   MaoV21Chat.refresh();
 });
 await p.getByText('刷新收到新消息',{exact:false}).first().waitFor();
 await p.waitForFunction(()=>fixture.cancel===1);
 await transcript.locator('..').locator('button[aria-expanded]').first().tap();
 await transcript.locator('.r11-role-playback button').tap();
 await p.evaluate(()=>{fixture.spoken[1].onstart();window.dispatchEvent(new CustomEvent('mao:conversation-open'));});
 assert.equal(await p.evaluate(()=>fixture.cancel),2);
 assert.deepEqual(requests.filter(u=>/t2a|completions/.test(u)),[]);
 console.log(engine,'Settings03 + R21 device speech, verified voice/params, 0 provider POST, same-name roles, hidden/late event, stop and listener lifecycle PASS');
} finally {await browser.close();await new Promise(r=>server.close(r));}
