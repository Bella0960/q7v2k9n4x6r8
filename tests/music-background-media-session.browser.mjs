/** Chromium: real local upload and HTMLAudioElement. WPE: real page entry and
 * synthetic media/Blob boundary because the headless runner cannot decode/store audio.
 * Both: OS action events via a synthetic MediaSession bridge; no protected music. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {chromium,webkit} from 'playwright';
const root=fileURLToPath(new URL('../',import.meta.url));
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png','.jpg':'image/jpeg'};
const server=createServer(async(req,res)=>{try{const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);const file=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));if(!file.startsWith(root)){res.writeHead(403).end();return;}const data=await readFile(file);res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'}).end(data);}catch{res.writeHead(404).end();}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
function wav(){const rate=16000,len=rate*8,b=Buffer.alloc(44+len*2);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(len*2,40);for(let i=0;i<len;i++)b.writeInt16LE(Math.round(Math.sin(2*Math.PI*440*i/rate)*1200),44+i*2);return b;}
let count=0;
try{
 const engines=process.env.MAO_ENGINE==='webkit'?[['webkit',webkit]]:process.env.MAO_ENGINE==='chromium'?[['chromium',chromium]]:[['chromium',chromium],['webkit',webkit]];
 for(const [name,engine] of engines){
  const browser=await engine.launch({headless:true,...(name==='chromium'?{args:['--no-sandbox'],executablePath:process.env.CHROMIUM_PATH||undefined}: {})});
  try{
   const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
   await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
   await context.addInitScript(({simulate})=>{
     const actions={};const session={metadata:null,playbackState:'none',setActionHandler(name,handler){actions[name]=handler;},setPositionState(s){this.position=s;}};
     Object.defineProperty(navigator,'mediaSession',{configurable:true,value:session});
     if(typeof window.MediaMetadata!=='function')window.MediaMetadata=function(v){Object.assign(this,v);};
     window.__maoTestMediaActions=actions;
     if(simulate){
       const proto=HTMLMediaElement.prototype;
       Object.defineProperty(proto,'paused',{configurable:true,get(){return !this.__fixtureActive;}});
       Object.defineProperty(proto,'ended',{configurable:true,get(){return false;}});
       Object.defineProperty(proto,'duration',{configurable:true,get(){return 8;}});
       Object.defineProperty(proto,'currentTime',{configurable:true,get(){return this.__fixtureTime||0;},set(n){this.__fixtureTime=Number(n)||0;this.dispatchEvent(new Event('seeked'));}});
       proto.play=function(){this.__fixtureActive=true;this.dispatchEvent(new Event('play'));if(!this.__fixtureClock)this.__fixtureClock=setInterval(()=>{if(this.__fixtureActive){this.__fixtureTime=(this.__fixtureTime||0)+.1;this.dispatchEvent(new Event('timeupdate'));}},100);return Promise.resolve();};
       proto.pause=function(){this.__fixtureActive=false;this.dispatchEvent(new Event('pause'));};
     }
   },{simulate:name==='webkit'});
   const page=await context.newPage();
   page.on('pageerror',err=>console.error('page error:',err.message));
   page.on('dialog',d=>{console.error('dialog:',d.message());d.dismiss();});
   await page.goto(origin+'/music/music.html');
   if(name==='webkit'){
     // This WPE environment aborts even a synthetic Blob IndexedDB transaction.
     // Provide a synthetic Blob at the repository boundary; playback is still the actual
     // local-track path and HTMLAudioElement. Verify the real picker/DB in Chromium.
     await page.evaluate(async(bytes)=>{const id='local_background_fixture';const blob=new Blob([Uint8Array.from(bytes)],{type:'audio/wav'});const track={id,name:'Local-Background-Test',artist:'Fixture',dur:'0:08',durSec:8,source:'local',lyrics:[]};getAudioBlob=async wanted=>wanted===id?blob:null;saveLocalTracksMeta([track]);mergeLocalTracks();applySearchFilter();},Array.from(wav()));
   } else {
     await page.locator('#musicImport').setInputFiles({name:'Local-Background-Test.wav',mimeType:'audio/wav',buffer:wav()});
     await page.waitForFunction(()=>tracks.some(t=>t.name.includes('Local-Background-Test')),null,{timeout:8000});
   }
   await page.evaluate(()=>hideNP());
   await page.evaluate(()=>switchTab('search'));
   const search=page.locator('#searchInput');
   await search.fill('Local-Background-Test');
   const before=await page.locator('.phone').boundingBox();
   await search.press('Enter');
   assert.equal(await search.evaluate(el=>document.activeElement===el),false,'Enter dismisses keyboard focus');
   const after=await page.locator('.phone').boundingBox();
   assert.ok(Math.abs(before.y-after.y)<=1&&Math.abs(before.height-after.height)<=1,'search Enter preserves shell geometry');
   assert.equal(await page.locator('#search-results .track-item').count(),1);
   await page.evaluate(()=>{if(playing)stopPlayback();hideNP();});
   await page.locator('#search-results .track-item .t-info').first().click();
   await page.waitForFunction(()=>!audio.paused&&audio.currentTime>0.1,{},{timeout:10000});
   const one=await page.evaluate(()=>({t:audio.currentTime,title:navigator.mediaSession.metadata?.title,state:navigator.mediaSession.playbackState,src:audio.src}));
   assert.match(one.src,/^blob:/);assert.match(one.title,/Local-Background-Test/);assert.equal(one.state,'playing');
   // Hidden-document lifecycle simulated independently of real physical lock/background behavior.
   await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});
   await page.waitForFunction(t=>!audio.paused&&audio.currentTime>t+0.25,one.t,{timeout:5000});
   await page.evaluate(()=>__maoTestMediaActions.pause({}));
   await page.waitForFunction(()=>audio.paused&&navigator.mediaSession.playbackState==='paused');
   await page.evaluate(()=>__maoTestMediaActions.seekto({seekTime:2}));
   await page.waitForFunction(()=>Math.abs(audio.currentTime-2)<0.15);
   await page.evaluate(()=>__maoTestMediaActions.play({}));
   await page.waitForFunction(()=>!audio.paused&&audio.currentTime>2.1);
   // Native audio focus interruption stays truthful even when no in-page handler invoked.
   await page.evaluate(()=>audio.pause());
   await page.waitForFunction(()=>audio.paused&&!playing&&navigator.mediaSession.playbackState==='paused');
   await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});
   await page.evaluate(()=>__maoTestMediaActions.play({}));
   await page.waitForFunction(()=>!audio.paused);
   await page.goto(origin+'/worldbook/characters/characters.html');
   const state=await page.evaluate(()=>JSON.parse(localStorage.getItem('music_playback_state_v1')));
   assert.equal(state.playing,false,'cross-document release must not claim audio kept playing');
   assert.ok(state.currentTime>=2,'checkpoint saved on departure');
   count+=1;console.log(`${name}: ${name==='webkit'?'simulated audio/Blob boundary':'real local upload and native audio'}, hidden document, media commands, focus pause, search Enter and truthful navigation OK`);
   await context.close();
  }finally{await browser.close();}
 }
 console.log(`PASS ${count}/${engines.length} browser workflows (physical OS background not asserted)`);
}finally{await new Promise(resolve=>server.close(resolve));}
