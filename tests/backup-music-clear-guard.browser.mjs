import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer({root:'dist'}),profile=apple?mkdtempSync(join(tmpdir(),'backup-clear-wpe-')):null,opts={...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',acceptDownloads:true};
const browser=apple?null:await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
const ctx=apple?await webkit.launchPersistentContext(profile,opts):await browser.newContext(opts);
const wav=()=>{const n=80000,b=Buffer.alloc(44+n*2);b.write('RIFF');b.writeUInt32LE(36+n*2,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);return b;};
try{
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'BACKUP-CLEAR-TEST',role:'user',status:'active'}}});return r.continue();});
 const page=await ctx.newPage();page.on('dialog',d=>d.accept());await page.goto(server.origin+'/music/music.html');
 await page.locator('#musicImport').setInputFiles({name:'backup-wav.wav',mimeType:'audio/wav',buffer:wav()});await page.waitForFunction(()=>tracks.length===1&&playing);
 const id=await page.evaluate(()=>tracks[0].id);await page.evaluate(()=>togglePlay());
 const record=await page.evaluate(()=>{const s=musicClearSnapshot(),t=musicClearToken();return {...s,id:'backup-crash-proof',account:t.account};});
 await page.goto(server.origin+'/settings/settings.html');await page.waitForFunction(()=>!!window.MAOMAOBackupEngine);
 await page.evaluate(()=>{window.backupBlobs=[];const url=URL.createObjectURL.bind(URL);URL.createObjectURL=function(blob){if(blob.type==='application/json')backupBlobs.push(blob);return url(blob);};});
 const exportScope=async()=>page.evaluate(async()=>{let before=backupBlobs.length;await MAOMAOBackupEngine.exportScope('music');if(backupBlobs.length===before)return null;return JSON.parse(await backupBlobs.at(-1).text());});
 await page.evaluate(()=>{localStorage.setItem('phone_data_v2',JSON.stringify({theme:'synthetic-backup'}));localStorage.setItem('diary_guard_proof','KEEP-DIARY');});
 const healthy=await exportScope();assert.ok(healthy&&healthy.data.music_local_tracks);assert.equal(healthy.__backup.complete,true);
 const full=await page.evaluate(async()=>{let before=backupBlobs.length;await MAOMAOBackupEngine.exportAll();return backupBlobs.length>before?JSON.parse(await backupBlobs.at(-1).text()):null;});
 assert.ok(full&&full.data.music_local_tracks&&full.data.diary_guard_proof==='KEEP-DIARY');assert.equal(full.__backup.complete,true);
 if(process.env.BASELINE!=='1'){
   // Open a second real music page and pause its actual clear before journal
   // creation. The Settings engine must contend for the identical Web Lock.
   const other=await ctx.newPage();other.on('dialog',d=>d.accept());await other.goto(server.origin+'/music/music.html');
   await other.waitForFunction(()=>tracks.length===1);
   await other.evaluate(()=>{musicAssetCommitTail=new Promise(resolve=>window.backupClearHold=resolve);window.pendingClear=clearAllData();});
   await other.waitForFunction(async()=>{const q=await navigator.locks.query();return q.held.some(lock=>lock.name===musicClearLockName(musicClearToken()));});
   assert.equal(await page.evaluate(()=>localStorage.getItem('music_clear_journal_v1')),null);
   assert.equal(await exportScope(),null,'backup must refuse while clear owns lock even before journal');
   await other.close();await page.waitForFunction(async()=>{const q=await navigator.locks.query();return !q.held.some(lock=>lock.name.startsWith('maomao:music-clear-v1:'));});await page.waitForTimeout(300);assert.equal(await page.evaluate(()=>localStorage.getItem('music_clear_journal_v1')),null);var resumedExport=await exportScope(); // The WebKit process can release a closed tab's native lock several frames late. Retry only in this test; production refuses while busy.
   const releaseDeadline=Date.now()+6000;while(!resumedExport&&Date.now()<releaseDeadline){await page.waitForTimeout(300);resumedExport=await exportScope();}assert.ok(resumedExport,'closing lock-owning tab releases backup within six seconds');assert.equal(resumedExport.__backup.complete,true);assert.ok(resumedExport.data.music_local_tracks,'closed pre-commit tab must preserve catalog');
   await page.evaluate(()=>Object.defineProperty(navigator,'locks',{configurable:true,value:undefined}));
   const ordinary=await exportScope();assert.ok(ordinary?.__backup.complete,'no-Web-Locks ordinary healthy backup');
   await page.evaluate(()=>delete navigator.locks);
 }
 await page.evaluate(record=>{localStorage.setItem('music_clear_journal_v1',JSON.stringify(record));localStorage.removeItem('music_local_tracks');},record);
 const pre=await exportScope();
 if(process.env.BASELINE==='1'){
   assert.ok(pre?.data.music_clear_journal_v1);assert.ok(pre.indexedDB['maomao-media-store'].audio.some(t=>t.id===id));assert.equal(pre.data.music_local_tracks,undefined);
 }else {assert.equal(pre,null);await page.evaluate(()=>Object.defineProperty(navigator,'locks',{configurable:true,value:undefined}));assert.equal(await exportScope(),null);await page.evaluate(()=>delete navigator.locks);}
 await page.evaluate(async record=>{const db=await new Promise((r,j)=>{const q=indexedDB.open('maomao-media-store',2);q.onsuccess=()=>r(q.result);q.onerror=j;});await new Promise((r,j)=>{const tx=db.transaction('audio','readwrite');const store=tx.objectStore('audio');store.clear();store.put({id:'__mao_music_clear_receipt_v1__',clearId:record.id});tx.oncomplete=r;tx.onerror=j;});db.close();},record);
 const post=await exportScope();
 if(process.env.BASELINE==='1'){
  assert.ok(post?.data.music_clear_journal_v1);assert.equal(post.indexedDB['maomao-media-store'],undefined,'receipt row causes media store exclusion');
  console.log(JSON.stringify({engine:apple?'webkit':'chromium',baseline:true,pre:{complete:pre.__backup.complete,journal:true,originalAudio:true,missingCatalog:true},post:{complete:post.__backup.complete,journal:true,receiptCausesStoreExclusion:true}}));
  // Restore the synthetic pre-commit audio state, then actually exercise the
  // import entry while the journal is still present (post-commit receipt by
  // itself already makes old backup media validation refuse a safety point).
  await page.evaluate(healthy=>new Promise((resolve,reject)=>{const q=indexedDB.open('maomao-media-store',2);q.onsuccess=()=>{const db=q.result,tx=db.transaction('audio','readwrite'),store=tx.objectStore('audio');store.clear();for(const r of healthy.indexedDB['maomao-media-store'].audio){let row={...r,blob:new Blob([Uint8Array.from(atob(r.blob),c=>c.charCodeAt(0))],{type:r.__blobMime_blob||'audio/wav'})};delete row.__blobMime_blob;store.put(row);}tx.oncomplete=()=>{db.close();resolve();};tx.onerror=reject;};q.onerror=reject;}),healthy);
  await page.evaluate(healthy=>MAOMAOBackupEngine.importFile(new File([JSON.stringify(healthy)],'music-valid.json',{type:'application/json'}),'music'),healthy);
  await page.waitForTimeout(2000);
  const imported=await page.evaluate(()=>({catalog:!!localStorage.getItem('music_local_tracks'),journal:!!localStorage.getItem('music_clear_journal_v1'),toast:document.querySelector('#toastMsg,#toastBox')?.textContent}));
  console.log(JSON.stringify({engine:apple?'webkit':'chromium',baseline:true,pendingImport:imported}));
  assert.equal(imported.catalog,true);assert.equal(imported.journal,false);
  if(pre.__backup.complete){
    await page.evaluate(pre=>MAOMAOBackupEngine.importFile(new File([JSON.stringify(pre)],'contaminated.json',{type:'application/json'}),'music'),pre);
    await page.waitForFunction(()=>!!localStorage.getItem('music_clear_journal_v1'));
    console.log(JSON.stringify({engine:apple?'webkit':'chromium',contaminatedPreImportAllowed:true}));
  }
 }else{
  assert.equal(post,null);
  await page.evaluate(healthy=>MAOMAOBackupEngine.importFile(new File([JSON.stringify(healthy)],'music-valid.json',{type:'application/json'}),'music'),healthy);
  await page.waitForTimeout(300);assert.equal(await page.evaluate(()=>localStorage.getItem('music_local_tracks')),null);assert.ok(await page.evaluate(()=>localStorage.getItem('music_clear_journal_v1')));
  await page.evaluate(()=>localStorage.removeItem('music_clear_journal_v1'));
  // Old contaminated archive cannot reintroduce transaction state into a device.
  const contaminated=structuredClone(healthy);contaminated.data.music_clear_journal_v1=JSON.stringify(record);contaminated.__backup.count++;contaminated.__backup.manifest.localStorage.count++;contaminated.__backup.manifest.localStorage.keys.push('music_clear_journal_v1');
  await page.evaluate(obj=>MAOMAOBackupEngine.importFile(new File([JSON.stringify(obj)],'contaminated.json',{type:'application/json'}),'music'),contaminated);await page.waitForTimeout(300);
  assert.equal(await page.evaluate(()=>localStorage.getItem('music_clear_journal_v1')),null);assert.equal(await page.evaluate(()=>localStorage.getItem('music_local_tracks')),null);
  // Receipt alone in an incoming archive must also be rejected before mutation.
  const receipt=structuredClone(healthy);receipt.indexedDB['maomao-media-store'].audio.push({id:'__mao_music_clear_receipt_v1__',clearId:'foreign'});
  await page.evaluate(obj=>MAOMAOBackupEngine.importFile(new File([JSON.stringify(obj)],'receipt.json',{type:'application/json'}),'music'),receipt);await page.waitForTimeout(300);
  assert.equal(await page.evaluate(()=>localStorage.getItem('music_local_tracks')),null);
  // No journal + no native Web Locks: ordinary backups must still work.
  await page.evaluate(()=>Object.defineProperty(navigator,'locks',{configurable:true,value:undefined}));
  // Remove the deliberately simulated marker before testing a legitimate archive.
  await page.evaluate(()=>new Promise((resolve,reject)=>{const q=indexedDB.open('maomao-media-store',2);q.onsuccess=()=>{const db=q.result,tx=db.transaction('audio','readwrite');tx.objectStore('audio').delete('__mao_music_clear_receipt_v1__');tx.oncomplete=()=>{db.close();resolve();};tx.onerror=reject;};q.onerror=reject;}));
  const noLocks=await exportScope();assert.ok(noLocks,'normal backup must not require Web Locks if no clear is pending');
  await page.evaluate(()=>delete navigator.locks);
  // Ordinary full import still restores the original real WAV and unrelated data.
  await page.evaluate(full=>MAOMAOBackupEngine.importFile(new File([JSON.stringify(full)],'full-valid.json',{type:'application/json'})),full);
  await page.waitForFunction(()=>!!localStorage.getItem('music_local_tracks')&&localStorage.getItem('diary_guard_proof')==='KEEP-DIARY');await page.waitForTimeout(1200);
  const readAudio=async()=>page.evaluate(id=>new Promise((resolve,reject)=>{const q=indexedDB.open('maomao-media-store',2);q.onsuccess=()=>{const db=q.result,req=db.transaction('audio').objectStore('audio').get(id);req.onsuccess=()=>{db.close();resolve(req.result?.blob?.size||0);};req.onerror=reject;};q.onerror=reject;}),id);
  assert.equal(await readAudio(),wav().length);
  await page.waitForFunction(()=>!!window.MAOMAOBackupEngine);
  // Existing rollback remains active under the new lock; force one LS write failure.
  const broken=structuredClone(full);broken.data.phone_data_v2=JSON.stringify({theme:'rollbackFailure'});
  await page.evaluate(()=>{window.oldSet=Storage.prototype.setItem;Storage.prototype.setItem=function(key,value){if(String(key).includes('phone_data_v2')&&String(value).includes('rollbackFailure'))throw Error('injected storage failure');return oldSet.call(this,key,value);};});
  await page.evaluate(obj=>MAOMAOBackupEngine.importFile(new File([JSON.stringify(obj)],'full-failure.json',{type:'application/json'})),broken);
  await page.waitForTimeout(1800);
  assert.equal(await page.evaluate(()=>localStorage.getItem('phone_data_v2')),full.data.phone_data_v2);assert.equal(await readAudio(),wav().length);
  assert.equal(await page.evaluate(()=>localStorage.getItem('diary_guard_proof')),'KEEP-DIARY');await page.evaluate(()=>Storage.prototype.setItem=oldSet);
  // Legitimate schema-1 scoped settings import keeps original music bytes.
  const legacy={__backup:{app:'phone-app',schema:1,scope:'settings'},data:{settings_statusbar:'0'}};
  await page.evaluate(obj=>MAOMAOBackupEngine.importFile(new File([JSON.stringify(obj)],'legacy-settings.json',{type:'application/json'}),'settings'),legacy);
  await page.waitForFunction(()=>localStorage.getItem('settings_statusbar')==='0');await page.waitForTimeout(800);
  assert.equal(await readAudio(),wav().length);assert.equal(await page.evaluate(()=>localStorage.getItem('diary_guard_proof')),'KEEP-DIARY');
  console.log(JSON.stringify({engine:apple?'webkit':'chromium',baseline:false,normalFullExportImport:true,lockContendedBeforeJournal:true,legacyScopedImport:true,rollbackPreserved:true,noLocksNormalExport:true,pendingPreExportBlocked:true,pendingPostExportBlocked:true,pendingImportBlocked:true,contaminatedImportBlocked:true,receiptImportBlocked:true}));

 }
}finally{await ctx.close();await browser?.close();if(profile)rmSync(profile,{recursive:true,force:true});await server.close();}
