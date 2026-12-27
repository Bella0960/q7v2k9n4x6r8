import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer(),browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
try{const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});return r.continue()});
 const p=await ctx.newPage();await p.goto(server.origin+'/theme-studio/theme-studio.html?workbench=1&panel=list');
 for(const width of [360,375,390,393,412,430,600,768]){await p.setViewportSize({width,height:width>=600?960:844});
  for(const tab of ['list','detail','bubble']){await p.locator('button[data-tab="'+tab+'"]').tap();assert.equal(await p.locator('html').getAttribute('data-edition'),tab);assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'root horizontal overflow '+width+' '+tab);
   const d=await p.evaluate(()=>{const a=document.querySelector('#editor').getBoundingClientRect(),b=document.querySelector('.actions').getBoundingClientRect(),h=document.querySelector('.preview-surface').getBoundingClientRect();return {editor:a.height,actions:b.height,bottom:b.bottom,preview:h.height,nav:document.querySelector('.mock-native-header')?.scrollWidth}});
   assert.ok(d.editor>=200&&d.actions>=44&&d.bottom<= (width>=600?960:844)+1&&d.preview>=130,'editor/preview fit '+width+' '+tab+JSON.stringify(d));
  }
 }
 await p.setViewportSize({width:390,height:844});
 await p.locator('button[data-tab="list"]').tap();assert.match(await p.locator('#mockNativeHeader').innerText(),/CHATS.*CONTACTS.*MOMENTS/s);assert.equal(await p.locator('#mockCover').isVisible(),true);
 assert.equal(await p.locator('.mock-music-card,.mock-profile-avatar').count(),0);
 assert.equal(await p.locator('#previewSwitch').isVisible(),false);assert.equal(await p.locator('#mockWechatHeader').isVisible(),false);assert.equal(await p.locator('#mockNativeHeader').isVisible(),true);assert.equal(await p.locator('#edit-headerSubText,#edit-headerTitleSize,#edit-musicBg,#edit-musicText').count(),0);
 await p.locator('[data-section-target="标题与封面"]').tap();await p.locator('#edit-headerBg').fill('#7b8c9d');assert.equal(await p.locator('#mockNativeHeader').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(123, 140, 157)');
 await p.locator('button[data-tab="detail"]').tap();assert.match(await p.locator('#mockDetail').innerText(),/ARCHIVE \/ CHAT/);assert.match(await p.locator('.mock-composer').innerText(),/GEN\s*\|\s*SEND/);
 await p.locator('button[data-tab="bubble"]').tap();assert.equal(await p.locator('.mock-detail-header').isVisible(),false);assert.equal(await p.locator('.mock-bubble').first().isVisible(),true);
 await p.locator('[data-section-target="我的气泡"]').tap();await p.locator('#edit-myBubbleColor').fill('#123456');assert.equal(await p.locator('.mock-bubble-row.mine .mock-bubble').evaluate(e=>getComputedStyle(e).color),'rgb(18, 52, 86)');
 console.log('PASS 3 independent editorial compositions, current native structure, live preview colors and 8 viewport sizes',apple?'WebKit':'Chromium');await ctx.close();
}finally{await browser.close();await server.close()}
