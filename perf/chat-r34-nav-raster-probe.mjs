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


const clip={x:0,y:0,width:390,height:55};
async function capture(browser,root,candidate){
 const server=await startPwaBuiltServer({root});
 const engine='chromium',width=390;
 const ctx=await browser.newContext({...devices['Pixel 7'],viewport:{width,height:844},deviceScaleFactor:1,serviceWorkers:'block',reducedMotion:'reduce'});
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


  await p.goto(server.origin+'/chat/v21/home.html');
  await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready&&window.MaoV21Chat?.listContacts&&document.querySelectorAll('#p-home.active .conversation').length===6);
  await p.locator('#p-home.active .tabs button').filter({hasText:/^CONTACTS$/}).tap();
  await p.waitForFunction(()=>document.querySelectorAll('#p-contacts.active .contact').length===6&&getComputedStyle(document.querySelector('#p-contacts.active')).opacity==='1');
  await p.locator('#p-contacts.active .contact-head').first().tap({trial:true});
  const cdp=await ctx.newCDPSession(p);await cdp.send('DOM.enable');await cdp.send('CSS.enable');let latestLayers=[];cdp.on('LayerTree.layerTreeDidChange',e=>{latestLayers=e.layers||[]});await cdp.send('LayerTree.enable');
  async function stable(){await p.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});}
  async function shot(){return await p.screenshot({animations:'disabled',caret:'hide',clip});}
  const first=await shot(); await stable(); const ready=await shot(); await p.waitForTimeout(350);const settled=await shot(),repeat=await shot();
  const {root:dom}=await cdp.send('DOM.getDocument');const nodes=await cdp.send('DOM.querySelectorAll',{nodeId:dom.nodeId,selector:'#p-contacts.active .rootnav button'});
  const fonts=[];for(let nodeId of nodes.nodeIds){fonts.push((await cdp.send('CSS.getPlatformFontsForNode',{nodeId})).fonts)}
  const layers=[];for(const layer of latestLayers){let tag='';if(layer.backendNodeId){try{const nd=(await cdp.send('DOM.describeNode',{backendNodeId:layer.backendNodeId})).node;tag=nd.nodeName+' '+(nd.attributes||[]).slice(0,12).join(' ')}catch{}};let reasons=[];try{reasons=(await cdp.send('LayerTree.compositingReasons',{layerId:layer.layerId})).compositingReasons}catch{};layers.push({tag,draws:layer.drawsContent,width:layer.width,height:layer.height,reasons});}
  const style=await p.evaluate(()=>Object.fromEntries(['html','body','#phone','#pages','#p-contacts','#p-contacts .rootnav','#p-contacts .tabs','#p-contacts .tabs button','#p-contacts .tabs button.active','#p-contacts .rootactions button'].map(sel=>{const el=document.querySelector(sel),s=getComputedStyle(el),r=el.getBoundingClientRect();return [sel,{class:el.className,rect:[r.x,r.y,r.width,r.height],fontStatus:document.fonts.status,props:Object.fromEntries(['fontFamily','fontWeight','fontSize','fontStyle','fontStretch','fontKerning','fontFeatureSettings','fontVariantLigatures','fontOpticalSizing','fontSynthesis','fontVariantNumeric','fontVariantCaps','textRendering','webkitFontSmoothing','textShadow','lineHeight','letterSpacing','transform','willChange','opacity','filter','backdropFilter','contain','isolation','backfaceVisibility','display','position','zIndex','backgroundColor','color','textDecoration','textDecorationThickness','contentVisibility','overflow','perspective','animationName','transitionProperty'].map(k=>[k,s[k]]))}]})));
  // Only ephemeral diagnostic overrides, each removed before the next. This is
  // not a source edit or a changed visual contract.
  const variants={};
  if(candidate){
   const trials={
    navLayer:'#p-contacts .rootnav{transform:translateZ(0)!important}',
    navOpaque:'#p-contacts .rootnav{background:var(--paper)!important}',
    plainPage:'#p-contacts.active{transform:none!important;will-change:auto!important}',
    pageLayer:'#p-contacts.active{transform:translateZ(0)!important}',
    antialiased:'#p-contacts .rootnav,#p-contacts .rootnav *{-webkit-font-smoothing:antialiased!important}',
    autoAA:'#p-contacts .rootnav,#p-contacts .rootnav *{-webkit-font-smoothing:auto!important}',
    noKerning:'#p-contacts .rootnav button{font-kerning:none!important}',
    geometric:'#p-contacts .rootnav button{text-rendering:geometricPrecision!important}',
    noSideBackdrop:'#drawer{backdrop-filter:none!important;-webkit-backdrop-filter:none!important}',
    noDrawerLayer:'#drawer{visibility:hidden!important}',
    rootContain:'#p-contacts .rootnav{contain:paint!important}',
    navNoTransform:'#p-contacts .rootnav,#p-contacts .rootnav button{transform:none!important}',
   };
   for(const [name,content] of Object.entries(trials)){
    const sheet=await p.addStyleTag({content});await stable();variants[name]=await shot();await sheet.evaluate(el=>el.remove());await stable();
   }
  }
  // Same browser context, same origin, same URL repeated navigation controls.
  await p.reload();await p.waitForFunction(()=>document.querySelectorAll('#p-contacts.active .contact').length===6&&getComputedStyle(document.querySelector('#p-contacts.active')).opacity==='1');
  await stable();await p.waitForTimeout(350);const reloaded=await shot();
  assert.deepEqual(errors,[]);
  return {first,ready,settled,repeat,reloaded,fonts,style,variants,layers};
 }finally{await ctx.close();await server.close()}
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


const browser=await chromium.launch();
try{
 const a=await capture(browser,roots[0],false),b=await capture(browser,roots[1],true);
 const checks={beforeFontReady:await diffPixels(browser,a.first,a.ready),beforeRepeat:await diffPixels(browser,a.settled,a.repeat),beforeReload:await diffPixels(browser,a.settled,a.reloaded),afterFontReady:await diffPixels(browser,b.first,b.ready),afterRepeat:await diffPixels(browser,b.settled,b.repeat),afterReload:await diffPixels(browser,b.settled,b.reloaded),crossFirst:await diffPixels(browser,a.first,b.first),crossReady:await diffPixels(browser,a.ready,b.ready),crossSettled:await diffPixels(browser,a.settled,b.settled)};
 const variants={};for(const [name,png] of Object.entries(b.variants))variants[name]=await diffPixels(browser,a.settled,png);
 console.log('NAV_DIFF '+JSON.stringify({checks,variants}));
 console.log('NAV_ACTUAL_FONTS '+JSON.stringify({before:a.fonts,after:b.fonts}));
 const styles=[];for(const [sel,v] of Object.entries(a.style)){if(JSON.stringify(v.rect)!==JSON.stringify(b.style[sel]?.rect))styles.push([sel,'rect',v.rect,b.style[sel]?.rect]);for(const [key,val] of Object.entries(v.props)){if(val!==b.style[sel]?.props[key])styles.push([sel,key,val,b.style[sel]?.props[key]])}}
 console.log('NAV_ACTUAL_STYLES '+JSON.stringify(styles));
 console.log('NAV_LAYERS '+JSON.stringify({before:a.layers,after:b.layers}));
 console.log('NAV_BEFORE_PNG '+a.settled.toString('base64'));
 console.log('NAV_AFTER_PNG '+b.settled.toString('base64'));
}catch(e){console.error(e);throw e}finally{await browser.close()}
