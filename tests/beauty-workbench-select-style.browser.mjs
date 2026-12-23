import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer(),browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
try {
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
 await ctx.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-SELECT000001',role:'user',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();const res=await r.fetch({maxRetries:2}),h=await res.text(),tags='<meta name="mao-account-id" content="MAO-SELECT000001"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>';return r.fulfill({response:res,body:h.replace(/<head\b[^>]*>/i,x=>x+tags)});});
 const p=await ctx.newPage();p.setDefaultTimeout(20000);
 const entries=[
 ['/theme-studio/theme-studio.html','.studio .scope select,.studio .preview-switch select'],
 ['/theme-studio/works.html','.works .work-section select,.works .work-modal select'],
 ['/theme-studio/message-cards.html','.card-switch select'],
 ['/beauty/beauty.html','.css-scope-list select,.vb-advanced select'],
 ['/theme-studio/widget-studio.html','.cw-studio select']
 ];
 for(const [url,selector] of entries){
  await p.goto(server.origin+url);await p.locator(selector).first().waitFor({state:'attached'});
  const styles=await p.locator(selector).evaluateAll(list=>list.map(el=>{const c=getComputedStyle(el);return {id:el.id,appearance:c.appearance||c.webkitAppearance,radius:c.borderTopLeftRadius,caret:c.backgroundImage.includes('svg+xml')}}));assert.ok(styles.length>0&&styles.every(s=>s.appearance==='none'&&s.radius==='0px'&&s.caret),url+' native control skin '+JSON.stringify(styles));console.log('PASS',apple?'WebKit':'Chromium',url,styles.length);
 }
 await ctx.close();
}finally{await browser.close();await server.close();}
