import assert from 'node:assert/strict';
import { chromium,webkit,devices } from 'playwright';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',baseline=process.env.BASELINE==='1';
const server=await startPwaBuiltServer({root:process.env.BUILT_ROOT||'dist'});
const profile=apple?await mkdtemp(join(tmpdir(),'mao-duration-')):null;
const browser=apple?null:await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--autoplay-policy=no-user-gesture-required']});
let context;
function wav(){
  const rate=8000,frames=rate*3,b=Buffer.alloc(44+frames*2);
  b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVE',8);b.write('fmt ',12);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(frames*2,40);
  for(let i=0;i<frames;i++)b.writeInt16LE(Math.round(Math.sin(i*2*Math.PI*220/rate)*1000),44+i*2);return b;
}
try{
  const opts={...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'};
  context=apple?await webkit.launchPersistentContext(profile,opts):await browser.newContext(opts);
  await context.addInitScript(()=>{
    const NativeAudio=window.Audio;
    const stats=window.__durationTest={started:0,hiddenStarts:0,active:0,max:0,finished:0};
    window.Audio=function(...args){
      const obj=new NativeAudio(...args);stats.started++;stats.active++;stats.max=Math.max(stats.max,stats.active);
      if(document.hidden)stats.hiddenStarts++;
      if(stats.hideAfterNext){stats.hideAfterNext=false;queueMicrotask(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))})}
      const remove=obj.removeAttribute.bind(obj);let active=true;
      obj.removeAttribute=function(key){if(key==='src'&&active){active=false;stats.active--;stats.finished++}return remove(key)};
      return obj;
    };
    window.Audio.prototype=NativeAudio.prototype;
  });
  const page=context.pages()[0]||await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>{const u=new URL(r.request().url());return u.hostname==='127.0.0.1'||u.protocol==='blob:'||u.protocol==='data:'?r.continue():r.abort()});
  await page.goto(server.origin+'/music/music.html');
  await page.locator('#musicImport').waitFor({state:'attached'});
  await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))});
  const files=Array.from({length:12},(_,i)=>({name:'queue-'+i+'.wav',mimeType:'audio/wav',buffer:wav()}));
  await page.locator('#musicImport').setInputFiles(files);
  await page.waitForFunction(()=>JSON.parse(localStorage.music_local_tracks||'[]').length===12);
  await page.waitForFunction(()=>document.querySelectorAll('#album-songs .song-row').length===12);
  const snap=()=>page.evaluate(()=>({...__durationTest,filled:JSON.parse(localStorage.music_local_tracks||'[]').filter(t=>t.durSec>0).length,mainSrc:!!window.audio.src}));
  await page.waitForFunction(()=>window.audio.src);
  if(baseline){
    await page.waitForFunction(()=>__durationTest.started>=12);
    console.log(JSON.stringify({baseline:true,apple,hidden:await snap()}));
  }else{
    const hidden=await snap();assert.equal(hidden.started,0,JSON.stringify(hidden));assert.equal(hidden.filled,0);
    // The main player's real Blob is still attached when hidden; normal pause
    // and resume behaviour is unrelated to metadata-only probes.
    assert.equal(hidden.mainSrc,true);
    await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))});
    await page.waitForFunction(()=>JSON.parse(localStorage.music_local_tracks||'[]').every(t=>t.durSec===3),null,{timeout:60000});
    await page.waitForFunction(()=>__durationTest.active===0);
    const visible=await snap();assert.equal(visible.max,1);assert.equal(visible.hiddenStarts,0);assert.equal(visible.filled,12);
    assert.equal(await page.locator('#album-songs .s-artist').filter({hasText:'00:03'}).count(),12);
    // The original metadata extraction can be interrupted during a true
    // local Blob probe. Simulate a tab going hidden just after Audio creation.
    const before=await page.evaluate(()=>{
      const idSet=new Set(JSON.parse(localStorage.music_local_tracks).map(t=>t.id));
      for(const t of tracks)if(idSet.has(t.id)){t.dur='--:--';t.durSec=0}
      const rows=JSON.parse(localStorage.music_local_tracks).map(t=>({...t,dur:'--:--',durSec:0}));
      localStorage.music_local_tracks=JSON.stringify(rows);
      __durationTest.hideAfterNext=true;
      const start=__durationTest.started,src=window.audio.src;
      musicRecoverExistingDurations();
      return {start,src};
    });
    await page.waitForFunction(()=>document.hidden&&__durationTest.active===0);
    const paused=await snap();assert.equal(paused.started,before.start+1);assert.equal(paused.filled,0);
    assert.equal(await page.evaluate(()=>window.audio.src),before.src);
    await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))});
    await page.waitForFunction(()=>JSON.parse(localStorage.music_local_tracks).every(t=>t.durSec===3),null,{timeout:60000});
    await page.waitForFunction(()=>__durationTest.active===0);
    const resumed=await snap();assert.equal(resumed.max,1);assert.equal(resumed.hiddenStarts,0);assert.equal(resumed.filled,12);
    console.log(JSON.stringify({paused,resumed}));
    await page.reload({waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>document.querySelectorAll('#album-songs .s-artist').length===12);
    assert.equal(await page.locator('#album-songs .s-artist').filter({hasText:'00:03'}).count(),12);
    assert.equal((await snap()).started,0,'persisted duration needs no new audio probe on reload');
    console.log(JSON.stringify({baseline:false,apple,hidden,visible}));
    assert.deepEqual(errors,[]);
  }
}finally{await context?.close();await browser?.close();await server.close();if(profile)await rm(profile,{recursive:true,force:true})}
