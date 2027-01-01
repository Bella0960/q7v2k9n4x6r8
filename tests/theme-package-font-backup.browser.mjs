/* Scoped production backup engine, real TTF bytes + synthetic account only.
 * Requires existing built QA dist. ENGINE=webkit runs the same steps in WebKit.
 */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

const apple=process.env.ENGINE==='webkit';
const bytes=readFileSync(process.env.MAO_TEST_TTF||new URL('./fixtures/square.ttf',import.meta.url));
const sha256=createHash('sha256').update(bytes).digest('hex');
const fileMeta={format:'truetype',sha256,byteLength:bytes.length};
const refs=['tp_'+'a'.repeat(32),'tp_'+'b'.repeat(32)];
const catalog=JSON.stringify({v:2,packages:refs.map(id=>({id,name:'Backup font test',createdAt:1,parts:{font:{v:1,size:24,file:fileMeta}},assetIds:[]}))});
const server=await startPwaBuiltServer();
const browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
try {
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
 const p=await ctx.newPage();p.setDefaultTimeout(45000);
 const accountId='MAO-AAAAAAAAAAAA';
 let confirms=0;
 p.on('dialog',async d=>{if(d.type()==='confirm')confirms++;await d.accept();});
 await p.route('**/*',async r=>{
  const u=new URL(r.request().url());
  if(u.origin!==server.origin)return r.abort();
  if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:accountId,role:'user',status:'active'}}});
  if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});
  if(!u.pathname.endsWith('.html'))return r.continue();
  const resp=await r.fetch(),html=await resp.text(),tags='<meta name="mao-account-id" content="'+accountId+'"><meta name="mao-account-role" content="user"><meta name="mao-storage-generation" content="dual-v1"><script data-mao-account-scope src="/shared/js/mao-account-scope.js?v=5"></script>';
  return r.fulfill({response:resp,body:html.replace(/<head\b[^>]*>/i,h=>h+tags)});
 });
 await p.goto(server.origin+'/settings/backup-center.html');
 await p.waitForFunction(()=>window.MAOMAOBackupEngine&&window.__MAO_ACCOUNT_SCOPE__?.ready);
 await p.evaluate(async ({fileMeta,refs,catalog,encoded})=>{
  function open(name,version,stores){
   return new Promise((res,rej)=>{const r=indexedDB.open(name,version);r.onerror=()=>rej(r.error);
    r.onupgradeneeded=()=>{for(const [name,key] of stores)if(!r.result.objectStoreNames.contains(name))r.result.createObjectStore(name,key?{keyPath:key}:undefined)};
    r.onsuccess=()=>res(r.result);});
  }
  async function put(name,version,defs,store,record){
   const db=await open(name,version,defs);try{await new Promise((res,rej)=>{const tx=db.transaction(store,'readwrite');tx.objectStore(store).put(record);tx.oncomplete=res;tx.onerror=()=>rej(tx.error);tx.onabort=()=>rej(tx.error);})}finally{db.close();}
  }
  const raw=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)).buffer;
  localStorage.setItem('ai_custom_characters','[]'); // core hint for later full-backup import
  localStorage.setItem('maomao_theme_packages_v2',catalog);
  localStorage.setItem('active_font_preset_id','legacy-url-font');
  await put('maomao-theme-package-fonts',1,[['fonts','sha256']],'fonts',{...fileMeta,binaryStorage:'bytes-v1',bytes:raw,refs});
  await put('maomao-font-presets',1,[['presets','id']],'presets',{id:'legacy-url-font',name:'Legacy URL',type:'url',url:'https://example.invalid/legacy.woff2',format:'woff2'});
  await put('maomao-font-presets',1,[['presets','id']],'presets',{id:'byte-font',name:'Byte-backed font',type:'file',format:'truetype',createdAt:1,fileName:'test.ttf',
    binaryStorage:'bytes-v1',bytes:raw,byteLength:fileMeta.byteLength,mimeType:'font/ttf',themePackageSha:fileMeta.sha256,themePackageNonce:'c'.repeat(32)});
  // An audio sentinel lacking binary (not selected by themes) must never block or be overwritten by the theme backup.
  await put('maomao-media-store',2,[['wallpapers',null],['audio','id']],'audio',{id:'not-in-theme-backup',title:'audio sentinel'});
 },{fileMeta,refs,catalog,encoded:bytes.toString('base64')});
 async function exportArchive(scope){
  return p.evaluate(async scope=>{
   window.__exportJSON=null;
   const create=URL.createObjectURL,click=HTMLAnchorElement.prototype.click;
   URL.createObjectURL=function(blob){if(blob.type==='application/json')window.__exportJSON=blob.text();return create.call(URL,blob)};
   HTMLAnchorElement.prototype.click=function(){if(this.download)return;return click.call(this)};
   try{
    await (scope?MAOMAOBackupEngine.exportScope(scope):MAOMAOBackupEngine.exportAll());
    if(!window.__exportJSON)throw Error(document.getElementById('toastMsg')?.textContent||'export missing');
    return JSON.parse(await window.__exportJSON);
   }finally{URL.createObjectURL=create;HTMLAnchorElement.prototype.click=click;}
  },scope);
 }
 async function state(){
  return p.evaluate(async sha=>{
   function read(name,version,store,key){return new Promise((res,rej)=>{const r=indexedDB.open(name,version);r.onerror=()=>rej(r.error);r.onsuccess=()=>{const db=r.result,tx=db.transaction(store,'readonly'),q=tx.objectStore(store).get(key);q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error);tx.oncomplete=()=>db.close();};});}
   const row=await read('maomao-theme-package-fonts',1,'fonts',sha),audio=await read('maomao-media-store',2,'audio','not-in-theme-backup');
   const url=await read('maomao-font-presets',1,'presets','legacy-url-font');
   const byteFont=await read('maomao-font-presets',1,'presets','byte-font');
   const activeHash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',byteFont.bytes)),x=>x.toString(16).padStart(2,'0')).join('');
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',row.bytes)),x=>x.toString(16).padStart(2,'0')).join('');
   return {hash,arrayBuffer:row.bytes instanceof ArrayBuffer,length:row.bytes.byteLength,refs:row.refs,url:url?.url,audio:audio?.title,activeHash,activeBuffer:byteFont.bytes instanceof ArrayBuffer,
     catalog:localStorage.getItem('maomao_theme_packages_v2')};
  },sha256);
 }
 async function mutateCurrent(){
  await p.evaluate(async sha=>{
   const db=await new Promise((res,rej)=>{const r=indexedDB.open('maomao-theme-package-fonts',1);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
   try{await new Promise((res,rej)=>{const tx=db.transaction('fonts','readwrite'),s=tx.objectStore('fonts'),r=s.get(sha);
    r.onsuccess=()=>{const row=r.result,b=new Uint8Array(row.bytes);b[b.length-1]^=1;s.put(row)};
    tx.oncomplete=res;tx.onerror=()=>rej(tx.error);tx.onabort=()=>rej(tx.error)})}finally{db.close();}
  },sha256);
 }
 async function importArchive(obj,scope,pass){
  let reload=pass?p.waitForEvent('load'):null;
  await p.evaluate(({obj,scope})=>MAOMAOBackupEngine.importFile(new File([JSON.stringify(obj)],'theme-font-backup.json',{type:'application/json'}),scope),{obj,scope});
  if(pass){await p.waitForFunction(()=>document.getElementById('toastMsg')?.textContent.includes('导入成功'));await reload;await p.waitForFunction(()=>window.MAOMAOBackupEngine&&window.__MAO_ACCOUNT_SCOPE__?.ready);}
  else await p.waitForFunction(()=>document.getElementById('toastMsg')?.textContent.includes('备份校验失败'));
 }
 const before=await state();
 assert.equal(before.hash,sha256);assert.equal(before.activeHash,sha256);assert.equal(before.activeBuffer,true);assert.equal(before.arrayBuffer,true);assert.deepEqual(before.refs,refs);
 const backup=await exportArchive('themes'),blob=backup.indexedDB['maomao-theme-package-fonts'].fonts[0];
 assert.equal(backup.__backup.complete,true);assert.equal(blob.bytes,bytes.toString('base64'));assert.equal(blob.__blobMime_bytes,'font/ttf');
 assert.deepEqual(blob.refs,refs);assert.equal(backup.indexedDB['maomao-media-store'].audio,undefined);
 assert.equal(backup.indexedDB['maomao-font-presets'].presets.find(x=>x.id==='legacy-url-font').blob,undefined);
 const activeBackup=backup.indexedDB['maomao-font-presets'].presets.find(x=>x.id==='byte-font');
 assert.equal(activeBackup.bytes,bytes.toString('base64'));assert.equal(activeBackup.__blobSha_bytes,sha256);
 // Bad archive preserves the live state and never asks to overwrite.
 const bad=structuredClone(backup),altered=Buffer.from(bytes);altered[altered.length-1]^=1;
 bad.indexedDB['maomao-theme-package-fonts'].fonts[0].bytes=altered.toString('base64');
 const oldConfirm=confirms;await importArchive(bad,'themes',false);assert.equal(confirms,oldConfirm);
 assert.deepEqual(await state(),before);
 // Corrupted local bytes make ordinary export explicitly incomplete, but a good archive can repair the exact bytes.
 await mutateCurrent();assert.notEqual((await state()).hash,sha256);
 assert.equal((await exportArchive('themes')).__backup.complete,false);
 await importArchive(backup,'themes',true);
 assert.deepEqual(await state(),before);
 // Full backup also includes attachments. Drop the deliberately damaged unrelated audio sentinel first.
 await p.evaluate(async()=>{
  const db=await new Promise((res,rej)=>{const r=indexedDB.open('maomao-media-store',2);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
  await new Promise((res,rej)=>{const tx=db.transaction('audio','readwrite');tx.objectStore('audio').delete('not-in-theme-backup');tx.oncomplete=res;tx.onerror=()=>rej(tx.error)});db.close();
 });
 const full=await exportArchive('');
 assert.equal(full.__backup.complete,true);assert.equal(full.indexedDB['maomao-theme-package-fonts'].fonts[0].bytes,bytes.toString('base64'));
 const fullBefore=await state();await mutateCurrent();await importArchive(full,'',true);assert.deepEqual(await state(),fullBefore);
 console.log('PASS real TTF bytes, scoped and full backup SHA/refs/ArrayBuffer round-trip, bad archive rejected before confirm, legacy URL and audio boundaries',apple?'WebKit':'Chromium');
 await ctx.close();
} finally {await browser.close();await server.close();}
