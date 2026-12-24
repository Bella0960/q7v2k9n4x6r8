import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit';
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
      mark('gift-trigger');await p.locator('#giftBtn').tap();
      mark('gift-open');await p.locator('#giftSheet.open').waitFor();
      mark('gift-send');await p.locator('#giftGrid [data-gift="玫瑰"]').tap();
      mark('gift-close');await p.locator('#giftSheet.open').waitFor({state:'detached'});
      assert.equal(await p.locator('#chatStream .gift-msg').filter({hasText:'送出了 玫瑰'}).count(),1,'gift applied once');
      mark('bg-hit');assert.ok(await p.locator('#bgBtn').evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));}),'background button is tappable immediately after the gift');
      mark('bg-trigger');await p.locator('#bgBtn').tap();
      mark('bg-open');await p.locator('#bgSheet.open').waitFor();
      mark('bg-select');await p.locator('[data-bg="sunset"]').tap();
      mark('bg-close');await p.locator('#bgSheet.open').waitFor({state:'detached'});
      mark('bg-save');assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('maomao_live_bg_v2')||'{}')['MAO-LIVEHOSTTEST01::role-a']?.key),'sunset','actual preset persisted');
      console.log('PASS live avatar + original controls',apple?'WebKit':'Chromium',width,JSON.stringify({avatar:data.avatar.width,shell:data.shell.width,top:data.top.height}));
    }finally{await context.close();}
  }
}finally{await browser.close();await server.close();}
