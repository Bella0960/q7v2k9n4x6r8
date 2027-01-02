import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

const apple=process.env.ENGINE==='webkit',engine=apple?'webkit':'chromium';
const profile=await mkdtemp(join(tmpdir(),'mao-font-library-')), server=await startPwaBuiltServer();
const ctx=await (apple?webkit:chromium).launchPersistentContext(profile,{...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce',executablePath:apple?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH});
const original=readFileSync(new URL('./font-save-reload.browser.mjs',import.meta.url),'utf8').match(/buffer:Buffer\.from\('([^']+)'/)[1];
// Two original synthetic triangle fonts, not third-party assets: 700 vs
// 1000 units advance for A; FontTools rewrote hmtx/name/checksums in B.
const fontA={name:'原创甲.ttf',mimeType:'font/ttf',buffer:Buffer.from(original,'base64')};
const fontB={name:'原创乙.ttf',mimeType:'font/ttf',buffer:Buffer.from('AAEAAAAKAIAAAwAgT1MvMkUhRJkAAAEoAAAAYGNtYXAADACUAAABkAAAADRnbHlmGN8uDwAAAcwAAAAYaGVhZDBtWb4AAACsAAAANmhoZWEF3gJbAAAA5AAAACRobXR4BqQAZAAAAYgAAAAIbG9jYQAMAAAAAAHEAAAABm1heHAABAAFAAABCAAAACBuYW1l13P4pwAAAeQAAAEacG9zdAAoAAAAAAMAAAAAJgABAAAAAQAAwEkKoV8PPPUAAwPoAAAAAOdNixEAAAAA502LEQBkAAACWAK8AAAAAwACAAAAAAAAAAEAAAMg/zgAAAK8AGQAZAJYAAEAAAAAAAAAAAAAAAAAAAACAAEAAAACAAMAAQAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAwK8AZAABQAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAPz8/PwAAAEEAQQMg/zgAAAMgAMgAAAAAAAAAAAAAAAAAAAAgAAACvAAAA+gAZAAAAAIAAAADAAAAFAADAAEAAAAUAAQAIAAAAAQABAABAAAAQf//AAAAQf///8AAAQAAAAAAAAAAAAwAAAABAGQAAAJYArwAAgAAMxMTZPr6Arz9RAAAAAoAfgABAAAAAAABAAoAAAABAAAAAAACAAcACgABAAAAAAADABEAEQABAAAAAAAEABIAIgABAAAAAAAGABEAEQADAAEECQABABQANAADAAEECQACAA4ASAADAAEECQADACIAVgADAAEECQAEACQAeAADAAEECQAGACIAVkF1ZGl0IFdpZGVSZWd1bGFyQXVkaXRXaWRlLVJlZ3VsYXJBdWRpdCBXaWRlIFJlZ3VsYXIAQQB1AGQAaQB0ACAAVwBpAGQAZQBSAGUAZwB1AGwAYQByAEEAdQBkAGkAdABXAGkAZABlAC0AUgBlAGcAdQBsAGEAcgBBAHUAZABpAHQAIABXAGkAZABlACAAUgBlAGcAdQBsAGEAcgAAAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAACQAAA==','base64')};
let account='MAO-FONTLIBRARY01';const base=server.origin, path='/settings/settings.html?page=05&sub=font-manager';
try{
 await ctx.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==base)return r.abort();
  if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});
  if(r.request().resourceType()!=='document')return r.continue();
  const res=await r.fetch();return r.fulfill({response:res,body:(await res.text()).replace(/<head\b[^>]*>/i,h=>h+'<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js?v=4" data-mao-account-scope></script>')});});
 const p=await ctx.newPage();p.setDefaultTimeout(12000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
 const go=route=>p.goto(base+route,{waitUntil:'load'}),panel=p.locator('#fontsPage.active'),file=panel.locator('#fontFile'),row=name=>panel.locator('[data-uploaded-font]').filter({hasText:name}),active=()=>p.evaluate(()=>localStorage.getItem('active_font_preset_id'));
 const px=async sel=>p.locator(sel).first().evaluate(e=>parseFloat(getComputedStyle(e).fontSize));
 const waitWidth=expected=>p.waitForFunction(expected=>{const c=document.createElement('canvas').getContext('2d');c.font='100px MAOMAOUserFont';return Array.from(document.fonts).some(f=>f.family.includes('MAOMAOUserFont')&&f.status==='loaded')&&Math.abs(c.measureText('A').width-expected)<1;},expected);
 const open=async()=>{await go(path);await panel.waitFor();};
 const upload=async(f,width)=>{await file.setInputFiles(f);await row(f.name).locator('[data-font-select][aria-pressed=true]').waitFor();await waitWidth(width);await p.waitForFunction(()=>!!localStorage.getItem('active_font_preset_id'));return active();};
 const choose=async(f,width)=>{await row(f.name).locator('[data-font-select]').tap();await row(f.name).locator('[aria-pressed=true]').waitFor();await waitWidth(width);};
 const saveSize=async n=>{await open();await panel.locator('#fontSize').fill(String(n));await panel.locator('#fontSize').dispatchEvent('input');for(let i=0;;i++){if(Math.abs(await px('#fontsPage.active #fontPreviewEn')-n)<0.01)break;if(i>=240)throw Error('font preview did not reach '+n+'px');await p.waitForTimeout(50);}assert.equal(await px('#fontsPage.active #fontPreviewEn'),n);await panel.locator('[data-save-close]').tap();await p.waitForFunction(n=>localStorage.getItem('font_size_global')===String(n),n);assert.equal(await p.evaluate(()=>localStorage.getItem('font_size_global')),String(n));};
 await open();const idA=await upload(fontA,70),idB=await upload(fontB,100);assert.notEqual(idA,idB);
 assert.equal(await panel.locator('[data-uploaded-font]').count(),2);
 if(process.env.FONT_PROOF_DIR){await row(fontB.name).scrollIntoViewIfNeeded();await p.screenshot({path:join(process.env.FONT_PROOF_DIR,engine+'-font-library.png')});}
 await choose(fontA,70);assert.equal(await active(),idA);
 // Simulate the old catalog: font bytes exist but neither new label is cached.
 await p.evaluate(ids=>ids.forEach(id=>localStorage.removeItem('mao_font_list_label_v1_'+id)),[idA,idB]);await p.reload();await row(fontA.name).locator('[aria-pressed=true]').waitFor();await waitWidth(70);
 await panel.locator('#fontRestoreActive').tap();await p.waitForFunction(()=>!localStorage.getItem('active_font_preset_id')&&!document.documentElement.hasAttribute('data-mao-uploaded-font'));
 assert.equal(await panel.locator('[data-uploaded-font]').count(),2);
 await panel.locator('#fontFileName').filter({hasText:'已存 2 个字体'}).waitFor();
 await choose(fontB,100);await row(fontA.name).locator('[data-font-delete]').tap();await row(fontA.name).waitFor({state:'detached'});assert.equal(await active(),idB);await waitWidth(100);
 await upload(fontA,70);
 await file.setInputFiles({name:'坏字体.ttf',mimeType:'font/ttf',buffer:Buffer.from('broken')});await p.getByText(/无法解析/).last().waitFor();
 assert.equal(await panel.locator('[data-uploaded-font]').count(),2);await waitWidth(70);
 // A storage failure while removing the active font must preserve both its selection and bytes.
 const beforeFailure=await active();await p.evaluate(()=>{const old=IDBObjectStore.prototype.delete;IDBObjectStore.prototype.delete=function(id){const result=old.call(this,id);if(this.name==='presets'){IDBObjectStore.prototype.delete=old;this.transaction.abort();}return result;};});
 await row(fontA.name).locator('[data-font-delete]').tap();await p.getByText('操作未完成，原字体设置已保留').last().waitFor();assert.equal(await active(),beforeFailure);assert.equal(await panel.locator('[data-uploaded-font]').count(),2);await waitWidth(70);
 await row(fontA.name).locator('[data-font-delete]').tap();await row(fontA.name).waitFor({state:'detached'});assert.equal(await active(),null);assert.equal(await panel.locator('[data-uploaded-font]').count(),1);
 await open();await row(fontB.name).waitFor();await choose(fontB,100);
 await p.evaluate(()=>{localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'font-A',name:'字号角色',createdAt:1}]));localStorage.setItem('chat_history_font-A',JSON.stringify([{id:'font-probe',role:'assistant',type:'text',text:'字号验收',time:1700000000000}]));});
 async function measures(n){
  await saveSize(n);await go('/index.html');const desktop=await px('.app-tile .app-name');
  await go('/settings/settings.html');const settings=await px('.lp-hero');
  await open();const shadow=await px('#fontsPage.active .subhero h2');
  await go('/chat/v21/r21.html?chat=font-A&type=role');const chat=await px('#p-chat.active .msg-body');
  await go('/library/library.html');const shelf=await px('#shelfView .page-title'),responsive=await px('.hero-title');
  const reader=await p.evaluate(()=>{const el=document.createElement('section');el.className='reader-content';el.innerHTML='<p>示例</p>';el.style.setProperty('--reader-fs','19px');document.body.append(el);const size=getComputedStyle(el.firstChild).fontSize;el.remove();return size;});
  assert.equal(reader,'19px');return {desktop,settings,shadow,chat,shelf,responsive};
 }
 const small=await measures(12),large=await measures(24);
 for(const key of Object.keys(small))assert.ok(large[key]/small[key]>1.85 && large[key]/small[key]<2.15,JSON.stringify({key,small,large}));
 await open();await row(fontB.name).waitFor();assert.equal(await active(),idB);
 for(const w of [360,390,411,600]){await p.setViewportSize({width:w,height:844});const bounds=await panel.evaluate(el=>({client:el.clientWidth,scroll:el.scrollWidth}));assert.ok(bounds.scroll<=bounds.client+1,JSON.stringify({w,bounds}));}
 // Real narrow-mobile layout matrix: the selected long name must ellipsize
 // independently of its state label; the X and SAVE stay fully reachable.
 await open();
 const longName='我喜欢的很长很长的中文测试字体名字用来验证名称不会把删除和使用状态挤走.ttf';
 const veryLong={...fontA,name:longName};await upload(veryLong,70);
 const layoutRows=[];
 for(const n of [14,12,18,24]){
  await saveSize(n);await open();await row(longName).locator('[aria-pressed=true]').waitFor();
  for(const width of [360,390,430,600]){
   await p.setViewportSize({width,height:width>=600?960:844});
   await row(longName).scrollIntoViewIfNeeded();
   const summary=await panel.evaluate((el,longName)=>{
    const rect=e=>{let r=e.getBoundingClientRect();return {left:r.left,right:r.right,width:r.width,height:r.height};};
    const selected=el.querySelector('[data-font-select][aria-pressed=true]'),mark=selected.querySelector('small'),name=selected.firstElementChild,x=selected.parentNode.querySelector('[data-font-delete]'),sd=el.querySelector('[data-save-close]');
    const b=rect(selected),mr=rect(mark),nr=rect(name),xr=rect(x),ad=rect(el.querySelector('#fontUploadButton')),sv=rect(sd),hr=rect(el.querySelector('[data-close]'));
    const within=r=>r.left>=-1&&r.right<=innerWidth+1&&r.width>0;
    return {width:innerWidth,overflow:Math.max(document.documentElement.scrollWidth-innerWidth,el.scrollWidth-el.clientWidth),
        current:!!mark&&selected.title===longName,selectedWithin:within(b)&&within(mr)&&within(nr)&&within(xr),separate:nr.right<=mr.left+1&&mr.right<=xr.left+1,xSize:xr.width>=43&&xr.height>=43,actions:within(ad)&&within(sv)&&within(hr),longEllipsis:getComputedStyle(name).textOverflow==='ellipsis'&&name.scrollWidth>=name.clientWidth};
   },longName);
   for(const key of ['current','selectedWithin','separate','xSize','actions','longEllipsis'])assert.ok(summary[key],JSON.stringify({n,width,key,summary}));
   assert.ok(summary.overflow<=1,JSON.stringify({n,width,summary}));
   if(process.env.FONT_PROOF_DIR && (n===14||n===24)&&width===390){
     await p.locator('[data-v9-page="05"] #toast.show').waitFor({state:'hidden'});
     await p.screenshot({path:join(process.env.FONT_PROOF_DIR,engine+'-library-'+n+'.png')});
   }
   layoutRows.push([n,width,summary.overflow]);
  }
  await go('/settings/settings.html');await p.locator('.lp-hero').waitFor();
  for(const width of [360,390,430,600]){
   await p.setViewportSize({width,height:width>=600?960:844});
   const metrics=await p.evaluate(()=>{
     const root=document.querySelector('#launchpad'),rr=e=>e.getBoundingClientRect(),items=[...root.querySelectorAll('.lp-item')];
     return {count:items.length,overflow:Math.max(root.scrollWidth-root.clientWidth,document.documentElement.scrollWidth-innerWidth),
       collision:items.filter(el=>{const l=rr(el.querySelector('.lp-name')),r=rr(el.querySelector('.lp-en')),num=rr(el.querySelector('.lp-num')),row=rr(el);return l.right>r.left+1||num.right>l.left+1||r.right>row.right+1||l.bottom>row.bottom+1;}).map(el=>el.dataset.idx)};
   });
   assert.ok(metrics.count>=12&&metrics.overflow<=1&&!metrics.collision.length,JSON.stringify({n,width,metrics}));
   if(process.env.FONT_PROOF_DIR&&(n===14||n===24)&&width===390)await p.screenshot({path:join(process.env.FONT_PROOF_DIR,engine+'-settings-'+n+'.png')});
  }
 }
 console.log('LAYOUT',JSON.stringify(layoutRows));
 await open();await row(longName).locator('[data-font-delete]').tap();await row(longName).waitFor({state:'detached'});await choose(fontB,100);
 account='MAO-FONTLIBRARY02';await open();await panel.locator('#uploadedFontLibrary[data-state=ready]').waitFor({state:'attached'});assert.equal(await active(),null);assert.equal(await panel.locator('[data-uploaded-font]').count(),0);assert.equal(await p.evaluate(()=>localStorage.getItem('font_size_global')),null);
 account='MAO-FONTLIBRARY01';await open();await row(fontB.name).waitFor();assert.equal(await active(),idB);assert.deepEqual(errors,[]);
  // Forced localStorage refusal after IDB commit restores the complete file.
 await p.evaluate(()=>{const old=Storage.prototype.removeItem;window.__refused=false;Storage.prototype.removeItem=function(key){if(String(key).endsWith('active_font_preset_id')){Storage.prototype.removeItem=old;window.__refused=true;throw new DOMException('fixture quota','QuotaExceededError');}return old.call(this,key);};});
 await row(fontB.name).locator('[data-font-delete]').tap();
 await p.waitForFunction(()=>window.__refused===true);await p.getByText('操作未完成，原字体设置已保留').last().waitFor();assert.equal(await active(),idB);await open();await row(fontB.name).waitFor();await waitWidth(100);
 // Seed an independently selected face on B, then force the real per-document
 // scope invalidation between an A delete request and its transaction receipt.
 account='MAO-FONTLIBRARY02';await open();const otherId=await upload(fontA,70);
 account='MAO-FONTLIBRARY01';await open();await row(fontB.name).waitFor();
 async function lateDelete(abort){
  await p.evaluate(abort=>{const old=IDBObjectStore.prototype.delete;window.__revokedAfterDelete='';IDBObjectStore.prototype.delete=function(id){const request=old.call(this,id);if(this.name==='presets'){
    IDBObjectStore.prototype.delete=old;const tx=this.transaction;
    request.addEventListener('success',()=>{window[Symbol.for('mao.account.scope.runtime.v1')].invalidate();if(abort)tx.abort();});
    tx.addEventListener(abort?'abort':'complete',()=>{window.__revokedAfterDelete=abort?'aborted':'committed';});
  }return request;};},abort);
  await row(fontB.name).locator('[data-font-delete]').tap();await p.waitForFunction(status=>window.__revokedAfterDelete===status,abort?'aborted':'committed');
  assert.equal(await p.evaluate(()=>window.__MAO_ACCOUNT_SCOPE__.ready),false);
  account='MAO-FONTLIBRARY02';await open();await row(fontA.name).waitFor();assert.equal(await active(),otherId);await waitWidth(70);
  account='MAO-FONTLIBRARY01';await open();
  await p.waitForFunction(()=>localStorage.getItem('mao_font_remove_pending_v1')===null);
  await panel.locator('#uploadedFontLibrary[data-state=ready]').waitFor({state:'attached'});
 }
 await lateDelete(true);assert.equal(await active(),idB);await row(fontB.name).waitFor();await waitWidth(100);
 await lateDelete(false);assert.equal(await active(),null);assert.equal(await panel.locator('[data-uploaded-font]').count(),0);

 assert.deepEqual(errors,[]);console.log('PASS',engine,'two independent glyph widths, upload/reopen/switch/default/delete/reupload/corrupt file/account isolation; 12px to 24px actual sizes',JSON.stringify({small,large}));
}finally{await ctx.close();await server.close();await rm(profile,{recursive:true,force:true});}

