import {test} from 'node:test';
import assert from 'node:assert/strict';import {chromium,webkit,devices} from 'playwright';import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const rate=16000,n=rate*35,b=Buffer.alloc(44+n*2);
b.write('RIFF');b.writeUInt32LE(36+n*2,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(2*n,40);
for(let i=0;i<n;i++)b.writeInt16LE(Math.round(650*Math.sin(2*Math.PI*330*i/rate)),44+i*2); // plain lab test tone, no music recording
for(const [name,engine] of [['Chromium',chromium],['WebKit',webkit]])test('retained original native player + authenticated second desktop: '+name,{timeout:100000},async()=>{
 const dir=mkdtempSync(join(tmpdir(),'mao-retained-')),server=await startPwaBuiltServer();let ctx,acct='MAO-FOUNDER000001',denied=false;
 try{ctx=await engine.launchPersistentContext(dir,{...devices[name==='Chromium'?'Pixel 7':'iPhone 13'],headless:true,...(name==='Chromium'?{executablePath:process.env.CHROMIUM_PATH}:{}),serviceWorkers:'block'});
 const allErrors=[];
 await ctx.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();
   const role=acct==='MAO-FOUNDER000001'?'super_admin':'user';
   if(u.pathname==='/api/accounts/security')return r.fulfill({json:{ok:true,devices:[],sessions:[]}});
   if(u.pathname==='/api/accounts/logout'&&r.request().method()==='POST'){denied=true;return r.fulfill({json:{ok:true}});}
   if(u.pathname==='/api/accounts/me')return r.fulfill({status:denied?401:200,json:denied?{ok:false,error:{code:'unauthorized'}}:{ok:true,account:{id:acct,role,status:'active'}}});
   if(r.request().resourceType()==='document' && !u.pathname.startsWith('/account/')){const v=await r.fetch();return r.fulfill({response:v,body:(await v.text()).replace(/<head[^>]*>/i,'$&<meta name="mao-account-id" content="'+acct+'"><meta name="mao-account-role" content="'+role+'"><script src="/shared/js/mao-account-scope.js"><'+'/script>')});}return r.continue();});
 const p=await ctx.newPage();p.setDefaultTimeout(7000);p.on('pageerror',e=>allErrors.push(e.message));await p.goto(server.origin+'/music/music.html');await p.waitForFunction(()=>__MAO_ACCOUNT_SCOPE__.ready&&MaoRetainedMusic);
 const originCount=ctx.pages().length;
 const chooser=p.waitForEvent('filechooser');await p.locator('.music-import-link').tap();await(await chooser).setFiles({name:'单频测试.wav',mimeType:'audio/wav',buffer:b});await p.waitForFunction(()=>tracks.length===1);
 await p.waitForFunction(()=>audio.currentTime>0.3&&!audio.paused,null,{timeout:9000});
 if(await p.locator('#npOverlay.show').count())await p.locator('#npOverlay button[onclick="hideNP()"]').tap();
 const btn=p.locator('.music-retain-link'), active=()=>p.evaluate(()=>localStorage.getItem('music_retained_owner_v1'));
 await p.evaluate(()=>{window.oldOpen=window.open;window.open=()=>null;});await btn.tap();assert.equal(await active(),null);assert.equal(ctx.pages().length,originCount);assert.equal(await p.evaluate(()=>audio.paused),false);await p.evaluate(()=>window.open=window.oldOpen);
 const st=await p.evaluate(()=>{window.probeAudio=audio;window.probeEvents=[];for(const e of ['pause','loadstart','emptied','ended','waiting','stalled'])audio.addEventListener(e,()=>probeEvents.push(e));return {t:audio.currentTime,src:audio.currentSrc,wall:performance.now()};});
 const pop=ctx.waitForEvent('page',{timeout:7000});await btn.tap();const desk=await pop;desk.setDefaultTimeout(7000);await desk.waitForLoadState('domcontentloaded');await desk.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready);assert.equal(await desk.evaluate(()=>window.opener),null);await desk.waitForTimeout(350);assert.ok(await active());
 const get=()=>p.evaluate(()=>({t:audio.currentTime,src:audio.currentSrc,same:audio===probeAudio,paused:audio.paused,events:probeEvents.slice(),wall:performance.now(),hidden:document.hidden}));
 await desk.goto(server.origin+'/settings/settings.html');await desk.waitForTimeout(1150);const m=await get();await desk.goto(server.origin+'/chat/v21/r21.html');await desk.waitForTimeout(1100);const en=await get();
 assert.ok(m.t>st.t+0.7 && en.t>m.t+0.6);assert.equal(en.src,st.src);assert.equal(en.same,true);assert.equal(en.paused,false);assert.deepEqual(en.events,[]);
 console.log(name,'CONTINUOUS',JSON.stringify({start:st.t,settings:m.t,chat:en.t,elapsed:(en.wall-st.wall)/1000,sameElement:en.same,events:en.events,sourceHidden:en.hidden}));
 await btn.tap();assert.equal(ctx.pages().length,originCount+1);
 await desk.goto(server.origin+'/music/music.html');await desk.waitForFunction(()=>window.MaoRetainedMusic);const other=desk.locator('.music-retain-link');await desk.waitForFunction(()=>document.querySelector('.music-retain-link').textContent==='停止后台播放');
 const blocked=await desk.evaluate(async()=>{const before=localStorage.getItem('music_state');await playTrack(tracks[0].id,'library');togglePlay();const wrote=saveState();return {blocked:MaoRetainedMusic.forbid(false),paused:audio.paused,wrote,unchanged:before===localStorage.getItem('music_state')};});assert.deepEqual(blocked,{blocked:true,paused:true,wrote:false,unchanged:true});
 await other.tap();await p.waitForFunction(()=>audio.paused&&!localStorage.getItem('music_retained_owner_v1'));await desk.waitForFunction(()=>!MaoRetainedMusic.forbid(false));assert.equal(await active(),null);
 await p.locator('#miniPlayIcon').tap();await p.waitForFunction(()=>!audio.paused);await p.waitForTimeout(150);await btn.tap();assert.equal(ctx.pages().length,originCount+1);assert.ok(await active());await desk.close();await p.waitForTimeout(200);assert.equal(await p.evaluate(()=>audio.paused),false);
 await p.waitForTimeout(200);console.log(name,'PRE_REOPEN',await p.evaluate(async()=>({label:document.querySelector('.music-retain-link').textContent,paused:audio.paused,owner:!!localStorage.getItem('music_retained_owner_v1'),locks:(await navigator.locks.query()).held.length})));const pop2=ctx.waitForEvent('page',{timeout:7000});await btn.tap();const next=await pop2;await next.waitForLoadState('domcontentloaded');await next.waitForTimeout(500);assert.equal(ctx.pages().length,originCount+1);
 // Account switch uses the production account probe / revocation path, not a fake pause or media API.
 acct='MAO-OTHERUSER00001';await p.waitForTimeout(1100);await p.evaluate(()=>window.dispatchEvent(new Event('focus')));await p.waitForURL('**/account/**',{timeout:10000});
 await next.goto(server.origin+'/music/music.html');await next.waitForFunction(()=>window.MaoRetainedMusic);assert.deepEqual(await next.evaluate(()=>({playing:!audio.paused,owner:localStorage.getItem('music_retained_owner_v1'),count:tracks.length})),{playing:false,owner:null,count:0});
 // Fresh session from previous account after host closure must reclaim any stale marker; no autoplay.
 acct='MAO-FOUNDER000001';await next.reload();await next.waitForFunction(()=>window.MaoRetainedMusic&&!localStorage.getItem('music_retained_owner_v1'));assert.equal(await next.evaluate(()=>audio.paused),true);
 // Trigger the actual account-management logout UI (no artificial focus on the playing document).
 await next.locator('#miniPlayIcon').tap();await next.waitForFunction(()=>!audio.paused && audio.currentTime>0.2);await next.waitForTimeout(130);
 const thirdPop=ctx.waitForEvent('page',{timeout:7000});await next.locator('.music-retain-link').tap();const logoutTab=await thirdPop;await logoutTab.waitForLoadState('domcontentloaded');await logoutTab.waitForTimeout(350);
 // The page is destroyed immediately after revocation. An independently open observer
 // receives a receipt for the native pause call; do not depend on a doomed JS handle or pending navigation.
 await p.evaluate(()=>{window.labSignals=[];window.labObserver=new BroadcastChannel('lab-music-native-stop');labObserver.onmessage=e=>labSignals.push(e.data);});
 await next.evaluate(()=>{const tx=new BroadcastChannel('lab-music-native-stop'),realPause=audio.pause;audio.pause=function(){const result=realPause.apply(this,arguments);tx.postMessage(this.paused);return result;};});
 // The signed-out landing page restores its session asynchronously. Keep the fixture
 // denied until that probe actually returns 401; otherwise it can redirect mid-goto.
 const signedOutRestore=next.waitForResponse(r=>r.url()===server.origin+'/api/accounts/me'&&r.status()===401&&r.request().frame().url().includes('/account/index.html'));
 await logoutTab.goto(server.origin+'/account/manage.html');await logoutTab.locator('#logoutButton').tap();await logoutTab.waitForURL('**/account/index.html');
 await next.waitForURL('**/account/index.html',{timeout:5000});await p.waitForFunction(()=>window.labSignals?.includes(true),null,{timeout:4000});
 await (await signedOutRestore).finished();
 assert.equal(denied,true);denied=false;
 // Closing the original host with another MAO page open releases the browser lease.
 await next.goto(server.origin+'/music/music.html');await next.waitForFunction(()=>window.MaoRetainedMusic&&!localStorage.getItem('music_retained_owner_v1'));await next.locator('#miniPlayIcon').tap();await next.waitForFunction(()=>!audio.paused&&audio.currentTime>0.2);await next.waitForTimeout(130);
 const fourthPop=ctx.waitForEvent('page',{timeout:7000});await next.locator('.music-retain-link').tap();const surviving=await fourthPop;await surviving.waitForLoadState('domcontentloaded');await surviving.waitForTimeout(300);await next.close();
 await surviving.goto(server.origin+'/music/music.html');await surviving.waitForFunction(()=>window.MaoRetainedMusic&&!localStorage.getItem('music_retained_owner_v1')&&!MaoRetainedMusic.forbid(false));assert.equal(await surviving.evaluate(()=>audio.paused),true);
 console.log(name,'PROTECTED',{realLogout:true,closeOriginal:true});
 console.log(name,'OWNERSHIP',{blockedPopup:true,duplicateDesktop:false,secondAudio:false,remoteStop:true,reopen:true,scopeSwitch:true});
 assert.deepEqual(allErrors,[]);
 }finally{await ctx?.close();await server.close();rmSync(dir,{recursive:true,force:true});}
});
