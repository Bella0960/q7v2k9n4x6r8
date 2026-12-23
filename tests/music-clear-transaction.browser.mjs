import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer({root:'dist'}),profile=apple?mkdtempSync(join(tmpdir(),'music-clear-wpe-')):null,opts={...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block'};
const browser=apple?null:await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
const ctx=apple?await webkit.launchPersistentContext(profile,opts):await browser.newContext(opts);
const wav=()=>{const n=80000,b=Buffer.alloc(44+n*2);b.write('RIFF');b.writeUInt32LE(36+n*2,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);return b;};
try {
 await ctx.route('**/*',r=>{let u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MUSIC-CLEAR-TEST',role:'user',status:'active'}}});return r.continue();});
 const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(server.origin+'/music/music.html');
 await page.locator('#musicImport').setInputFiles({name:'CLEAR-REAL.wav',mimeType:'audio/wav',buffer:wav()});
 await page.waitForFunction(()=>tracks.length===1&&playing);
 const id=await page.evaluate(()=>tracks[0].id);
 // True cover/background files, plus an independent shared asset and wallpaper data.
 const seeded=await page.evaluate(async id=>{
  function image(color){let c=document.createElement('canvas');c.width=c.height=32;let g=c.getContext('2d');g.fillStyle=color;g.fillRect(0,0,32,32);return new Promise(r=>c.toBlob(r,'image/png'));}
  const cover=await musicMedia.putBlob(await image('red'),{type:'image',mimeType:'image/png',ownerType:'music-cover',ownerId:id});
  const bg=await musicMedia.putBlob(await image('blue'),{type:'image',mimeType:'image/png',ownerType:'music-background',ownerId:'music-page'});
  if(!cover.ok||!bg.ok)throw Error('media seed failed');
  await musicMedia.addRef(cover.value.assetId,'diary-photo','other-module');
  localStorage.setItem(MUSIC_COVERS_KEY,JSON.stringify({[id]:cover.value.assetId}));localStorage.setItem(MUSIC_BACKGROUND_KEY,bg.value.assetId);
  localStorage.setItem(MUSIC_LYRICS_KEY,JSON.stringify({[id]:{lines:['保留歌词'],times:[1]}}));localStorage.setItem('music_lyrics_auto','0');localStorage.setItem('music_lyrics_visible','1');
  localStorage.setItem('music_fav_list',JSON.stringify([id]));localStorage.setItem(MUSIC_PLAYLISTS_KEY,JSON.stringify({test:[id]}));localStorage.setItem('diary_clear_sentinel','KEEP');
  const db=await openMediaDB();await new Promise((resolve,reject)=>{const tx=db.transaction('wallpapers','readwrite');tx.objectStore('wallpapers').put('KEEP-WALLPAPER','other-module');tx.oncomplete=resolve;tx.onerror=reject;});
  return {cover:cover.value.assetId,bg:bg.value.assetId,values:musicClearSnapshot().values};
 },id);
 // Cancel: no bytes or reference changed.
 page.once('dialog',d=>d.dismiss());await page.evaluate(()=>clearAllData());assert.equal(await page.evaluate(async id=>(await getAudioBlob(id)).size,id),wav().length);
 // Metadata remove failure must not erase audio or any original artwork.
 await page.evaluate(()=>{window.oldStorageRemove=Storage.prototype.removeItem;Storage.prototype.removeItem=function(key){if(String(key).includes('music_local_tracks'))throw Error('injected remove failure');return oldStorageRemove.call(this,key);};});
 page.once('dialog',d=>d.accept());await page.evaluate(()=>clearAllData());
 const observed=await page.evaluate(async ({id,seeded})=>({catalog:!!localStorage.getItem('music_local_tracks'),bytes:(await getAudioBlob(id))?.size||0,values:musicClearSnapshot().values,cover:(await musicMedia.getBlob(seeded.cover)).ok,bg:(await musicMedia.getBlob(seeded.bg)).ok,journal:localStorage.getItem(MUSIC_CLEAR_JOURNAL)}),{id,seeded});
 assert.equal(observed.catalog,true);assert.equal(observed.bytes,wav().length);assert.equal(observed.cover,true);assert.equal(observed.bg,true);assert.equal(observed.journal,null);
 // Playback may advance during the test; all persistent fields except live checkpoint are exact.
 for(const key of Object.keys(seeded.values))if(key!=='music_state')assert.equal(observed.values[key],seeded.values[key],key);
 await page.evaluate(()=>Storage.prototype.removeItem=oldStorageRemove);
 // Crash before committing the IDB transaction: reload automatically restores exact strings and bytes.
 const beforeCrash=await page.evaluate(()=>{const saved=musicClearSnapshot();const token=musicClearToken();const r={...saved,id:'synthetic-crash-before',account:token.account};musicClearJournalWrite(r);localStorage.removeItem(LOCAL_TRACKS_KEY);localStorage.removeItem(MUSIC_COVERS_KEY);return saved.values;});
 await page.reload();await page.waitForFunction(()=>!musicClearLocked&&tracks.length===1&&localStorage.getItem(MUSIC_CLEAR_JOURNAL)===null);
 const afterCrash=await page.evaluate(()=>musicClearSnapshot().values);for(const key of Object.keys(beforeCrash))if(key!=='music_state')assert.equal(afterCrash[key],beforeCrash[key],key);
 assert.equal(await page.evaluate(async id=>(await getAudioBlob(id)).size,id),wav().length);
 // Inject an IDB abort (atomic clear must never commit); metadata is restored.
 await page.evaluate(()=>{window.originalStoreClear=IDBObjectStore.prototype.clear;IDBObjectStore.prototype.clear=function(){const result=originalStoreClear.call(this);if(this.name==='audio')this.transaction.abort();return result;};});
 page.once('dialog',d=>d.accept());await page.evaluate(()=>clearAllData());
 assert.equal(await page.evaluate(async id=>(await getAudioBlob(id)).size,id),wav().length);
 assert.ok(await page.evaluate(()=>localStorage.getItem(LOCAL_TRACKS_KEY)));
 await page.evaluate(()=>IDBObjectStore.prototype.clear=originalStoreClear);
 // Simulate an account identity turnover at the actual transaction boundary.
 // The old journal remains in its own scope, audio transaction aborts, and
 // reopening the original account restores its records before accepting more work.
 await page.evaluate(()=>{window.clearOriginal=clearAudioStore;window.clearOldOwner=window.__MAO_ACCOUNT_SCOPE__;clearAudioStore=function(clearId,token){window.__MAO_ACCOUNT_SCOPE__={ready:true,accountId:'SYNTHETIC-OTHER-ACCOUNT'};return clearOriginal(clearId,token);};});
 page.once('dialog',d=>d.accept());await page.evaluate(()=>clearAllData());
 await page.evaluate(()=>window.__MAO_ACCOUNT_SCOPE__=clearOldOwner);
 assert.equal(await page.evaluate(async id=>(await getAudioBlob(id)).size,id),wav().length);
 await page.reload();await page.waitForFunction(()=>!musicClearLocked&&tracks.length===1&&localStorage.getItem(MUSIC_CLEAR_JOURNAL)===null);
 assert.equal(await page.evaluate(async id=>(await getAudioBlob(id)).size,id),wav().length);
 // Successful confirmation clears current music storage, leaves shared diary asset and wallpaper.
 page.once('dialog',d=>d.accept());await page.evaluate(()=>clearAllData()).catch(e=>{if(!String(e).includes('Execution context was destroyed'))throw e;});
 await page.waitForFunction(()=>typeof tracks!=='undefined'&&tracks.length===0&&localStorage.getItem(MUSIC_CLEAR_JOURNAL)===null);
 const cleared=await page.evaluate(async({id,seeded})=>{
  const db=await openMediaDB();const wallpaper=await new Promise((r,j)=>{let q=db.transaction('wallpapers').objectStore('wallpapers').get('other-module');q.onsuccess=()=>r(q.result);q.onerror=j;});
  const records=await new Promise((r,j)=>{const q=db.transaction('audio').objectStore('audio').getAllKeys();q.onsuccess=()=>r(q.result);q.onerror=j;});
  const refs=await musicMedia.listByOwner('music-cover',id);
  return {keys:musicClearKeys().filter(key=>localStorage.getItem(key)!==null),records,diary:localStorage.getItem('diary_clear_sentinel'),wallpaper,shared:(await musicMedia.getBlob(seeded.cover)).ok,bg:(await musicMedia.getBlob(seeded.bg)).ok,remainingMusicRefs:refs.value.length};
 },{id,seeded});
 assert.deepEqual(cleared,{keys:[],records:[],diary:'KEEP',wallpaper:'KEEP-WALLPAPER',shared:true,bg:false,remainingMusicRefs:0});
 // Committed crash recovery: receipt survives reload and finalizes only music refs.
 await page.locator('#musicImport').setInputFiles({name:'COMMITTED.wav',mimeType:'audio/wav',buffer:wav()});await page.waitForFunction(()=>tracks.length===1&&playing);
 await page.evaluate(async()=>{const token=musicClearToken(),snap=musicClearSnapshot(),r={...snap,id:'synthetic-crash-after',account:token.account};musicClearJournalWrite(r);musicClearLocked=true;musicClearKeys().forEach(k=>localStorage.removeItem(k));await clearAudioStore(r.id,token);});
 await page.reload();await page.waitForFunction(()=>!musicClearLocked&&tracks.length===0&&localStorage.getItem(MUSIC_CLEAR_JOURNAL)===null);
 assert.equal(await page.evaluate(()=>localStorage.getItem('diary_clear_sentinel')),'KEEP');
 console.log(JSON.stringify({engine:apple?'webkit':'chromium',realWavBytes:observed.bytes,metadataFailurePreserved:true,atomicAbortPreserved:true,cancelPreserved:true,beforeCommitRecovery:true,afterCommitRecovery:true,accountChangeRecovered:true,success:cleared}));
 assert.deepEqual(errors,[]);
}finally{await ctx.close();await browser?.close();if(profile)rmSync(profile,{recursive:true,force:true});await server.close();}
