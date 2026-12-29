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
 const upload=async(f,width)=>{await file.setInputFiles(f);await row(f.name).locator('[data-font-select][aria-pressed=true]').waitFor();await waitWidth(width);return active();};
 const choose=async(f,width)=>{await row(f.name).locator('[data-font-select]').tap();await row(f.name).locator('[aria-pressed=true]').waitFor();await waitWidth(width);};
 const saveSize=async n=>{await open();await panel.locator('#fontSize').fill(String(n));await panel.locator('#fontSize').dispatchEvent('input');assert.equal(await px('#fontsPage.active #fontPreviewEn'),n);await panel.locator('[data-save-close]').tap();assert.equal(await p.evaluate(()=>localStorage.getItem('font_size_global')),String(n));};
 await open();const idA=await upload(fontA,70),idB=await upload(fontB,100);assert.notEqual(idA,idB);
 assert.equal(await panel.locator('[data-uploaded-font]').count(),2);
 if(process.env.FONT_PROOF_DIR){await row(fontB.name).scrollIntoViewIfNeeded();await p.screenshot({path:join(process.env.FONT_PROOF_DIR,engine+'-font-library.png')});}
 await choose(fontA,70);assert.equal(await active(),idA);
 // Simulate the old catalog: font bytes exist but neither new label is cached.
 await p.evaluate(ids=>ids.forEach(id=>localStorage.removeItem('mao_font_list_label_v1_'+id)),[idA,idB]);await p.reload();await row(fontA.name).locator('[aria-pressed=true]').waitFor();await waitWidth(70);
 await panel.locator('#fontRestoreActive').tap();await p.waitForFunction(()=>!localStorage.getItem('active_font_preset_id')&&!document.documentElement.hasAttribute('data-mao-uploaded-font'));
 assert.equal(await panel.locator('[data-uploaded-font]').count(),2);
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
 account='MAO-FONTLIBRARY02';await open();await panel.locator('#uploadedFontLibrary[data-state=ready]').waitFor({state:'attached'});assert.equal(await active(),null);assert.equal(await panel.locator('[data-uploaded-font]').count(),0);assert.equal(await p.evaluate(()=>localStorage.getItem('font_size_global')),null);
 account='MAO-FONTLIBRARY01';await open();await row(fontB.name).waitFor();assert.equal(await active(),idB);assert.deepEqual(errors,[]);
 console.log('PASS',engine,'two independent glyph widths, upload/reopen/switch/default/delete/reupload/corrupt file/account isolation; 12px to 24px actual sizes',JSON.stringify({small,large}));
}finally{await ctx.close();await server.close();await rm(profile,{recursive:true,force:true});}

