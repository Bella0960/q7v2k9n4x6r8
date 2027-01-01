// Exact source functions, real IndexedDB in both browser engines.
// Synthetic content only; no cloud or user records.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {chromium,webkit} from 'playwright';
const backup=readFileSync(new URL('../settings/js/backup.js',import.meta.url),'utf8');
const storage=readFileSync(new URL('../shared/js/phone/phone_storage.js',import.meta.url),'utf8');
const media=readFileSync(new URL('../shared/js/phone/storage/media-repository.js',import.meta.url),'utf8');
const start=backup.indexOf('    function idbOpen(dbName, version, storeDefs)');
const end=backup.indexOf('\n    }',start)+6;
const defStart=backup.indexOf("{\n            db: 'maomao-assets',");
const defEnd=backup.indexOf('\n        },',defStart)+10;
assert.ok(start>=0&&end>start&&defStart>=0&&defEnd>defStart);
const setup=backup.slice(start,end)+'\nconst FONT_BLOB_MAX_BYTES=30*1024*1024,FONT_STORE_MAX_BYTES=90*1024*1024;window.assetTarget='+backup.slice(defStart,defEnd)+';window.backupMediaOpen=()=>idbOpen(assetTarget.db,assetTarget.version,assetTarget.stores);';
const server=createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><meta charset=utf-8>fixture');});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
try{for(const [engine,type] of [['chromium',chromium],['webkit',webkit]]){
 const browser=await type.launch();
 try{for(const mode of ['backup-first','legacy-backup-upgrade','legacy-repository-upgrade']){
  const ctx=await browser.newContext();const p=await ctx.newPage();
  try{
   await p.goto('http://127.0.0.1:'+server.address().port+'/');
   await p.addScriptTag({content:setup});await p.addScriptTag({content:storage});await p.addScriptTag({content:media});
   const actual=await p.evaluate(async mode=>{
    const request=r=>new Promise((ok,fail)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error);});
    const txDone=t=>new Promise((ok,fail)=>{t.oncomplete=ok;t.onerror=()=>fail(t.error);t.onabort=()=>fail(t.error);});
    if(mode!=='backup-first'){
      const r=indexedDB.open('maomao-assets',2);
      r.onupgradeneeded=()=>{for(const def of assetTarget.stores)r.result.createObjectStore(def.store,{keyPath:def.keyPath})};
      const db=await request(r),tx=db.transaction(['assets','blobs','refs','image_records'],'readwrite');
      tx.objectStore('assets').put({assetId:'old-fixture',hash:'old-hash',size:4});
      tx.objectStore('blobs').put({assetId:'old-fixture',blob:new Uint8Array([1,2,3,4]).buffer});
      tx.objectStore('refs').put({assetId:'old-fixture',ownerType:'role-avatar',ownerId:'old-role'});
      tx.objectStore('image_records').put({id:'old-record',characterId:'old-role',createdAt:1,assetId:'old-fixture'});
      await txDone(tx);db.close();
    }
    if(mode!=='legacy-repository-upgrade'){const db=await backupMediaOpen();db.close();}
    const repo=new PhoneStorage.MediaRepository(),images=new PhoneStorage.ImageRepository(repo);
    const blob=new Blob([new Uint8Array([137,80,78,71,13,10,26,10])],{type:'image/png'});
    const opts={type:'image',ownerType:'role-avatar',ownerId:'role-a',binaryStorage:'bytes-v1'};
    const originalPut=IDBObjectStore.prototype.put;
    const writes=[];
    IDBObjectStore.prototype.put=function(...args){
      writes.push(this.name);
      if(this.name==='blobs')throw new DOMException('test failure','TransactionInactiveError');
      return originalPut.apply(this,args);
    };
    let failed;
    try { failed=await repo.putBlob(blob,opts); }
    finally { IDBObjectStore.prototype.put=originalPut; }
    if(failed.ok||writes.join(',')!=='refs,assets,blobs')throw Error('unsafe media transaction order');
    const first=await repo.putBlob(blob,opts);if(!first.ok)throw Error(JSON.stringify(first));
    if(first.value.reused)throw Error('failed transaction left orphan metadata');
    const again=await repo.putBlob(blob,{...opts,ownerId:'role-b'});if(!again.ok)throw Error(JSON.stringify(again));
    const saved=await images.save({id:'new-record',characterId:'role-a',assetId:first.value.assetId});
    const listed=await images.listByCharacter('role-a');if(!saved.ok||!listed.ok)throw Error(JSON.stringify({saved,listed}));
    const db=await backupMediaOpen(),tx=db.transaction(['assets','blobs','refs','image_records'],'readonly');
    const indexNames=Object.fromEntries(assetTarget.stores.map(d=>[d.store,Array.from(tx.objectStore(d.store).indexNames).sort()]));
    const old=await Promise.all(['assets','blobs','refs','image_records'].map((store,i)=>request(tx.objectStore(store).get(i===3?'old-record':'old-fixture'))));
    db.close();
    return {version:db.version,reused:again.value.reused,assetSame:first.value.assetId===again.value.assetId,listed:listed.value.map(x=>x.id),indexNames,old:old.map((v,i)=>i===1&&v?Array.from(new Uint8Array(v.blob)):v??null)};
   },mode);
   assert.equal(actual.version,3);assert.equal(actual.reused,true);assert.equal(actual.assetSame,true);assert.deepEqual(actual.listed,['new-record']);
   assert.deepEqual(actual.indexNames,{assets:['hash'],blobs:[],refs:['owner'],image_records:['characterCreatedAt','characterId','createdAt']});
   if(mode==='backup-first')assert.deepEqual(actual.old,[null,null,null,null]);else{
    assert.equal(actual.old[0].hash,'old-hash');assert.deepEqual(actual.old[1],[1,2,3,4]);assert.equal(actual.old[2].ownerId,'old-role');assert.equal(actual.old[3].characterId,'old-role');
   }
   console.log('PASS',engine,mode,'real repository writes, deduplication, image indexes, historical bytes intact');
  }finally{await ctx.close()}
 }}finally{await browser.close();}
}}finally{await new Promise(r=>{server.close(r);server.closeAllConnections?.()});}
