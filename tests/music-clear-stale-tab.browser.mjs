import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer({root:'dist'}),profile=apple?mkdtempSync(join(tmpdir(),'music-clear-lock-wpe-')):null,opts={...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block'};
const browser=apple?null:await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
const ctx=apple?await webkit.launchPersistentContext(profile,opts):await browser.newContext(opts);
const wav=()=>{const n=80000,b=Buffer.alloc(44+n*2);b.write('RIFF');b.writeUInt32LE(36+n*2,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);return b;};
const url=server.origin+'/music/music.html';
try{
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MUSIC-CLEAR-LOCK-TEST',role:'user',status:'active'}}});return r.continue();});
 const a=await ctx.newPage();a.on('dialog',d=>d.accept());await a.goto(url);
 await a.locator('#musicImport').setInputFiles({name:'two-tab.wav',mimeType:'audio/wav',buffer:wav()});await a.waitForFunction(()=>tracks.length===1&&playing);
 const id=await a.evaluate(()=>tracks[0].id);await a.evaluate(()=>togglePlay());
 const b=await ctx.newPage();await b.goto(url);await b.waitForFunction(()=>tracks.length===1);
 await b.locator('.mini-player .m-ctrl').tap();await b.waitForFunction(()=>playing&&!audio.paused&&audio.currentSrc.startsWith('blob:'));
 if(process.env.BASELINE!=='1'){
   // A reversible metadata failure must NOT interrupt the already playing B.
   await a.evaluate(()=>{window.oldRemove=Storage.prototype.removeItem;Storage.prototype.removeItem=function(key){if(String(key).includes('music_local_tracks'))throw Error('synthetic metadata refusal');return oldRemove.call(this,key);};});
   await a.evaluate(()=>clearAllData());await a.evaluate(()=>Storage.prototype.removeItem=oldRemove);
   assert.equal(await b.evaluate(id=>playing&&!audio.paused&&tracks[currentIdx]?.id===id,id),true);
 }
 await a.evaluate(()=>clearAllData()).catch(e=>{if(!String(e).includes('Execution context was destroyed'))throw e;});await a.waitForFunction(()=>tracks.length===0&&localStorage.getItem(MUSIC_CLEAR_JOURNAL)===null);
 if(process.env.BASELINE==='1'){
  const stale=await b.evaluate(()=>{const written=saveState();return {playing:playing&&!audio.paused,oldTrack:tracks[currentIdx]?.id,stored:JSON.parse(localStorage.getItem('music_state')||'null')?.id,written};});
  assert.deepEqual(stale,{playing:true,oldTrack:id,stored:id,written:true});console.log(JSON.stringify({engine:apple?'webkit':'chromium',baseline:true,stale}));
 }else{
  await b.waitForFunction(()=>!playing&&tracks.length===0&&!audio.currentSrc);
  assert.equal(await b.evaluate(()=>localStorage.getItem('music_state')),null);
  console.log(JSON.stringify({engine:apple?'webkit':'chromium',baseline:false,oldBlobStopped:true,staleCatalogGone:true,noResurrectedCheckpoint:true,rollbackDidNotInterrupt:true}));
 }
}finally{await ctx.close();await browser?.close();if(profile)rmSync(profile,{recursive:true,force:true});await server.close();}
