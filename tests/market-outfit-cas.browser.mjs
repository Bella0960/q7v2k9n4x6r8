/* Real scoped IndexedDB + built marketplace, synthetic accounts and images.
 * ENGINE=webkit exercises the exact same fixture in WebKit; no production data. */
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer();
const browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
const A='MAO-AAAAAAAAAAAA',B='MAO-BBBBBBBBBBBB',WALL='home_custom_wallpaper',ICON='home_icon_img_app_chat',MODERN='home_icon_img_app_theme_studio',PRIVATE='home_icon_img_app_admin_center',RETIRED='home_icon_img_app_beauty',SOURCE='market_outfit_wallpaper_fixture',ICON_SOURCE='home_icon_preset_img_v1_saved_app_chat',MODERN_SOURCE='home_icon_preset_img_v1_saved_app_theme_studio',LAYOUT='ds_layout_v14',ACTIVE='home_icon_active_preset_v1',TOMB='maomao_wallpaper_deleted_v1';
const outfit={id:'m_fixture',scopes:['wallpaper','icons','layout'],data:{wallpaper:{key:SOURCE},icons:{presetId:'saved'},layout:'fixture-after'}};
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
 async function pageFor(id){
  const p=await ctx.newPage();p.setDefaultTimeout(30000);
  await p.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();
   if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id,role:'user',status:'active'}}});
   if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});
   if(!u.pathname.endsWith('.html'))return r.continue();
   const resp=await r.fetch(),html=await resp.text(),tags='<meta name="mao-account-id" content="'+id+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>';
   return r.fulfill({response:resp,body:html.replace(/<head\b[^>]*>/i,h=>h+tags)});
  });
  await p.goto(server.origin+'/theme-store/theme-store.html');await p.waitForFunction(()=>window.MAOMAOMarketCollection&&window.__MAO_ACCOUNT_SCOPE__?.ready);
  // Fixture uses native account-scoped IDB, not a fake repository.
  await p.evaluate(()=>{
   window.__fixtureImages=async function(rows,keys){
    const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('maomao-media-store',2);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('wallpapers'))r.result.createObjectStore('wallpapers');if(!r.result.objectStoreNames.contains('audio'))r.result.createObjectStore('audio',{keyPath:'id'});}});
    try{return await new Promise((resolve,reject)=>{const tx=db.transaction('wallpapers',rows?'readwrite':'readonly'),s=tx.objectStore('wallpapers'),out={};
     if(rows)for(const [k,v]of Object.entries(rows)){if(v===null)s.delete(k);else s.put(v,k);}
     for(const k of keys||[]){const r=s.get(k);r.onsuccess=()=>out[k]=r.result??null;}
     tx.oncomplete=()=>resolve(out);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
    });}finally{db.close();}
   };
  });return p;
 }
 const p=await pageFor(A),q=await pageFor(A),other=await pageFor(B);
 const imgs=await p.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=canvas.height=2;const c=canvas.getContext('2d');return ['#123344','#556677','#778899'].map(color=>{c.fillStyle=color;c.fillRect(0,0,2,2);return canvas.toDataURL('image/png')});});
 const [oldImage,newImage,externalImage]=imgs,oldRow={dataUrl:oldImage,updatedAt:10},externalRow={dataUrl:externalImage,updatedAt:99};
 await p.evaluate(async ({rows,layout,active,tomb})=>{
  await __fixtureImages(rows);localStorage.setItem('ds_layout_v14',layout);localStorage.setItem('home_icon_active_preset_v1',active);
  localStorage.setItem('maomao_wallpaper_deleted_v1',JSON.stringify(tomb));localStorage.setItem('active_font_preset_id','unselected-before');
  localStorage.setItem('home_icon_presets_v1',JSON.stringify([{id:'saved',appIds:['app_chat','app_theme_studio','app_admin_center','app_beauty']}]));
 },{rows:{[WALL]:oldRow,[ICON]:oldRow,[MODERN]:oldImage,[PRIVATE]:oldImage,[RETIRED]:oldImage,[SOURCE]:newImage,[ICON_SOURCE]:newImage,[MODERN_SOURCE]:newImage},layout:'fixture-before',active:'old-preset',tomb:{unrelated:5}});
 await other.evaluate(async({wall,layout,img})=>{await __fixtureImages({[wall]:{dataUrl:img,updatedAt:12}});localStorage.setItem('ds_layout_v14',layout);localStorage.setItem('active_font_preset_id','B-font');},{wall:WALL,layout:'B-layout',img:oldImage});
 // Load through the normal marketplace path. Success preserves private and retired
 // images while resolving the workbench app from the current desktop directory.
 await p.evaluate(item=>MAOMAOMarketCollection.applyOutfit(item,['icons']),outfit);
 let success=await p.evaluate(async keys=>({images:await __fixtureImages(null,keys),active:localStorage.getItem('home_icon_active_preset_v1')}),[ICON,MODERN,PRIVATE,RETIRED]);
 assert.equal(success.images[ICON].dataUrl,newImage);assert.equal(success.images[MODERN].dataUrl,newImage);
 assert.equal(success.images[PRIVATE],oldImage);assert.equal(success.images[RETIRED],oldImage);assert.equal(success.active,'saved');
 // Reset exact old bytes and a tombstone baseline. Do not touch other account data.
 await p.evaluate(async({rows})=>{await __fixtureImages(rows);localStorage.setItem('home_icon_active_preset_v1','old-preset');localStorage.setItem('maomao_wallpaper_deleted_v1',JSON.stringify({unrelated:5}));},{rows:{[WALL]:oldRow,[ICON]:oldRow,[MODERN]:oldImage}});
 // A second actual same-account tab updates an IDB row and unrelated LS while
 // the first page is awaiting desktop commit. Only the test scheduling hook is
 // wrapped; the real adapter writes and rolls back its native transaction.
 await p.exposeFunction('fixtureExternalCommit',()=>q.evaluate(async({row})=>{
  await __fixtureImages({home_custom_wallpaper:row});
  localStorage.setItem('active_font_preset_id','external-font');
  const tomb=JSON.parse(localStorage.getItem('maomao_wallpaper_deleted_v1'));tomb.external=12;
  localStorage.setItem('maomao_wallpaper_deleted_v1',JSON.stringify(tomb));
 },{row:externalRow}));
 const fail=await p.evaluate(async item=>{
  const base=MaoThemeDesktopAssets;
  window.MaoThemeDesktopAssets={...base,commitApply:async token=>{const r=await base.commitApply(token);if(r.ok)await fixtureExternalCommit();return r;}};
  const set=Storage.prototype.setItem;let triggered=false;
  Storage.prototype.setItem=function(key,val){if(String(key).endsWith('ds_layout_v14')&&val==='fixture-after'&&!triggered){triggered=true;throw Error('fixture layout failure');}return set.call(this,key,val);};
  try{await MAOMAOMarketCollection.applyOutfit(item,item.scopes);return {error:'',triggered};}
  catch(e){return {error:e.message,triggered};}
  finally{Storage.prototype.setItem=set;window.MaoThemeDesktopAssets=base;}
 },outfit);
 assert.equal(fail.triggered,true);assert.match(fail.error,/部分设置已被其他窗口更改/);
 const state=await q.evaluate(async keys=>({images:await __fixtureImages(null,keys),font:localStorage.getItem('active_font_preset_id'),layout:localStorage.getItem('ds_layout_v14'),active:localStorage.getItem('home_icon_active_preset_v1'),tomb:JSON.parse(localStorage.getItem('maomao_wallpaper_deleted_v1'))}),[WALL,ICON,MODERN,PRIVATE,RETIRED]);
 assert.deepEqual(state.images[WALL],externalRow);assert.deepEqual(state.images[ICON],oldRow);assert.equal(state.images[MODERN],oldImage);assert.equal(state.images[PRIVATE],oldImage);assert.equal(state.images[RETIRED],oldImage);
 assert.equal(state.font,'external-font');assert.equal(state.layout,'fixture-before');assert.equal(state.active,'old-preset');assert.deepEqual(state.tomb,{unrelated:5,external:12});
 // Change source in a second tab between preparation and real readwrite CAS.
 await p.exposeFunction('fixtureSourceChange',()=>q.evaluate(async({source,img})=>{await __fixtureImages({[source]:img});},{source:SOURCE,img:externalImage}));
 const stale=await p.evaluate(async item=>{const base=MaoThemeDesktopAssets;window.MaoThemeDesktopAssets={...base,prepareLegacyApply:async spec=>{const result=await base.prepareLegacyApply(spec);if(result.ok)await fixtureSourceChange();return result;}};
  try{await MAOMAOMarketCollection.applyOutfit(item,['wallpaper']);return '';}catch(e){return e.message;}finally{window.MaoThemeDesktopAssets=base;}
 },outfit);
 assert.match(stale,/其他窗口/);assert.deepEqual((await q.evaluate(key=>__fixtureImages(null,[key]),WALL))[WALL],externalRow);
 // Actual session invalidation while a commit is in flight must not touch the
 // other account or write any subsequent local settings.
 const priorB=await other.evaluate(async key=>({image:(await __fixtureImages(null,[key]))[key],layout:localStorage.getItem('ds_layout_v14'),font:localStorage.getItem('active_font_preset_id')}),WALL);
 const revoked=await p.evaluate(async item=>{const base=MaoThemeDesktopAssets;window.MaoThemeDesktopAssets={...base,commitApply:async token=>{const result=await base.commitApply(token);if(result.ok)window[Symbol.for('mao.account.scope.runtime.v1')].invalidate();return result;}};
  try{await MAOMAOMarketCollection.applyOutfit(item,['wallpaper','layout']);return '';}catch(e){return e.message;}finally{window.MaoThemeDesktopAssets=base;}
 },outfit);
 assert.match(revoked,/账号已切换/);assert.equal(await q.evaluate(()=>localStorage.getItem('ds_layout_v14')),'fixture-before');
 assert.deepEqual(await other.evaluate(async key=>({image:(await __fixtureImages(null,[key]))[key],layout:localStorage.getItem('ds_layout_v14'),font:localStorage.getItem('active_font_preset_id')}),WALL),priorB);
 console.log('PASS legacy marketplace real source/target CAS, selected-key compensation, modern icon directory, concurrent account-local update and session invalidation',apple?'WebKit':'Chromium');
 await ctx.close();
}finally{await browser.close();await server.close();}
