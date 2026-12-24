import assert from 'node:assert/strict';
import { chromium,webkit,devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',old=process.env.BASELINE==='1',engine=apple?'webkit':'chromium';
const browser=apple?await webkit.launch():await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
const server=await startPwaBuiltServer();
const account={id:'MAO-SMALLREPAIR0001',role:'user',status:'active'};
const widths=process.env.WIDTHS?process.env.WIDTHS.split(',').map(Number):old?[390]:[360,375,390,393,412,430,600,768];
const logs=[];
async function run(width,fn){
 const height=width>=600?960:844;
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width,height},screen:{width,height},serviceWorkers:'block',reducedMotion:'reduce'});
 // All API traffic is local synthetic state; no model or outside requests.
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account}});if(u.pathname.startsWith('/api/'))return r.fulfill({status:404,json:{ok:false}});return r.continue()});
 try {const p=await ctx.newPage();await fn(p,width,height);}finally{await ctx.close();}
}
async function go(p,entry){
 await p.goto(server.origin+'/'+entry,{waitUntil:'domcontentloaded'});
 await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready===true||!document.querySelector('meta[name="mao-account-id"]'));
 await p.waitForFunction(()=>{const root=document.documentElement,s=getComputedStyle(root);return !root.classList.contains('nf-enter')&&s.opacity==='1'&&s.transform==='none';});
}
async function nav(p,entry,selector,key,count){
 await go(p,entry);
 const nav=p.locator(selector), hit=p.locator('.maomao-global-home-indicator-hit-target');
 await nav.waitFor();await hit.waitFor();
 const geometry=()=>p.evaluate(selector=>{const nav=document.querySelector(selector),nr=nav.getBoundingClientRect(),hit=document.querySelector('.maomao-global-home-indicator-hit-target'),hr=hit.getBoundingClientRect();return{navBottom:nr.bottom,innerWidth,view:Math.min(innerHeight,visualViewport.height),hitTop:hr.top,hitBottom:hr.bottom,hitW:hr.width,hitH:hr.height,items:[...nav.querySelectorAll('button')].map(b=>{const r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return {bottom:r.bottom,top:r.top,hit:b.contains(document.elementFromPoint(x,y)),x,y}}),overflow:document.documentElement.scrollWidth>innerWidth+1}},selector);
 const g=await geometry();logs.push({engine,entry,width:g.innerWidth,...g});
 assert.equal(g.items.length,count);assert.equal(g.hitW,84);assert.equal(g.hitH,4);assert.equal(g.overflow,false);
 if(old){assert.ok(g.items.some(t=>t.bottom>g.hitTop+1),'expected old overlap: '+entry+' '+JSON.stringify(g));return;}
 assert.ok(g.items.every(t=>t.bottom<=g.hitTop+1&&t.hit),'nav buttons must not overlap native return hit area '+entry+' '+JSON.stringify(g));
 assert.ok(g.hitBottom<=g.view+1&&g.navBottom<=g.view+1);
 for(let i=0;i<count;i++){
  const b=nav.locator('button').nth(i);
  const target=await b.evaluate(el=>{const r=el.getBoundingClientRect();const x=r.x+r.width/2,y=r.y+r.height/2;return el.contains(document.elementFromPoint(x,y))?{x,y}:null;});
  assert.ok(target,entry+' real touch target '+i);
  await p.touchscreen.tap(target.x,target.y);
  await p.waitForFunction(({selector,i})=>document.querySelectorAll(selector+' button')[i].classList.contains('active'),{selector,i});
 }
}
try{
 for(const w of widths) {
   await run(w,async p=>{
    await go(p,'worldbook/worldbook/worldbook.html');
    // Import through real HTML file input, not direct storage writes.
    const name='移动适配验证'+w;
    await p.locator('#importInput').setInputFiles({name:name+'.txt',mimeType:'text/plain',buffer:Buffer.from('中文：真实导入与返回顶部。')});
    await p.waitForFunction(n=>JSON.parse(localStorage.getItem('phone_worldbooks')||'[]').some(b=>b.title===n&&b.content==='中文：真实导入与返回顶部。'),name);
    await p.evaluate(()=>document.querySelector('.wb-stage').scrollTop=0);
    const colors=await p.evaluate(()=>({body:getComputedStyle(document.body).backgroundColor,stage:getComputedStyle(document.querySelector('.wb-stage')).backgroundColor,scrollWidth:document.documentElement.scrollWidth,innerWidth}));
    logs.push({engine,entry:'worldbook',width:w,colors});
    assert.equal(colors.stage,'rgb(255, 255, 255)');assert.ok(colors.scrollWidth<=colors.innerWidth+1);
    if(w<=480)assert.equal(colors.body,old?'rgb(229, 229, 229)':'rgb(255, 255, 255)');
    else assert.equal(colors.body,'rgb(255, 255, 255)','existing touch-tablet full bleed');
   });
   await run(w,async p=>nav(p,'cafe/cafe.html','.cafe-nav','data-tab',5));
   await run(w,async p=>nav(p,'chat/footprint/footprint.html','.bottom-nav','onclick',3));
   await run(w,async p=>{
     await go(p,'wallet/wallet-satisfied-v1.html');await p.locator('#wallet-page.active .ios-nav').waitFor();
     async function check(selector){
       await p.waitForFunction(selector=>{const el=document.querySelector(selector),frame=el?.closest('.phone-frame');return el&&frame&&Math.abs(el.getBoundingClientRect().top-frame.getBoundingClientRect().top)<1;},selector);
       const g=await p.locator(selector).evaluate(el=>{const r=el.getBoundingClientRect(),b=el.querySelector('.nav-close').getBoundingClientRect();return {height:r.height,top:r.top,titleY:b.y,headPadding:parseFloat(getComputedStyle(el).paddingTop)}});
       logs.push({engine,entry:'wallet '+selector,width:w,g});
       if(w<=480)assert.ok(old?g.headPadding>=44:g.headPadding<=16,JSON.stringify(g));
       assert.ok(g.height>=44&&g.titleY>=0);
     }
     await check('#wallet-page .ios-nav');
     await p.getByText('交易账单',{exact:false}).first().click();
     await p.locator('#bill-detail-page.active .ios-nav').waitFor();await check('#bill-detail-page .ios-nav');
     await p.locator('#bill-detail-page .nav-close').click();
     await p.locator('#wallet-page.active .ios-nav').waitFor();
     await go(p,'wallet/close-pay.html');const box=await p.locator('.cp-topbar').evaluate(el=>({top:parseFloat(getComputedStyle(el).paddingTop),height:el.getBoundingClientRect().height}));
     logs.push({engine,entry:'close-pay',width:w,box});
     if(w<=480)assert.ok(old?box.top>=50:box.top<=16,JSON.stringify(box));
   });
 }
 console.log(JSON.stringify(logs,null,2));console.log('PASS '+engine+' '+(old?'baseline overlap and grey canvas reproduced':'real import/top; all café and footprint tabs; wallet, bill and close-pay header')+' '+widths.join(','));
}catch(e){console.log(JSON.stringify(logs,null,2));throw e;}finally{await browser.close();await server.close();}
