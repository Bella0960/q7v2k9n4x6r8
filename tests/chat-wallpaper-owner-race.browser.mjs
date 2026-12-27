// Real app/store, two synthetic accounts with overlapping role IDs, and an
// intentionally suspended read. No remote images, normal user's data or APIs.
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',browser=await (apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH});
const server=await startPwaBuiltServer(),ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block'});
let account='MAO-FIXTUREALPHA0001';
try{
 await ctx.route('**/*',async r=>{
   const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();
   if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});
   if(r.request().resourceType()!=='document')return r.continue();
   const res=await r.fetch(),body=(await res.text()).replace(/<head\b[^>]*>/i,h=>h+'<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/account/account-scope.js?v=2"></script><script src="/shared/js/mao-account-scope.js?mao_rev='+server.release+'"></script>');
   return r.fulfill({response:res,body});
 });
 await ctx.addInitScript(()=>{
   let store;
   Object.defineProperty(window,'MAOMAOWallpaperStore',{configurable:true,get:()=>store,set(v){
     store=v;const get=v.getByKey;v.getByKey=async function(k){
       const value=await get.call(v,k);
       if(k==='chat_bg_A'&&location.search.includes('hold=1')){
         window.__heldImage=value;
         await new Promise(ok=>(window.__unblockReads??=[]).push(ok));
       }
       return value;
     };
   }});
 });
 const page=await ctx.newPage(), errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(10000);
 const url=(id,hold=false)=>server.origin+'/chat/v21/r21.html?chat='+id+'&name='+id+'&type=role'+(hold?'&hold=1':'');
 async function settings(){await page.goto(server.origin+'/settings/settings.html');await page.waitForFunction(id=>window.__MAO_ACCOUNT_SCOPE__?.ready&&window.__MAO_ACCOUNT_SCOPE__.accountId===id&&!!window.MAOMAOWallpaperStore,account);}
 async function seed(colors){
   return page.evaluate(async(colors)=>{
     localStorage.ai_custom_characters=JSON.stringify(['A','B'].map(id=>({id,name:id,createdAt:1})));
     const c=document.createElement('canvas');c.width=48;c.height=64;
     const images={};for(const [id,color] of Object.entries(colors)){
       const g=c.getContext('2d');g.fillStyle=color;g.fillRect(0,0,c.width,c.height);
       images[id]=c.toDataURL('image/png');await MAOMAOWallpaperStore.saveByKey('chat_bg_'+id,images[id]);
     }
     return images;
   },colors);
 }
 await settings();const alpha=await seed({A:'#bd452a',B:'#3686bc'});
 await page.goto(url('A',true));await page.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='A'&&window.__unblockReads?.length>0);
 await page.evaluate(()=>{go('contacts');window.v21OpenConversation('B','role','B');});await page.waitForFunction(img=>window.MaoV21Chat?.current()?.id==='B'&&document.querySelector('#p-chat.active')?.style.backgroundImage.includes(img),alpha.B);
 assert.equal(await page.evaluate(()=>window.__heldImage),alpha.A);
 await page.evaluate(async()=>{window.__unblockReads.splice(0).forEach(ok=>ok());await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
 assert.ok((await page.locator('#p-chat').evaluate(e=>e.style.backgroundImage)).includes(alpha.B));
 assert.ok(!(await page.locator('#p-chat').evaluate(e=>e.style.backgroundImage)).includes(alpha.A));
 account='MAO-FIXTUREBRAVO0002';await settings();
 assert.equal(await page.evaluate(()=>MAOMAOWallpaperStore.getByKey('chat_bg_A')),'','same ID, new account gets no previous image');
 const bravo=await seed({A:'#ad369c',B:'#1b8261'});await page.goto(url('A'));
 await page.waitForFunction(img=>document.querySelector('#p-chat.active')?.style.backgroundImage.includes(img),bravo.A);
 assert.ok(!(await page.locator('#p-chat').evaluate(e=>e.style.backgroundImage)).includes(alpha.A));
 account='MAO-FIXTUREALPHA0001';await settings();await page.goto(url('A'));
 await page.waitForFunction(img=>document.querySelector('#p-chat.active')?.style.backgroundImage.includes(img),alpha.A);
 assert.deepEqual(errors,[]);
 console.log('PASS delayed A read cannot replace B; same role IDs in distinct accounts retain their own exact images; no page errors',apple?'WebKit':'Chromium');
}finally{await ctx.close();await browser.close();await server.close();}
