// Exact R21 contacts extraction parity; both rendered source versions from local builds.
// No real accounts, providers, network data or formal QA deployment.
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from '../tests/helpers/pwa-built-server.mjs';
const roots=[process.env.BASE,process.env.DIST||'dist'];
assert.ok(roots[0],'Set BASE to built baseline');
const account='MAO-ROOTCONTACT0001',foreign='MAO-OTHERCONTACT0002';
const data=[{id:'r1',name:'苏北川',persona:'合成角色',createdAt:1},{id:'r2',name:'夏景辞',createdAt:1},{id:'r3',name:'Aki',createdAt:1},{id:'r4',name:'123 档案',createdAt:1},{id:'r5',name:'zoe',createdAt:1}];
const groups=[{id:'g1',groupName:'测试群聊',members:[]}];
const prefix=id=>'__mao_account_v1__'+encodeURIComponent(id)+'__';
const widths=[360,390,430,600];
async function capture(browser,engine,root,width){
 const server=await startPwaBuiltServer({root});
 const ctx=await browser.newContext({...devices[engine==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width,height:844},deviceScaleFactor:1,serviceWorkers:'block',reducedMotion:'reduce'});
 let p,errors=[];
 try{
  await ctx.addInitScript(({account,foreign,data,groups})=>{
   const prefix=id=>'__mao_account_v1__'+encodeURIComponent(id)+'__';
   if(localStorage.getItem('__extract_probe_seeded'))return;
   localStorage.setItem('__extract_probe_seeded','1');
   localStorage.setItem(prefix(account)+'ai_custom_characters',JSON.stringify(data));
   localStorage.setItem(prefix(account)+'phone_groups',JSON.stringify(groups));
   localStorage.setItem(prefix(account)+'myProfile',JSON.stringify({nickname:'合成用户'}));
   localStorage.setItem(prefix(foreign)+'ai_custom_characters',JSON.stringify([{id:'foreign',name:'另一账号不应出现'}]));
   localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'raw',name:'裸键不应出现'}]));
  },{account,foreign,data,groups});
  await ctx.route('**/*',route=>{
   const url=new URL(route.request().url());if(url.origin!==server.origin)return route.abort();
   if(url.pathname==='/api/accounts/me')return route.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});
   if(url.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false}});
   return route.continue();
  });
  await ctx.route(server.origin+'/chat/**/*.html*',async route=>{
   const response=await route.fetch();
   const tags='<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>';
   const html=(await response.text()).replace(/<head[^>]*>/i,h=>h+tags);
   return route.fulfill({response,body:html});
  });
  p=await ctx.newPage();p.setDefaultTimeout(20000);p.on('pageerror',e=>errors.push(e.message));
  await p.goto(server.origin+'/chat/v21/r21.html?page=contacts');
  await p.waitForFunction(({account,n})=>window.__MAO_ACCOUNT_SCOPE__?.ready===true&&window.__MAO_ACCOUNT_SCOPE__.accountId===account&&document.querySelectorAll('#p-contacts.active [data-v21-contact]').length===n,{account,n:data.length+groups.length});
  await p.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))});
  const info=await p.evaluate(()=>{
   const root=document.querySelector('#p-contacts.active'),names=[...root.querySelectorAll('.contact .name')].map(x=>x.textContent);
   const geometry=[...root.querySelectorAll('.rootnav,.letter,.contact-head,.contact-directory')].map(x=>{const r=x.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(v=>Math.round(v*100)/100)});
   return {names,letters:[...root.querySelectorAll('.letter')].map(x=>x.textContent),markup:root.innerHTML,geometry};
  });
  assert.deepEqual(info.letters,['A','C','S','X','Z','#']);
  assert.deepEqual(info.names,['Aki','测试群聊','苏北川','夏景辞','zoe','123 档案']);
  const png=await p.screenshot({animations:'disabled',caret:'hide'});
  // Verify the *actual* extracted controller still drives the signed visible labels, drawers and profile/send actions.
  const row=p.locator('#p-contacts [data-v21-contact="r3"]');
  const label=row.locator('.role-label');assert.equal(await label.innerText(),'FRIEND');
  await label.tap();assert.match(await label.innerText(),/好友/);
  await row.locator('.contact-head').tap();
  assert.equal(await row.locator('.contact-head').getAttribute('aria-expanded'),'true');
  await row.locator('[data-v21-action="profile"]').tap();
  await p.locator('#overlay.active').waitFor();
  assert.match(await p.locator('#overlayContent').innerText(),/Aki/);
  await p.locator('#overlayContent button').filter({hasText:'CLOSE'}).tap();
  await p.locator('#overlay.active').waitFor({state:'hidden'});
  if(!(await row.locator('.contact-head').getAttribute('aria-expanded')==='true'))await row.locator('.contact-head').tap();
  await row.locator('[data-v21-action="chat"]').tap();
  await p.waitForFunction(()=>document.querySelector('#p-chat.active')&&window.MaoV21Chat?.current()?.id==='r3');
  await p.locator('#p-chat.active .chat-head > button').first().tap();
  await p.waitForFunction(()=>document.querySelector('#p-contacts.active')&&document.querySelectorAll('#p-contacts [data-v21-contact]').length===6);
  if(width===390){
   await ctx.setOffline(true);
   await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready===false&&document.body.inert);
   assert.deepEqual(await p.evaluate(()=>{
    const readBlocked=localStorage.getItem('ai_custom_characters')===null&&localStorage.length===0;
    let writeBlocked=false;try{localStorage.setItem('__extraction_guard_probe','x')}catch{writeBlocked=true}
    return {readBlocked,writeBlocked};
   }),{readBlocked:true,writeBlocked:true});
   await ctx.setOffline(false);
   await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready===true&&!document.body.inert);
   assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('ai_custom_characters')||'[]').length),data.length);
   assert.equal(await p.evaluate(()=>localStorage.getItem('__extraction_guard_probe')),null);
  }
  assert.deepEqual(errors,[]);
  return {info,png};
 }catch(error){console.error('EXTRACTION_FAIL '+JSON.stringify({engine,root,width,path:p&&new URL(p.url()).pathname,reason:error.message.slice(0,350),errors}));throw error}
 finally{await ctx.close();await server.close()}
}
async function diffPixels(browser,a,b){
 const p=await browser.newPage();
 try{
  return await p.evaluate(async({a,b})=>{
   const load=src=>new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=reject;image.src='data:image/png;base64,'+src});
   const [x,y]=await Promise.all([load(a),load(b)]);
   if(x.width!==y.width||x.height!==y.height)throw Error('screenshot dimensions differ');
   const canvas=document.createElement('canvas');canvas.width=x.width;canvas.height=x.height;const g=canvas.getContext('2d');
   g.drawImage(x,0,0);const A=g.getImageData(0,0,x.width,x.height).data;g.clearRect(0,0,x.width,x.height);
   g.drawImage(y,0,0);const B=g.getImageData(0,0,y.width,y.height).data;
   let sum=0,n=0;for(let i=0;i<A.length;i+=4){let max=0;for(let c=0;c<3;c++){const d=Math.abs(A[i+c]-B[i+c]);sum+=d;max=Math.max(max,d)}if(max>8)n++}
   return {mean:sum/(x.width*x.height*3),fraction:n/(x.width*x.height),width:x.width,height:x.height};
  },{a:a.toString('base64'),b:b.toString('base64')});
 }finally{await p.close()}
}
for(const engine of [chromium,webkit]){
 const browser=await engine.launch();
 try{
  for(const width of widths){
   const [before,after]=[await capture(browser,engine.name(),roots[0],width),await capture(browser,engine.name(),roots[1],width)];
   assert.deepEqual(after.info,before.info,'actual signed root panel DOM + geometry unchanged');
   const difference=await diffPixels(browser,before.png,after.png);
   assert.ok(difference.mean<=.25&&difference.fraction<=.001,JSON.stringify(difference));
   console.log('CONTACT_EXTRACTION_PARITY '+JSON.stringify({engine:engine.name(),width,...difference,scope:'regular account',behavior:true}));
  }
 }finally{await browser.close()}
}
