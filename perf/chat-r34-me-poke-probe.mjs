// Exact R21 contacts extraction parity; both rendered source versions from local builds.
// No real accounts, providers, network data or formal QA deployment.
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from '../tests/helpers/pwa-built-server.mjs';
const roots=[process.env.BASE,process.env.DIST||'dist'];
assert.ok(roots[0],'Set BASE to built 740 baseline');
const account='MAO-ROOTCONTACT0001',foreign='MAO-OTHERCONTACT0002';
const data=[{id:'r1',name:'苏北川',persona:'合成角色',createdAt:1},{id:'r2',name:'夏景辞',createdAt:1},{id:'r3',name:'Aki',createdAt:1},{id:'r4',name:'123 档案',createdAt:1},{id:'r5',name:'zoe',createdAt:1}];
const groups=[{id:'g1',groupName:'测试群聊',members:[]}];
const prefix=id=>'__mao_account_v1__'+encodeURIComponent(id)+'__';
const widths=[360,390,430,600];


const picData='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function inspect(browser,root,candidate){
 const server=await startPwaBuiltServer({root});
 const engine='webkit',width=390,status='active';
 const ctx=await browser.newContext({...devices['iPhone 13'],viewport:{width,height:844},deviceScaleFactor:1,serviceWorkers:'block',reducedMotion:'reduce'});
 let p,errors=[];
 try{
  await ctx.addInitScript(({account,foreign,data,groups,picData})=>{
   const prefix=id=>'__mao_account_v1__'+encodeURIComponent(id)+'__';
   if(localStorage.getItem('__me_continuity_seed'))return;
   localStorage.setItem('__me_continuity_seed','1');
   localStorage.setItem(prefix(account)+'ai_custom_characters',JSON.stringify(data));
   localStorage.setItem(prefix(account)+'phone_groups',JSON.stringify(groups));
   localStorage.setItem(prefix(account)+'myProfile',JSON.stringify({nickname:'合成用户',wechatId:'@check_01',sign:'薄雾和雪',avatar:picData}));
   localStorage.setItem(prefix(foreign)+'myProfile',JSON.stringify({nickname:'另一账号不应出现',sign:'其他秘密'}));
   localStorage.setItem('myProfile',JSON.stringify({nickname:'裸键不应出现'}));
  },{account,foreign,data,groups,picData});
  await ctx.route('**/*',route=>{
   const url=new URL(route.request().url());if(url.origin!==server.origin)return route.abort();
   if(url.pathname==='/api/accounts/me')return route.fulfill({json:{ok:true,account:{id:account,role:'user',status}}});
   if(url.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false}});
   return route.continue();
  });
  await ctx.route(server.origin+'/chat/**/*.html*',async route=>{
   const response=await route.fetch();
   const tags='<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>';
   const html=(await response.text()).replace(/<head[^>]*>/i,h=>h+tags);
   return route.fulfill({response,body:html});
  });
  p=await ctx.newPage();p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(e.message));

  await p.goto(server.origin+'/chat/v21/home.html');
  await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready&&window.MaoV21Chat?.listContacts);
  const nav=name=>p.locator('.page.active .tabs button').filter({hasText:new RegExp('^'+name+'$')});
  await nav('ME').tap();await p.locator('#p-me.active .me-portrait .name').waitFor();
  await p.waitForFunction(()=>window.MaoChatPoke?.openSettings);
  await p.locator('#p-me.active .timeline>.folder>.folder-head').tap({position:{x:12,y:9}});
  await p.locator('#p-me.active .setting-row').filter({hasText:'我的主页'}).tap();
  await p.locator('#overlay.active [data-identity="self"]').waitFor();
  await p.locator('#overlay.active button').filter({hasText:'CLOSE'}).tap();
  await p.locator('#overlay.active').waitFor({state:'hidden'});
  const gray=p.locator('#p-me.active .setting-row[role=switch][aria-label="灰度滤镜"]');
  await gray.tap();await gray.tap();
  await p.locator('#p-me.active .setting-row').filter({hasText:'拍一拍'}).tap();
  await p.locator('#maoPokeVerb').waitFor({state:'attached'});
  const inspect=()=>p.evaluate(()=>({scope:window.__MAO_ACCOUNT_SCOPE__?.ready,overlay:document.querySelector('#overlay').className,active:document.querySelector('.page.active')?.id,ancestors:[...(()=>{let a=[],e=document.querySelector('#maoPokeVerb');while(e){a.push(e);e=e.parentElement}return a})()].map(e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return {tag:e.tagName,id:e.id,classes:e.className,rect:[r.x,r.y,r.width,r.height],display:s.display,visibility:s.visibility,opacity:s.opacity,position:s.position,appearance:s.webkitAppearance,width:s.width,height:s.height,font:s.fontSize,inert:e.inert,overflow:s.overflow,flex:s.flex,contentVisibility:s.contentVisibility}})}));
  const first=await inspect();await p.waitForTimeout(600);const settled=await inspect();
  const visible=await p.locator('#maoPokeVerb').isVisible();
  console.log('ME_POKE_DIAG '+JSON.stringify({candidate,visible,first,settled,errors}));
  if(visible){await p.locator('#maoPokeVerb').selectOption('poke');console.log('ME_POKE_SELECT '+candidate+' '+await p.locator('#maoPokeVerb').inputValue());return;}
  if(candidate){
   const styles={minSize:'#overlayContent #maoPokeVerb{display:inline-block!important;min-width:92px!important;min-height:28px!important;flex-shrink:0!important}',native:'#overlayContent #maoPokeVerb{-webkit-appearance:menulist!important;appearance:menulist!important;display:inline-block!important}',visibility:'#overlayContent #maoPokeVerb{visibility:visible!important}',label:'#overlayContent:has(#maoPokeVerb) .setting-row{display:flex!important;align-items:center!important}',forceOverlay:'#overlay.active{visibility:visible!important;opacity:1!important}'};
   for(const [name,content] of Object.entries(styles)){const sheet=await p.addStyleTag({content});await p.waitForTimeout(80);console.log('ME_POKE_VARIANT '+JSON.stringify({name,visible:await p.locator('#maoPokeVerb').isVisible(),select:(await inspect()).ancestors[0]}));await sheet.evaluate(el=>el.remove());}
  }
 }finally{await ctx.close();await server.close()}
}
const browser=await webkit.launch();try{await inspect(browser,roots[0],false);await inspect(browser,roots[1],true);}finally{await browser.close()}
