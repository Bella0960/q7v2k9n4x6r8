import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit';
// Touch the actual stable, unobscured center even when headless WPE withholds animation frames.
// No forced click or DOM dispatch; verify one trusted click landed on the expected control.
async function trustedTap(page,selector){
 if(!apple)return page.locator(selector).tap();
 const h=await page.waitForFunction(async selector=>{
  const read=()=>{const e=document.querySelector(selector);if(!e||e.disabled||e.closest('[inert]'))return null;const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;const hit=document.elementFromPoint(x,y);return r.width>0&&r.height>0&&x>=0&&y>=0&&x<innerWidth&&y<innerHeight&&hit&&e.contains(hit)?{x,y,w:r.width,h:r.height}:null;};
  const a=read();if(!a)return null;await new Promise(r=>setTimeout(r,80));const b=read();return b&&Math.abs(a.x-b.x)<.5&&Math.abs(a.y-b.y)<.5&&Math.abs(a.w-b.w)<.5&&Math.abs(a.h-b.h)<.5?b:null;
 },selector,{timeout:15000,polling:100});
 const {x,y}=await h.jsonValue();
 await page.evaluate(selector=>{window.__liveTrustedTap=0;document.querySelector(selector).addEventListener('click',e=>{if(e.isTrusted)window.__liveTrustedTap++},{capture:true,once:true});},selector);
 await page.touchscreen.tap(x,y);
 assert.equal(await page.evaluate(()=>window.__liveTrustedTap),1,'one real trusted touch on '+selector);
}
const browser=apple?await webkit.launch():await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
const server=await startPwaBuiltServer();
try {
  for(const width of [360,375,390,393,412,430,600,768]) {
    const mark=category=>console.log('LIVE_FIT_STAGE',width,category);
    mark('setup');
    const height=width>=600?960:844;
    const context=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width,height},screen:{width,height},serviceWorkers:'block',reducedMotion:'reduce'});
    try {
      await context.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-LIVEHOSTTEST01',role:'user',status:'active'}}});if(u.pathname==='/companion/live.html'){const res=await r.fetch();return r.fulfill({response:res,body:(await res.text()).replace('<head>','<head><meta name="mao-account-id" content="MAO-LIVEHOSTTEST01"><script>window.__MAO_ACCOUNT_SCOPE__={accountId:"MAO-LIVEHOSTTEST01",ready:true}</script>')});}return r.continue()});
      await context.addInitScript(()=>{localStorage.ai_custom_characters=JSON.stringify([{id:'role-a',name:'很长很长的主播角色名字合成测试',persona:'synthetic role',avatar:''}]);});
      const p=await context.newPage();await p.goto(server.origin+'/companion/live.html?roleId=role-a');await p.waitForFunction(()=>document.querySelector('#hostNameTop').textContent.includes('合成测试'));
      mark('measure');
      const data=await p.evaluate(()=>{const shell=document.querySelector('.live-room').getBoundingClientRect(),a=document.querySelector('#hostAvatarTop'),r=a.getBoundingClientRect(),top=document.querySelector('.top-bar').getBoundingClientRect(),controls=[...document.querySelectorAll('.top-bar button,.live-controls button,#messageInput')].map(e=>{const b=e.getBoundingClientRect();return {id:e.id,x:b.x,y:b.y,right:b.right,bottom:b.bottom,hit:e.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))}});const indicator=document.querySelector('.maomao-global-home-indicator-hit-target');const hitRect=indicator&&getComputedStyle(indicator).display!=='none'?indicator.getBoundingClientRect().toJSON():null;return {indicator:hitRect,vw:innerWidth,vh:visualViewport.height,shell:shell.toJSON(),avatar:r.toJSON(),top:top.toJSON(),bg:getComputedStyle(a).backgroundColor,controls,scroll:document.documentElement.scrollWidth}});
      mark('viewport');
      assert.ok(Math.abs(data.shell.width-width)<=1&&data.shell.bottom<=height+1,JSON.stringify(data));
      mark('avatar');
      assert.ok(data.avatar.width>=29&&data.avatar.height>=29&&data.avatar.top>=data.top.top&&data.avatar.bottom<=data.top.bottom&&data.avatar.left>=0&&data.avatar.right<=width,JSON.stringify(data));
      mark('color');assert.equal(data.bg,'rgb(222, 222, 222)');
      mark('control');assert.ok(data.controls.every(c=>c.x>=0&&c.right<=width+1&&c.y>=0&&c.bottom<=height+1&&c.hit),JSON.stringify(data));
      mark('indicator');if(data.indicator)assert.ok(data.controls.every(c=>c.right<=data.indicator.left||c.x>=data.indicator.right||c.bottom<=data.indicator.top||c.y>=data.indicator.bottom),JSON.stringify(data));
      mark('scroll');assert.ok(data.scroll<=width+1);
      mark('gift-trigger');await trustedTap(p,'#giftBtn');
      mark('gift-open');await p.locator('#giftSheet.open').waitFor();
      mark('gift-send');await trustedTap(p,'#giftGrid [data-gift="玫瑰"]');
      mark('gift-close');await p.locator('#giftSheet.open').waitFor({state:'detached'});
      assert.equal(await p.locator('#chatStream .gift-msg').filter({hasText:'送出了 玫瑰'}).count(),1,'gift applied once');
      mark('bg-hit');assert.ok(await p.locator('#bgBtn').evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));}),'background button is tappable immediately after the gift');
      mark('bg-trigger');await trustedTap(p,'#bgBtn');
      mark('bg-open');await p.locator('#bgSheet.open').waitFor();
      // Require the painted control itself (or its own label) to own a stable
      // center point over two independent real-time samples. WPE's locator stable-box waiter can
      // stall on an already tappable layer, so use actual coordinate touch on
      // WebKit, never force or JS click. The trusted event and saved preset are
      // both checked independently; if the mask blocks input this must fail.
      mark('bg-select-hit');
      const target=await p.waitForFunction(async()=>{
        const sample=()=>{const b=document.querySelector('#bgSheet.open [data-bg="sunset"]');if(!b||b.disabled||b.closest('[inert]'))return null;const r=b.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;const hit=document.elementFromPoint(x,y);return r.width>0&&r.height>0&&x>=0&&y>=0&&x<innerWidth&&y<innerHeight&&hit&&b.contains(hit)?{x,y,w:r.width,h:r.height}:null;};
        const a=sample();if(!a)return null;await new Promise(r=>setTimeout(r,80));const b=sample();return b&&Math.abs(a.x-b.x)<.5&&Math.abs(a.y-b.y)<.5&&Math.abs(a.w-b.w)<.5&&Math.abs(a.h-b.h)<.5?b:null;
      },null,{timeout:15000,polling:100});
      const {x,y}=await target.jsonValue();
      await p.evaluate(()=>{window.__liveTrustedBackgroundTaps=0;document.querySelector('#bgSheet.open [data-bg="sunset"]').addEventListener('click',e=>{if(e.isTrusted)window.__liveTrustedBackgroundTaps++},{capture:true,once:true});});
      mark('bg-select');if(apple)await p.touchscreen.tap(x,y);else await p.locator('[data-bg="sunset"]').tap();
      mark('bg-select-event');assert.equal(await p.evaluate(()=>window.__liveTrustedBackgroundTaps),1,'preset received exactly one trusted click');
      mark('bg-close');await p.locator('#bgSheet.open').waitFor({state:'detached'});
      mark('bg-save');assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('maomao_live_bg_v2')||'{}')['MAO-LIVEHOSTTEST01::role-a']?.key),'sunset','actual preset persisted');
      console.log('PASS live avatar + original controls',apple?'WebKit':'Chromium',width,JSON.stringify({avatar:data.avatar.width,shell:data.shell.width,top:data.top.height}));
    }finally{await context.close();}
  }
}finally{await browser.close();await server.close();}
