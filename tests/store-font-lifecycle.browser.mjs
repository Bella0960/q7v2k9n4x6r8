import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer({root:process.env.DIST||'dist'});
const browser=await (apple?webkit:chromium).launch(apple?{}:{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
try{
 const context=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'no-preference'});
 const p=await context.newPage();p.setDefaultTimeout(15000);
 await context.route('**/*',route=>new URL(route.request().url()).origin===server.origin?route.continue():route.abort());
 const font=readFileSync(process.env.MAO_TEST_TTF||'/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf').toString('base64');
 await p.goto(server.origin+'/theme-store/theme-store.html');
 await p.evaluate(async font=>{
  const raw=Uint8Array.from(atob(font),v=>v.charCodeAt(0));
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('maomao-font-presets',1);r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('presets'))r.result.createObjectStore('presets',{keyPath:'id'});};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
  await new Promise((resolve,reject)=>{const tx=db.transaction('presets','readwrite'),store=tx.objectStore('presets');for(let i=0;i<20;i++)store.put({id:'fixture-'+i,name:'测试字体 '+String(i).padStart(2,'0'),type:'file',format:'truetype',binaryStorage:'bytes-v1',bytes:raw.buffer.slice(0),byteLength:raw.byteLength,mimeType:'font/ttf',createdAt:i});tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});db.close();
 },font);
 await p.addInitScript(()=>{
  window.__fontOps={get:0,cursor:0,all:0,count:0,faces:0,added:0,deleted:0,revoked:0};
  for(const [name,key] of [['get','get'],['getAll','all'],['openCursor','cursor'],['count','count']]){
   const original=IDBObjectStore.prototype[name];IDBObjectStore.prototype[name]=function(...args){if(this.name==='presets'&&this.transaction.db.name==='maomao-font-presets')window.__fontOps[key]++;return original.apply(this,args);};
  }
  const previewUrls=new Set(),Native=window.FontFace;
  window.FontFace=function(family,...args){if(String(family).startsWith('StorePreview_')){window.__fontOps.faces++;const source=String(args[0]||''),m=source.match(/url\(["']?(blob:[^"')]+)["']?\)/);if(m)previewUrls.add(m[1]);}return new Native(family,...args);};window.FontFace.prototype=Native.prototype;
  const revoke=URL.revokeObjectURL;URL.revokeObjectURL=function(url){if(previewUrls.delete(url))window.__fontOps.revoked++;return revoke.call(this,url);};
  const proto=Object.getPrototypeOf(document.fonts),add=proto.add,del=proto.delete;
  proto.add=function(face){if(face.family.startsWith('StorePreview_'))window.__fontOps.added++;return add.call(this,face)};
  proto.delete=function(face){if(face.family.startsWith('StorePreview_'))window.__fontOps.deleted++;return del.call(this,face)};
 });
 await p.reload();
 await p.waitForFunction(()=>window.__fontOps.count>0);
 const first=await p.evaluate(()=>window.__fontOps);
 assert.equal(first.get,0);assert.equal(first.all,0);assert.equal(first.cursor,0);assert.equal(first.faces,0);
 // The accepted Archive V19 storefront no longer renders the retired
 // floating featured strip. Validate the actual native cover and no hidden
 // legacy animation targets, not a missing historical class.
 await p.locator('.sf-theme-cover[data-id="default"]').waitFor();
 assert.equal(await p.locator('.sf-feature-scene').count(),0);
 assert.equal(await p.evaluate(()=>MAOMAOStorefront._animWatchedCount()),0);
 await p.waitForTimeout(1300);
 assert.equal(await p.evaluate(()=>document.getAnimations().filter(a=>a.playState==='running'&&a.effect?.target instanceof Element&&document.querySelector('#storeContent')?.contains(a.effect.target)).length),0,'feature motion finishes');
 await p.locator('#categoryNav [data-category="categories"]').click();
 // The real category card links to the existing font catalog.
 await p.locator('[data-sf="category"][data-id="fonts"],[data-sf="navigate"][data-id="fonts"],[data-category="fonts"]').first().click();
 await p.waitForFunction(()=>document.querySelectorAll('[data-font-specimen]').length===20);
 await p.waitForFunction(()=>window.__fontOps.added>0);
 const selected=await p.evaluate(()=>window.__fontOps);
 assert.equal(selected.all,0);assert.ok(selected.get>0&&selected.get<20,'only visible font previews read complete records');
 assert.ok(selected.faces>0&&selected.faces<20);
 await p.locator('[data-font-specimen]').last().scrollIntoViewIfNeeded();
 await p.waitForFunction(()=>[...document.querySelectorAll('[data-font-specimen]')].at(-1)?.style.fontFamily.includes('StorePreview_'));
 assert.equal(await p.locator('[data-font-specimen]').first().evaluate(el=>el.style.fontFamily),'','offscreen specimen releases its preview face');
 await p.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));});
 assert.equal(await p.evaluate(()=>[...document.fonts].filter(f=>f.family.startsWith('StorePreview_')).length),0);
 const paused=await p.evaluate(()=>window.__fontOps.get);await p.waitForTimeout(300);assert.equal(await p.evaluate(()=>window.__fontOps.get),paused);
 await p.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});
 await p.waitForFunction(()=>[...document.fonts].some(f=>f.family.startsWith('StorePreview_')));
 const activeId=await p.locator('[data-font-specimen]').last().getAttribute('data-font-specimen');
 await p.locator('[data-action="font-apply"][data-id="'+activeId+'"]').click();
 await p.waitForFunction(id=>localStorage.getItem('active_font_preset_id')===id,activeId);
 await p.locator('#categoryNav [data-category="discover"]').click();
 await p.waitForFunction(()=>[...document.fonts].every(f=>!f.family.startsWith('StorePreview_')));
 const ended=await p.evaluate(()=>window.__fontOps);
 assert.ok(ended.deleted>0);assert.ok(ended.revoked>0,'preview blob URLs really revoked');
 assert.equal(await p.evaluate(()=>localStorage.getItem('active_font_preset_id')),activeId,'preview cleanup never clears real active font');
 // Synthetic lifecycle notification exercises actual cleanup while the native
 // browser is not backgrounded; actual fetch/decode/DOM remains real.
 await p.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));});
 const hidden0=await p.evaluate(()=>({get:window.__fontOps.get,faces:window.__fontOps.faces,watch:MAOMAOStorefront._animWatchedCount()}));
 await p.waitForTimeout(300);
 assert.deepEqual(await p.evaluate(()=>({get:window.__fontOps.get,faces:window.__fontOps.faces,watch:MAOMAOStorefront._animWatchedCount()})),hidden0);
 assert.equal(hidden0.watch,0);
 console.log('store lifecycle: initial count-only, visible font decode, released previews, finite artwork',JSON.stringify({first,selected,ended,hidden0}));
 await context.close();
}finally{await browser.close();await server.close();}
