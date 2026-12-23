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
 const lockSupported=await a.evaluate(()=>!!navigator.locks);
 await a.evaluate(()=>{const real=clearAudioStore;clearAudioStore=async function(...args){await new Promise(resolve=>window.clearGate=resolve);return real(...args);};window.pendingClear=clearAllData();});
 await a.waitForFunction(()=>typeof clearGate==='function'&&!!localStorage.getItem(MUSIC_CLEAR_JOURNAL)&&localStorage.getItem(LOCAL_TRACKS_KEY)===null);
 const b=await ctx.newPage();b.on('dialog',d=>d.accept());await b.goto(url);
 if(process.env.BASELINE==='1'){
   await b.waitForFunction(()=>typeof musicClearLocked!=='undefined'&&typeof tracks!=='undefined'&&!musicClearLocked&&tracks.length===1&&localStorage.getItem(MUSIC_CLEAR_JOURNAL)===null);
   assert.equal(await b.evaluate(async id=>(await getAudioBlob(id)).size,id),wav().length);
   await a.evaluate(()=>clearGate());await a.waitForTimeout(500);
   const result=await b.evaluate(async id=>({catalog:!!localStorage.getItem(LOCAL_TRACKS_KEY),bytes:(await getAudioBlob(id))?.size||0}),id);
   assert.deepEqual(result,{catalog:true,bytes:0});console.log(JSON.stringify({engine:apple?'webkit':'chromium',baseline:true,lockSupported,result}));
 }else{
   assert.equal(lockSupported,true,'supported engine must have reliable lock');
   await b.waitForTimeout(250);await b.reload();await b.waitForTimeout(250);
   const waiting=await b.evaluate(async id=>({journal:!!localStorage.getItem(MUSIC_CLEAR_JOURNAL),catalog:localStorage.getItem(LOCAL_TRACKS_KEY),bytes:(await getAudioBlob(id))?.size||0,locked:musicClearLocked}),id);
   assert.deepEqual(waiting,{journal:true,catalog:null,bytes:wav().length,locked:true});
   await a.evaluate(()=>clearGate());await b.waitForFunction(()=>typeof musicClearLocked!=='undefined'&&typeof tracks!=='undefined'&&!musicClearLocked&&tracks.length===0&&localStorage.getItem(MUSIC_CLEAR_JOURNAL)===null);
   // A second run: close A while holding the live lock before commit; B may
   // recover its exact catalog only after that lock is automatically released.
   await b.locator('#musicImport').setInputFiles({name:'closed-tab.wav',mimeType:'audio/wav',buffer:wav()});await b.waitForFunction(()=>tracks.length===1&&playing);
   const second=await b.evaluate(()=>tracks[0].id);await b.evaluate(()=>togglePlay());
   await b.evaluate(()=>{const real=clearAudioStore;clearAudioStore=async function(...args){await new Promise(resolve=>window.closeGate=resolve);return real(...args);};window.pendingClear=clearAllData();});
   await b.waitForFunction(()=>typeof closeGate==='function'&&!!localStorage.getItem(MUSIC_CLEAR_JOURNAL));
   const c=await ctx.newPage();await c.goto(url);await c.waitForTimeout(400);
   assert.equal(await c.evaluate(()=>musicClearLocked),true);
   await b.close();await c.waitForFunction(()=>typeof musicClearLocked!=='undefined'&&typeof tracks!=='undefined'&&!musicClearLocked&&tracks.length===1&&localStorage.getItem(MUSIC_CLEAR_JOURNAL)===null);
   assert.equal(await c.evaluate(async id=>(await getAudioBlob(id)).size,second),wav().length);
   // Missing capability must fail closed without a confirmation or deletion.
   await c.evaluate(()=>Object.defineProperty(navigator,'locks',{configurable:true,value:undefined}));
   await c.evaluate(()=>clearAllData());
   assert.equal(await c.evaluate(async id=>(await getAudioBlob(id)).size,second),wav().length);
   assert.equal(await c.evaluate(()=>localStorage.getItem(MUSIC_CLEAR_JOURNAL)),null);
   await c.evaluate(()=>delete navigator.locks);
   // An old non-cooperating same-origin page removes the journal before the
   // actual IDB transaction starts. Ownership verification aborts, and the
   // still-owned snapshot restores the directory rather than deleting bytes.
   c.on('dialog',d=>d.accept());
   await c.evaluate(()=>{const real=clearAudioStore;clearAudioStore=async function(...args){await new Promise(resolve=>window.tamperGate=resolve);return real(...args);};window.pendingClear=clearAllData();});
   await c.waitForFunction(()=>typeof tamperGate==='function'&&!!localStorage.getItem(MUSIC_CLEAR_JOURNAL));
   await a.evaluate(()=>localStorage.removeItem('music_clear_journal_v1'));
   await c.evaluate(()=>tamperGate());await c.waitForFunction(()=>!musicClearLocked&&!!localStorage.getItem(LOCAL_TRACKS_KEY));
   assert.equal(await c.evaluate(async id=>(await getAudioBlob(id)).size,second),wav().length);
   // Imported/corrupted journal must never point at an unrelated module owner.
   await c.evaluate(()=>{var t=musicClearToken(),r={...musicClearSnapshot(),id:'foreign-ref',account:t.account};r.refs.push({assetId:'as_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',ownerType:'diary-photo',ownerId:'other-module'});localStorage.setItem(MUSIC_CLEAR_JOURNAL,JSON.stringify(r));});
   const unsafe=await c.evaluate(async()=>{try{await recoverMusicClear();return true;}catch(e){return false;}});
   assert.equal(unsafe,false);assert.equal(await c.evaluate(async id=>(await getAudioBlob(id)).size,second),wav().length);
   await c.evaluate(()=>localStorage.removeItem(MUSIC_CLEAR_JOURNAL));
   console.log(JSON.stringify({engine:apple?'webkit':'chromium',baseline:false,lockSupported,secondTabWaited:true,clearCompleted:true,ownerClosedRecovery:true,unsupportedRefused:true,journalTamperAborted:true,foreignRefRejected:true,bytes:wav().length}));
 }
}finally{await ctx.close();await browser?.close();if(profile)rmSync(profile,{recursive:true,force:true});await server.close();}
