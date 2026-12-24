import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit', server=await startPwaBuiltServer(), browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
try{
const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},screen:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
async function pageFor(id,context=ctx){
 const p=await context.newPage();p.setDefaultTimeout(18000);
 await p.route(/^https?:\/\//,async(r)=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id,status:'active',role:'user'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();const res=await r.fetch(),html=await res.text();return r.fulfill({response:res,body:html.replace('<head>','<head><meta name="mao-account-id" content="'+id+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>')});});return p;
}
const owner='MAO-AAAAAAAAAAAA',p=await pageFor(owner),to=(page,path)=>page.goto(server.origin+path);
await to(p,'/index.html');
await p.waitForFunction(()=>window.MAOMAORefreshCustomIcons);
const first=p.locator('.home-page[data-page="0"] .desktop-grid');
assert.equal(await first.locator(':scope > .app-tile').count(),8);
const before=await first.locator(':scope > [data-drag]').evaluateAll(a=>a.map(x=>x.dataset.drag));
const assigned=await first.evaluate(el=>{const c=getComputedStyle(el);return {tracks:c.gridTemplateRows.split(' ').length,children:[...el.children].map(x=>[x.dataset.drag,getComputedStyle(x).gridColumnEnd,getComputedStyle(x).gridRowEnd])};});
assert.equal(assigned.tracks,6,JSON.stringify(assigned));assert.equal(assigned.children.filter(x=>x[0].startsWith('app_')).length,8);
assert.equal(await p.locator('.desktop-grid [data-drag="app_theme_studio"]').count(),1);
assert.equal(await p.locator('.desktop-grid [data-drag="app_beauty"]').count(),0);
// Sample only the actual existing Reading bookshelf glyph; no hand-painted or user artwork.
const raw=await p.evaluate(async()=>{
 const source=new DOMParser().parseFromString(await (await fetch('/library/library.html')).text(),'text/html').querySelector('[data-route="shelf"] svg');
 source.setAttribute('xmlns','http://www.w3.org/2000/svg');source.setAttribute('width','48');source.setAttribute('height','48');source.setAttribute('fill','none');source.setAttribute('stroke','#656565');source.setAttribute('stroke-width','1.2');source.setAttribute('stroke-linejoin','round');
 const image=new Image();image.src='data:image/svg+xml,'+encodeURIComponent(new XMLSerializer().serializeToString(source));await image.decode();
 const c=document.createElement('canvas');c.width=80;c.height=64;const x=c.getContext('2d');x.globalAlpha=.69;x.drawImage(image,16,8,48,48);return c.toDataURL('image/png').split(',')[1];
});
if(process.env.CAPTURE)await p.screenshot({path:process.env.CAPTURE+'-desktop.png',scale:'css'});
const input=name=>({name,mimeType:'image/png',buffer:Buffer.from(raw,'base64')});
const settings='/settings/settings.html?page=05&sub=icon-manager&workbench=1';
await to(p,settings);
const panel=p.locator('#iconsPage.active'),dialog=p.locator('#desktopIconGlass.open'),apply=panel.locator('[data-mao-icon-apply]'),files=panel.locator('[data-mao-icon-files]'),feedback=panel.locator('[data-mao-icon-feedback]');
await panel.waitFor();
assert.equal(await panel.locator('.mao-icon-shape-line').count(),0);
assert.equal(await panel.locator('select').count(),0);
if(process.env.CAPTURE){await p.waitForTimeout(850);await p.screenshot({path:process.env.CAPTURE+'-archive.png',scale:'css'});}
const chooseShape=async(which)=>{await dialog.waitFor();await dialog.locator('[data-shape-option="'+which+'"]').tap();assert.equal(await dialog.locator('img').getAttribute('data-shape'),which);await dialog.locator('[data-icon-glass-save]').tap();await dialog.waitFor({state:'hidden'});};
const start=async(app)=>{await files.setInputFiles(input(app+'.png'));await apply.filter({hasText:'应用 1 项'}).waitFor();await panel.getByRole('button',{name:'调整本批图标轮廓'}).tap();};
const shape=async(app,which)=>{await start(app);await chooseShape(which);await apply.tap();await feedback.filter({hasText:'已应用 1 项'}).waitFor();};
const pick=async()=>{const e=p.waitForEvent('filechooser');await panel.locator('[data-icon-item="钱包"]').tap();const file=await e;await file.setFiles(input('book.png'));await dialog.waitFor();};
await pick();
assert.deepEqual(await p.evaluate(()=>MAOMAOWallpaperStore.getDesktopIcon('home_icon_img_app_wallet')),{dataUrl:'',shape:''});
await dialog.locator('[data-shape-option="original"]').tap();
for(const w of [360,375,390,393,412,430,600,768]){
  await p.setViewportSize({width:w,height:844});
  const box=await dialog.evaluate(d=>{const r=d.querySelector('.glass-panel').getBoundingClientRect();return {x:r.x,right:r.right,top:r.top,bottom:r.bottom,children:[...d.querySelectorAll('[data-shape-option]')].map(x=>x.getBoundingClientRect().height)};});
  assert.ok(box.x>=0&&box.right<=w+1&&box.top>=0&&box.bottom<=845&&box.children.every(h=>h>=44),JSON.stringify(box));
}
await p.setViewportSize({width:390,height:844});

if(process.env.CAPTURE){await p.waitForTimeout(850);
 console.log('GLASS GEOMETRY',await dialog.evaluate(e=>{const rd=x=>{const r=x.getBoundingClientRect(),c=getComputedStyle(x);return {x:r.x,w:r.width,y:r.y,h:r.height,op:c.opacity,padding:c.padding,display:c.display,justify:c.justifyContent,position:c.position,blur:c.backdropFilter};};return {shell:rd(e),panel:rd(e.querySelector('.glass-panel')),list:rd(e.getRootNode().getElementById('iconsPage')),viewport:[innerWidth,innerHeight,scrollX,scrollY,visualViewport?.offsetLeft]};}));
 await p.screenshot({path:process.env.CAPTURE+'-review.png',scale:'css'});}
await p.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
assert.deepEqual(await p.evaluate(()=>MAOMAOWallpaperStore.getDesktopIcon('home_icon_img_app_wallet')),{dataUrl:'',shape:''});
await pick();await chooseShape('original');
if(process.env.CAPTURE){
 assert.equal((await p.evaluate(()=>MAOMAOWallpaperStore.getDesktopIcon('home_icon_img_app_wallet'))).shape,'original');
 await to(p,'/index.html');
 await p.waitForFunction(()=>window.MAOMAORefreshCustomIcons);
 const selectedPage=p.locator('.page-dots .dot.active');
 if(await selectedPage.getAttribute('data-page')!=='0')await p.locator('.page-dots .dot[data-page="0"]').tap();
 await p.evaluate(()=>window.MAOMAORefreshCustomIcons());
 await p.waitForFunction(()=>document.querySelector('[data-drag="app_wallet"] .app-icon')?.dataset.maoIconShape==='original');
 assert.equal(await p.locator('.desktop-grid .app-icon[data-mao-icon-shape]').count(),1);
 await p.waitForFunction(()=>{
   const e=document.querySelector('[data-drag="app_wallet"] .app-icon'),c=getComputedStyle(e);
   return c.backgroundColor==='rgba(0, 0, 0, 0)'&&getComputedStyle(e,'::before').content==='none'&&getComputedStyle(e,'::after').content==='none';
 });
 await p.screenshot({path:process.env.CAPTURE+'-single.png',scale:'css'});
 await to(p,settings);await panel.waitFor();
}
await shape('app_music','circle');await shape('app_theme_studio','heart');await shape('app_theme_store','square');
const edit=panel.locator('[data-icon-item="钱包"] small');
const imageBefore=(await p.evaluate(()=>MAOMAOWallpaperStore.getDesktopIcon('home_icon_img_app_wallet'))).dataUrl;
await edit.tap();await chooseShape('square');await feedback.filter({hasText:'原图未重传'}).waitFor();
assert.deepEqual(await p.evaluate(()=>MAOMAOWallpaperStore.getDesktopIcon('home_icon_img_app_wallet')),{dataUrl:imageBefore,shape:'square'});
await edit.tap();await chooseShape('original');

const mime=await p.evaluate(async()=>{const x=await MAOMAOWallpaperStore.getDesktopIcon('home_icon_img_app_wallet'),im=new Image();im.src=x.dataUrl;await im.decode();const canvas=document.createElement('canvas');canvas.width=im.width;canvas.height=im.height;const c=canvas.getContext('2d');c.drawImage(im,0,0);let b=c.getImageData(0,0,im.width,im.height).data;return {shape:x.shape,mime:x.dataUrl.slice(0,22),alphaCorner:b[3],partial:[...b].some((v,i)=>i%4===3&&v>0&&v<255)};});
assert.deepEqual(mime,{shape:'original',mime:'data:image/png;base64,',alphaCorner:0,partial:true});
await to(p,'/index.html');await p.waitForFunction(()=>document.querySelector('[data-drag="app_wallet"] .app-icon')?.dataset.maoIconShape==='original');
for(const w of [360,375,390,393,412,430,600,768]){
 await p.setViewportSize({width:w,height:844});
 const data=await p.evaluate(()=>['app_wallet','app_music','app_theme_studio','app_theme_store'].map(id=>{const btn=document.querySelector('[data-drag="'+id+'"]'),e=btn.querySelector('.app-icon'),c=getComputedStyle(e),r=btn.getBoundingClientRect();return {shape:e.dataset.maoIconShape,fit:c.backgroundSize,alpha:c.backgroundColor,clip:c.clipPath,radius:c.borderRadius,width:r.width,left:r.left,right:r.right};}));
 assert.deepEqual(data.map(x=>x.shape),['original','circle','heart','square']);
 assert.ok(data.every(x=>x.width>=44&&x.left>=0&&x.right<=w+1),JSON.stringify(data));assert.equal(data[0].fit,'contain');assert.equal(data[0].radius,'0px');assert.equal(data[1].radius,'50%');assert.match(data[2].clip,/polygon/);assert.equal(data[3].radius,'0px');
}
await p.setViewportSize({width:390,height:844});
assert.deepEqual(await first.locator(':scope > [data-drag]').evaluateAll(a=>a.map(x=>x.dataset.drag)),before);
await p.locator('[data-drag="app_theme_studio"]').tap();await p.waitForURL('**/theme-studio/workbench.html**'); // button hit area unchanged
const api='/shared/js/theme-package-desktop-assets.js';if(!await p.evaluate(()=>!!window.MaoThemeDesktopAssets))await p.addScriptTag({url:server.origin+api});
const portable=await p.evaluate(async()=>{const c=await MaoThemeDesktopAssets.capture({wallpaper:false,icons:['app_wallet','app_theme_studio']});if(!c.ok)return c;window.sample=c.value;const a=await MaoThemeDesktopAssets.prepareApply({icons:{items:[{appId:'app_music',image:c.value.parts.icons.items[1].image,shape:'heart'}]}},c.value.assets);if(!a.ok)return a;const commit=await MaoThemeDesktopAssets.commitApply(a.value);if(!commit.ok)return commit;return {ok:true,shapes:c.value.parts.icons.items.map(x=>x.shape)};});
assert.deepEqual(portable,{ok:true,shapes:['original','heart']});
await to(p,'/settings/icon-settings.html');await p.locator('#saveIconPresetBtn').waitFor();
await p.locator('#iconPresetNameInput').fill('轮廓套装实测');await p.locator('#saveIconPresetBtn').click();
await p.locator('.icon-preset-name').filter({hasText:'轮廓套装实测'}).waitFor().catch(async error=>{console.log('PRESET STATUS',await p.locator('#iconPresetFeedback').textContent());throw error;});
const preset=await p.evaluate(async()=>{const p=JSON.parse(localStorage.getItem('home_icon_presets_v1')).find(x=>x.name==='轮廓套装实测');return MAOMAOWallpaperStore.getDesktopIcon('home_icon_preset_img_v1_'+p.id+'_app_wallet');});
assert.equal(preset.shape,'original');assert.equal(preset.dataUrl,imageBefore);
await to(p,'/theme-studio/works.html?workbench=1');await p.waitForFunction(()=>window.MaoThemePackage&&window.__MAO_ACCOUNT_SCOPE__?.ready);
const exported=await p.evaluate(async()=>{const a=await MaoThemePackage.save('轮廓便携实测','global','',['icons'],{iconIds:['app_wallet','app_theme_studio']});if(!a.ok)throw Error(a.error);const ex=await MaoThemePackage.exportFile(a.value.id);if(!ex.ok)throw Error(ex.error);return await ex.value.blob.text();});
assert.match(exported,/"shape":"original"/);assert.match(exported,/"shape":"heart"/);
await to(p,'/settings/backup-center.html');await p.waitForFunction(()=>window.MAOMAOBackupEngine);
const archive=await p.evaluate(async()=>{let file;const create=URL.createObjectURL;URL.createObjectURL=function(b){if(b.type==='application/json')file=b;return create.call(URL,b);};await MAOMAOBackupEngine.exportScope('themes');return file?JSON.parse(await file.text()):null;});
assert.ok(archive?.__backup.complete,JSON.stringify(archive?.__backup));
const row=archive.indexedDB['maomao-media-store'].wallpapers.find(x=>x.__key==='home_icon_img_app_wallet');assert.equal(row.__value.iconShape,'original');
const fresh=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
const restore=await pageFor(owner,fresh);restore.on('dialog',d=>d.accept());await to(restore,'/settings/backup-center.html');await restore.waitForFunction(()=>window.MAOMAOBackupEngine);
await restore.evaluate(x=>MAOMAOBackupEngine.importFile(new File([JSON.stringify(x)],'icons.json',{type:'application/json'}),'themes'),archive);
await restore.waitForFunction(()=>document.querySelector('#toastMsg,#toastBox')?.textContent.includes('导入成功'),null,{polling:100,timeout:18000}).catch(async e=>{console.log('restore terminal',await restore.evaluate(()=>document.querySelector('#toastMsg,#toastBox')?.textContent));throw e;});
await to(restore,'/index.html');await restore.waitForFunction(()=>document.querySelector('[data-drag="app_wallet"] .app-icon')?.dataset.maoIconShape==='original');
assert.equal(await restore.locator('[data-drag="app_music"] .app-icon').getAttribute('data-mao-icon-shape'),'heart');await fresh.close();
const foreign=await pageFor('MAO-BBBBBBBBBBBB');await to(foreign,'/index.html');await foreign.waitForFunction(()=>window.MAOMAOWallpaperStore);assert.deepEqual(await foreign.evaluate(()=>MAOMAOWallpaperStore.getDesktopIcon('home_icon_img_app_wallet')),{dataUrl:'',shape:''});
await to(foreign,'/theme-studio/works.html?workbench=1');await foreign.waitForFunction(()=>window.MaoThemePackage&&window.__MAO_ACCOUNT_SCOPE__?.ready);
const imported=await foreign.evaluate(async(raw)=>{const x=await MaoThemePackage.importFile(new File([raw],'shapes.json',{type:'application/json'}));if(!x.ok)return x;const shape=MaoThemePackage.list().value.find(v=>v.id===x.value.id).parts.icons.items[0].shape;const applied=await MaoThemePackage.apply(x.value.id,'global','',['icons'],{iconIds:['app_wallet']});return {ok:applied.ok,shape,error:applied.error};},exported);
assert.equal(imported.ok,true,imported.error);assert.equal(imported.shape,'original');
await to(foreign,'/index.html');await foreign.waitForFunction(()=>document.querySelector('[data-drag="app_wallet"] .app-icon')?.dataset.maoIconShape==='original');
console.log('PASS real desktop, 8 widths, full default grid and no duplicates, alpha bytes, all four shapes, workbench navigation, portable capture/apply, real theme backup fresh restore, account isolation',apple?'WebKit':'Chromium');
}finally{await browser.close();await server.close();}
