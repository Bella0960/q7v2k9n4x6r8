// Audit-only: independent Life Notes have no publish/inspect grant field.
// Store only synthetic fixtures and exercise the existing, separate public-note flow.
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const server=await startPwaBuiltServer(),apple=process.env.ENGINE==='webkit';
const exe=apple?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH;
const browser=await (apple?webkit:chromium).launch(exe?{executablePath:exe}:{});
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'}),net=[];
 const A='MAO-NOTESAAAA0001',B='MAO-NOTESBBBB0002';let identity=A;
 await ctx.route('**/*',async r=>{const u=new URL(r.request().url());
   if(u.origin!==server.origin){net.push(u.origin);return r.abort();}
   if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:identity,role:'user',status:'active'}}});
   if(u.pathname.startsWith('/api/')){net.push(u.pathname);return r.fulfill({status:404,json:{ok:false}});}
   if(u.pathname.endsWith('.html')){
     const resp=await r.fetch();const tags='<meta name="mao-account-id" content="'+identity+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>';
     return r.fulfill({response:resp,body:(await resp.text()).replace(/<head[^>]*>/i,h=>h+tags)});
   }return r.continue();
 });
 const p=await ctx.newPage();p.setDefaultTimeout(15000);const tap=async sel=>{const el=p.locator(sel).first();await el.scrollIntoViewIfNeeded();await el.tap();};
 const card=()=>p.locator('#memoWidget').textContent();
 const never=/独立仓手记|独立仓想法|隐藏日记正文|自己的私人日记|私密角色乙|未经授予的标题/;
 async function select(role,seed=false){
   await p.goto(server.origin+'/inspect-phone/select.html');await p.waitForFunction(id=>window.__MAO_ACCOUNT_SCOPE__?.ready&&window.__MAO_ACCOUNT_SCOPE__.accountId===id,identity);
   if(seed){await p.evaluate(()=>{localStorage.ai_custom_characters=JSON.stringify([{id:'a',name:'同名角色',relationship:'朋友'},{id:'b',name:'同名角色',relationship:'朋友'}]);localStorage.maomao_diary_entries_v1=JSON.stringify([{id:'owner-private',title:'自己的私人日记',content:'不公开个人内容'}]);});await p.reload();}
   await tap('.role[data-id="'+role+'"]');await p.waitForFunction(({id,owner})=>window.MaoInspectLife?.getDefault()?.roleId===id&&MaoInspectLife.getDefault().accountId===owner,{id:role,owner:identity});
 }
 async function grantNotes(){
   await tap('#lock');await tap('[data-action="grant"]');await p.locator('[data-choose=notes]').setChecked(true);await p.locator('[data-choose=chat]').setChecked(true);await tap('[data-action="start"]');
 }
 async function seedIndependent(){
   return p.evaluate(async()=>{const core=MaoInspectLife.getDefault(),svc=core.apps.notes;
     await svc.create({title:'独立仓手记',content:'隐藏日记正文',category:'journal',visibility:'private',hidden:true});
     await svc.create({title:'独立仓想法',content:'未经授予的标题',category:'idea',tags:['公开'],pinned:true,visibility:'public',inspectConsent:true});
     const items=svc.list();if(items.length!==2||items.some(i=>i.ownerAccountId!==core.accountId||i.roleId!==core.roleId))throw Error('bad fixture scope');
     return items.map(i=>({kind:i.category,hasGrant:Object.hasOwn(i,'inspectConsent')||Object.hasOwn(i,'visibility'),pinned:i.pinned}));
   });
 }
 await select('a',true);const persisted=await seedIndependent();assert.ok(persisted.every(i=>!i.hasGrant));assert.ok(persisted.some(i=>i.pinned));
 assert.doesNotMatch(await card(),never);await grantNotes();assert.doesNotMatch(await card(),never);await tap('[data-app="notes"]');
 assert.doesNotMatch(await p.locator('#appBody').innerText(),never);
 await tap('[data-action="newNote"]');await p.locator('#inspectNoteEditForm [name=title]').fill('公开区手写甲');
 await p.locator('#inspectNoteEditForm [name=text]').fill('甲的可见便签正文。');await tap('#inspectNoteEditForm button[type=submit]');await tap('#appHome');
 assert.match(await card(),/公开区手写甲/);assert.doesNotMatch(await card(),never);
 await p.reload();await p.waitForFunction(()=>window.MaoInspectLife?.getDefault()?.roleId==='a');assert.doesNotMatch(await card(),/公开区手写甲/);
 await grantNotes();assert.match(await card(),/公开区手写甲/);assert.doesNotMatch(await card(),never);
 // An unselected app reopens the existing selection page so the grant can be narrowed.
 await tap('[data-app=wallet]');await p.locator('[data-choose=notes]').setChecked(false);await tap('[data-action=start]');
 assert.doesNotMatch(await card(),/公开区手写甲/);assert.doesNotMatch(await card(),never);
 await select('b');await grantNotes();assert.doesNotMatch(await card(),/公开区手写甲/);assert.doesNotMatch(await card(),never);
 // Same origin and same role ID under another authenticated scope.
 identity=B;await select('a',true);await grantNotes();assert.doesNotMatch(await card(),/公开区手写甲/);assert.doesNotMatch(await card(),never);
 assert.equal(await p.evaluate(()=>MaoInspectLife.getDefault().apps.notes.list().length),0);
 assert.equal(net.length,0);console.log(JSON.stringify({engine:apple?'WebKit':'Chromium',independentNotes:2,hasPublicationGrant:false,realPublicFlow:true,refreshRequiresConsent:true,revocation:true,sameNameIsolated:true,changedAccountIsolated:true,outsideOrModelRequests:net.length}));
}finally{await browser.close();await server.close();}
