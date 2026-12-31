import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',baseline=process.env.BASELINE==='1',sr=await startPwaBuiltServer({root:process.env.DIST||'dist'}), browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
 await ctx.addInitScript(()=>{
  window.recoveryReads=[];
  const mode=new URLSearchParams(location.search).get('fixture');
  if(mode!=='drop'&&mode!=='hidden')return;
  if(mode==='hidden')Object.defineProperty(document,'hidden',{configurable:true,get(){return true;}});
  // Withhold only icon deliveries; other app observers and actual layout still run.
  const IO=window.IntersectionObserver;
  window.IntersectionObserver=class extends IO{
   constructor(cb,opts){super((entries,ob)=>{const all=entries.filter(e=>!e.target.matches('.app-tile[data-drag^="app_"]'));if(all.length)cb(all,ob);},opts);}
  };
 });
 await ctx.route(/^https?:\/\//,r=>r.request().url().startsWith(sr.origin+'/')?r.continue():r.abort());
 await ctx.route('**/shared/js/wallpaper-store.js*',async r=>{
  const res=await r.fetch(),js=await res.text();
  await r.fulfill({response:res,body:js+`
   ;(()=>{const s=window.MAOMAOWallpaperStore, name=typeof s.getDesktopIcon==='function'?'getDesktopIcon':'getByKey',read=s[name];s[name]=function(k){
     if(k.startsWith('home_icon_img_'))window.recoveryReads.push(k);
     return read.apply(this,arguments);
   };
   if(typeof s.getDesktopIcons==='function'){const batch=s.getDesktopIcons;s.getDesktopIcons=function(keys){
     for(const k of keys||[])if(typeof k==='string'&&k.startsWith('home_icon_img_'))window.recoveryReads.push(k);
     return batch.apply(this,arguments);
   };}})();
  `});
 });
 const p=await ctx.newPage();p.setDefaultTimeout(12000);
 const desktop=(fixture='')=>p.goto(sr.origin+'/index.html?fixture='+fixture);
 await desktop();
 await p.waitForFunction(()=>window.MAOMAOWallpaperStore&&window.MAOMAORefreshCustomIcons,null,{polling:100});
 const bytes=await p.evaluate(async baseline=>{
  const c=document.createElement('canvas');c.width=c.height=64;
  const x=c.getContext('2d');x.fillStyle='#36445b';x.fillRect(5,12,50,41);
  const png=c.toDataURL('image/png'),jpeg=c.toDataURL('image/jpeg');
  localStorage.setItem('maomao_theme','liquid-glass');
  localStorage.setItem('maomao_liquid_glass_settings',JSON.stringify({style:'default',iconSize:'medium'}));
  const s=MAOMAOWallpaperStore;
  await s.saveByKey('home_icon_img_app_chat',jpeg);
  if(!baseline)await s.saveDesktopIconBatch([['app_wallet','original'],['app_music','circle'],['app_theme_studio','heart'],['app_theme_store','square']].map(([app,shape])=>({key:'home_icon_img_'+app,dataUrl:png,shape})));
  await s.saveByKey('home_icon_img_app_finance',jpeg);
  return {jpeg,png};
 },baseline);

 if(apple&&baseline){
  await desktop('drop');await p.waitForTimeout(800);
  assert.equal(await p.locator('[data-drag="app_chat"] .app-icon').evaluate(x=>x.style.backgroundImage),'');
  assert.equal(await p.evaluate(()=>recoveryReads.length),0);
  assert.equal(await p.evaluate(()=>MAOMAOWallpaperStore.getByKey('home_icon_img_app_chat')),bytes.jpeg);
  console.log('PASS reproduction: baseline ordinary artwork persists but never draws without initial native IntersectionObserver deliveries');
 }else{
  await desktop(apple?'drop':'');
  for(let k=0;k<3;k++){
   await p.waitForFunction(()=>document.querySelector('[data-drag="app_chat"] .app-icon')?.style.backgroundImage.includes('data:image/jpeg'),null,{polling:100}).catch(async e=>{console.log('ICON_DIAG',await p.evaluate(()=>{const el=document.querySelector('[data-drag="app_chat"]'),b=el?.getBoundingClientRect(),hit=b&&document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);return {reads:recoveryReads,box:b?.toJSON(),hit:hit?.outerHTML.slice(0,150),active:document.querySelector('.page-dots .dot.active')?.outerHTML,ua:navigator.userAgent,platform:navigator.platform,hidden:document.hidden,css:el?.querySelector('.app-icon').style.backgroundImage}}));throw e;});
   assert.equal(await p.locator('html').getAttribute('data-icon-style'),'default');
   for(const [id,shape] of [['app_wallet','original'],['app_music','circle'],['app_theme_studio','heart'],['app_theme_store','square']]){
    const icon=p.locator('[data-drag="'+id+'"] .app-icon');
    await p.waitForFunction(([id,shape])=>document.querySelector('[data-drag="'+id+'"] .app-icon')?.dataset.maoIconShape===shape,[id,shape],{polling:100});
    assert.match(await icon.evaluate(el=>getComputedStyle(el).backgroundImage),/data:image\/png/);
   }
   const readNames=await p.evaluate(()=>recoveryReads.slice());
   assert.ok(readNames.includes('home_icon_img_app_chat'));
   assert.ok(!readNames.includes('home_icon_img_app_finance'),'page 2 bytes never read while offscreen');
   if(apple)assert.equal(readNames.filter(k=>k==='home_icon_img_app_chat').length,1,'bounded fallback does not reread the same visible key');
   assert.equal(await p.evaluate(()=>MAOMAOWallpaperStore.getByKey('home_icon_img_app_chat')),bytes.jpeg);
   if(k<2)await p.reload();
  }
  // An older saved custom ordering is not interpreted as the default grid.
  const layout=await p.evaluate(()=>{
   const key='ds_layout_v14',v=JSON.parse(localStorage.getItem(key));
   const from=v.pages[0].indexOf('app_wallet'),to=v.pages[1].indexOf('app_finance');
   [v.pages[0][from],v.pages[1][to]]=[v.pages[1][to],v.pages[0][from]];
   localStorage.setItem(key,JSON.stringify(v));return v;
  });
  await p.reload();
  await p.waitForFunction(()=>document.querySelector('[data-drag="app_finance"] .app-icon')?.style.backgroundImage.includes('data:image/jpeg'),null,{polling:100});
  assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.getItem('ds_layout_v14'))),layout);
  assert.ok(!(await p.evaluate(()=>recoveryReads)).includes('home_icon_img_app_wallet'),'custom page-2 slot also stays unread');
  // Simulate a hidden document notification state without a second visible retry.
  await desktop('hidden');await p.waitForTimeout(800);
  assert.deepEqual(await p.evaluate(()=>recoveryReads),[],'hidden document does not read images');
  console.log('PASS ordinary + four silhouettes, three reloads, no offscreen or hidden reads, same stored image bytes',apple?'WebKit':'Chromium');
 }
}finally{await browser.close();await sr.close();}
