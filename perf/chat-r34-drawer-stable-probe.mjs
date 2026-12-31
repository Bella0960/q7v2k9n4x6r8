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
const widths=[390];

async function capture(browser,engine,root,width,candidate){
 const server=await startPwaBuiltServer({root});
 const ctx=await browser.newContext({...devices[engine==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width,height:844},deviceScaleFactor:1,serviceWorkers:'block',reducedMotion:'reduce'});
 let p,errors=[], accountStatus='active';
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
   if(url.pathname==='/api/accounts/me')return route.fulfill({json:{ok:true,account:{id:account,role:'user',status:accountStatus}}});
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

  await p.goto(server.origin+'/chat/v21/home.html');
  await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready&&window.MaoV21Chat?.listContacts&&document.querySelectorAll('#p-home.active .conversation').length===6);
  await p.evaluate(async()=>{await document.fonts.ready;window.__mountDocumentToken=1;});
  const beforeHome=await p.screenshot({animations:'disabled',caret:'hide',mask:[p.locator('#mbTime'),p.locator('#mbBar'),p.locator('#lyricFloat')]});
  const contacts=p.locator('#p-home.active .tabs button').filter({hasText:/^CONTACTS$/});
  const t=Date.now();await contacts.tap();
  await p.waitForFunction(()=>document.querySelectorAll('#p-contacts.active [data-v21-contact]').length===6&&document.querySelector('#p-contacts.active')?.inert===false);
  await p.waitForFunction(()=>getComputedStyle(document.querySelector('#p-contacts.active')).opacity==='1');
  await p.locator('#p-contacts.active .contact-head').first().tap({trial:true});
  const enter=Date.now()-t;
  assert.equal(await p.evaluate(()=>window.__mountDocumentToken===1),candidate);
  const names=await p.locator('#p-contacts.active .contact .name').allTextContents();
  assert.deepEqual(names,['Aki','测试群聊','苏北川','夏景辞','zoe','123 档案']);
  const actual=await p.evaluate(()=>[...document.querySelectorAll('#p-contacts.active .rootnav,#p-contacts.active .letter,#p-contacts.active .contact-head,#p-contacts.active .contact-directory')].map(x=>{const r=x.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(v=>Math.round(v*100)/100)}));
  const png=await p.screenshot({animations:'disabled',caret:'hide'});
  const styles=await p.evaluate(()=>Object.fromEntries(['.rootnav','.tabs','.tabs button:nth-child(1)','.tabs button:nth-child(2)','.tabs button:nth-child(3)','.tabs button:nth-child(4)','.rootactions','.rootactions button:nth-child(1)','.rootactions button:nth-child(2)','.folder-head','.folder-title','.folder-title small:last-child','.folder-sign','.contact-head','.contact-head .index','.contact-head .photo','.contact-head .name','.contact-head .mono.muted','.role-label','.fold-glyph','.letter'].map(s=>{let x=document.querySelector('#p-contacts.active '+s),c=getComputedStyle(x);const r=x.getBoundingClientRect();return [s,{text:x.textContent,classes:x.className,rect:[r.x,r.y,r.width,r.height],props:Object.fromEntries(['fontFamily','fontSize','lineHeight','fontWeight','letterSpacing','color','backgroundColor','borderBottomColor','opacity','filter','transform','textDecoration','padding','margin','borderRadius','display','alignItems','justifyContent','position'].map(k=>[k,c[k]]))}]})));

  if(candidate){
   assert.equal(await p.locator('#drawer').evaluate(el=>getComputedStyle(el).visibility),'hidden');
   assert.equal(await p.locator('#drawer').getAttribute('aria-hidden'),'true');
  }
  const back=Date.now();await p.locator('#p-contacts.active .tabs button').filter({hasText:/^CHATS$/}).tap();
  await p.waitForFunction(()=>document.querySelector('#p-home.active')&&document.querySelectorAll('#p-home.active .conversation').length===6&&getComputedStyle(document.querySelector('#p-home.active')).opacity==='1');
  await p.locator('#p-home.active .conversation').first().tap({trial:true});
  const exit=Date.now()-back;
  assert.equal(await p.evaluate(()=>window.__mountDocumentToken===1),candidate);
  let drawer=null,drawerRepeat=null,drawerReopen=null,drawerStyles=null;
  await p.waitForTimeout(900);
  if(width===390){
   if(await p.evaluate(()=>window.__MAO_V21_STATE__?.playing))await p.locator('#musicBar').tap();
   await p.mouse.move(25,160);await p.mouse.down();await p.mouse.move(110,160,{steps:5});await p.mouse.up();
   await p.waitForFunction(()=>document.querySelector('#phone.drawer-open')&&document.querySelector('#drawer').getAttribute('aria-hidden')==='false');
   assert.equal(await p.locator('#drawer').evaluate(el=>getComputedStyle(el).visibility),'visible');
   assert.match(await p.locator('#drawer').evaluate(el=>getComputedStyle(el).backdropFilter||getComputedStyle(el).webkitBackdropFilter),/blur\(26px\)/);
   // Let the original stagger/slide/ripple setup reach a stable frame.
   // The UI's lyric setting is explicitly turned off on both pages.
   await p.locator('#drawer .track-row').tap();await p.locator('#lyricSheet[aria-hidden="false"]').waitFor();
   if(await p.evaluate(()=>window.__MAO_V21_STATE__?.lyricOn))await p.locator('#lsFloatBtn').tap();
   await p.locator('#lyricSheet .ls-close').tap();await p.waitForFunction(()=>document.querySelector('#lyricSheet').getAttribute('aria-hidden')==='true');
   await p.waitForTimeout(1000);
   const shot=()=>p.locator('#drawer').screenshot({animations:'disabled',caret:'hide',mask:[p.locator('#drawerTrackTime'),p.locator('#drawerTrackBar')]});
   drawer=await shot();drawerRepeat=await shot();
   drawerStyles=await p.evaluate(()=>[...document.querySelectorAll('#drawer,#drawer .drawer-scroll,#drawer .drawer-id,#drawer .drawer-signature,#drawer .drawer-wall,#drawer .drawer-music,#drawer .drawer-quick,#drawer .drawer-memo,#drawer .drawer-moments')].map(el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el);return {class:el.className,rect:[r.x,r.y,r.width,r.height],background:s.backgroundColor,opacity:s.opacity,filter:s.backdropFilter,transform:s.transform,visibility:s.visibility,font:s.fontFamily}}));
   await p.mouse.click(385,500);
   await p.waitForFunction(()=>!document.querySelector('#phone.drawer-open'));
   await p.mouse.move(25,160);await p.mouse.down();await p.mouse.move(110,160,{steps:5});await p.mouse.up();await p.waitForFunction(()=>document.querySelector('#phone.drawer-open'));
   await p.waitForTimeout(1000);drawerReopen=await shot();
  }
  assert.deepEqual(errors,[]);
  return {enter,exit,png,beforeHome,actual,styles,drawer,drawerRepeat,drawerReopen,drawerStyles};
 }catch(error){console.error('LOCAL_ROOT_FAIL '+JSON.stringify({engine,root,width,candidate,path:p&&p.url(),reason:error.message.slice(0,350),errors}));throw error}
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
   let sum=0,n=0,tiles={};for(let i=0;i<A.length;i+=4){let max=0;for(let c=0;c<3;c++){const d=Math.abs(A[i+c]-B[i+c]);sum+=d;max=Math.max(max,d)}if(max>8){n++;const col=(i/4)%x.width,row=Math.floor(i/4/x.width),key=Math.floor(col/40)*40+':'+Math.floor(row/40)*40;tiles[key]=(tiles[key]||0)+1;}}
   return {mean:sum/(x.width*x.height*3),fraction:n/(x.width*x.height),width:x.width,height:x.height,tiles:Object.fromEntries(Object.entries(tiles).sort((a,b)=>b[1]-a[1]).slice(0,30))};
  },{a:a.toString('base64'),b:b.toString('base64')});
 }finally{await p.close()}
}

const failures=[];
for(const engine of [chromium]){
 const browser=await engine.launch();
 try{
  for(const width of widths){
    try{
    const before=await capture(browser,engine.name(),roots[0],width,false);
    const after=await capture(browser,engine.name(),roots[1],width,true);
    const contacts=await diffPixels(browser,before.png,after.png),chats=await diffPixels(browser,before.beforeHome,after.beforeHome);
    console.log('LOCAL_ROOT_RESULT '+JSON.stringify({engine:engine.name(),width,before:{enter:before.enter,exit:before.exit},after:{enter:after.enter,exit:after.exit},contacts,chats,geometry:{before:before.actual,after:after.actual}}));
    const styles=Object.entries(before.styles).flatMap(([k,v])=>Object.entries(v.props).filter(([p,val])=>after.styles[k]?.props[p]!==val).map(([p,val])=>[k,p,val,after.styles[k]?.props[p]]));
    const rects=Object.entries(before.styles).filter(([k,v])=>JSON.stringify(v.rect)!==JSON.stringify(after.styles[k]?.rect)).map(([k,v])=>[k,v.rect,after.styles[k]?.rect]);
    console.log('LOCAL_ROOT_STYLE_DIFF '+JSON.stringify({engine:engine.name(),width,styles,rects}));
    assert.deepEqual(after.actual,before.actual,'contact geometry');
    assert.ok(contacts.mean<=.25&&contacts.fraction<=.001,'contact pixels '+JSON.stringify(contacts));
    assert.ok(chats.mean<=.25&&chats.fraction<=.001,'chat pixels '+JSON.stringify(chats));
    if(width===390){const drawer=await diffPixels(browser,before.drawer,after.drawer);console.log('DRAWER_RETURN_PARITY '+JSON.stringify({engine:engine.name(),width,...drawer}));
     console.log('DRAWER_REPEAT '+JSON.stringify({beforeRepeat:await diffPixels(browser,before.drawer,before.drawerRepeat),beforeReopen:await diffPixels(browser,before.drawer,before.drawerReopen),afterRepeat:await diffPixels(browser,after.drawer,after.drawerRepeat),afterReopen:await diffPixels(browser,after.drawer,after.drawerReopen),stylesEqual:JSON.stringify(before.drawerStyles)===JSON.stringify(after.drawerStyles)}));
     assert.deepEqual(after.drawerStyles,before.drawerStyles,'drawer actual geometry/styles');assert.ok(drawer.mean<=.25&&drawer.fraction<=.001,'drawer pixels '+JSON.stringify(drawer));}
    }catch(e){failures.push({engine:engine.name(),width,message:e.message.slice(0,500)});}
  }
 }finally{await browser.close()}
}

assert.deepEqual(failures,[],'All strict parity/security checks must pass');
